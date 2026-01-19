import json
import os
import re
from typing import Dict, List, Tuple
from collections import Counter
from openai import OpenAI


# -----------------------------
# Text utilities
# -----------------------------
def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _contains(sent: str, token: str) -> bool:
    if not sent or not token:
        return False
    s = sent.lower()
    t = token.lower().strip()
    if re.fullmatch(r"[a-z ]+", t):
        return re.search(r"\b" + re.escape(t) + r"\b", s) is not None
    return t in s


def _split_sentences(text: str) -> List[str]:
    text = (text or "").strip()
    if not text:
        return []
    # decent lightweight split
    parts = re.split(r"(?<=[.!?])\s+", text)
    return [p.strip() for p in parts if p.strip()]


# -----------------------------
# Evidence selection (NEVER return empty)
# -----------------------------
def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Pick evidence that mentions the term/answer and is definition/statement heavy.
    Guaranteed to return some evidence if sentences exist.
    """
    if not sentences:
        return ""

    term = (term or "").strip()
    answer = (answer or "").strip()

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 10:
            continue

        score = 0.0
        if term and _contains(ss, term):
            score += 6.0
        if answer and _contains(ss, answer):
            score += 3.5

        # definitional / instructional language boost
        if re.search(r"\b(is|means|defined|called|property|represents|equal|opposite|sum|net force)\b", ss, re.IGNORECASE):
            score += 1.4
        if re.search(r"\b(need|must|accelerate|push|pull|resistance|add up)\b", ss, re.IGNORECASE):
            score += 0.8

        # short header-ish lines
        if ":" in ss and len(ss) <= 160:
            score += 0.8

        # length preference
        L = len(ss)
        if 40 <= L <= 230:
            score += 0.6
        elif L > 360:
            score -= 0.7

        if score > 0:
            scored.append((score, i))

    # If we found good matches, use best + optional neighbor
    if scored:
        scored.sort(reverse=True)
        _, best_i = scored[0]
        s1 = _normalize_ws(sentences[best_i])

        s2 = ""
        for j in (best_i + 1, best_i - 1):
            if 0 <= j < len(sentences):
                cand = _normalize_ws(sentences[j])
                if 20 <= len(cand) <= 260 and cand.lower() not in s1.lower():
                    s2 = cand
                    break

        joined = (s1 + (" " + s2 if s2 else "")).strip()
        return joined[:520]

    # Fallback 1: any sentence containing answer as substring
    if answer:
        al = answer.lower()
        for s in sentences:
            ss = _normalize_ws(s)
            if al in ss.lower() and len(ss) >= 10:
                return ss[:520]

    # Fallback 2: longest reasonable sentence
    best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 520))
    return _normalize_ws(sentences[best_i])[:520]


# -----------------------------
# Clue cleanup / validation
# -----------------------------
def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 160:
        clue = clue[:157].rstrip() + "…"
    if answer and re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
        return ""
    return clue


_STOP = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","you","your","we","our","they","their","him","her","his","its",
    "then","from","into","out","up","down","over","what","when","where","why","how","which"
}


def _evidence_keywords(evidence: str, max_n: int = 10) -> List[str]:
    """
    Extract a few medium/strong keywords from evidence.
    Used to enforce grounding in rescue mode.
    """
    ev = (evidence or "").lower()
    words = re.findall(r"[a-z]{4,}", ev)
    words = [w for w in words if w not in _STOP]
    if not words:
        return []
    counts = Counter(words)
    # prefer longer terms a bit
    ranked = sorted(counts.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)
    return [w for w, _ in ranked[:max_n]]


def _clue_grounded_minimally(clue: str, evidence: str) -> bool:
    """
    Minimal grounding check: clue should share at least one non-trivial keyword with evidence.
    This is intentionally LIGHT to avoid false rejections from paraphrases.
    """
    if not clue or not evidence:
        return False
    ev = evidence.lower()
    kw = _evidence_keywords(evidence, max_n=10)
    if not kw:
        return True  # can't check, don't block
    cl = clue.lower()
    return any(k in cl or k in ev and k in cl for k in kw[:6])


def _local_fallback_clue(answer: str, evidence: str) -> str:
    """
    Emergency fallback if OpenAI fails. Still grounded in evidence.
    """
    ev = _normalize_ws(evidence)
    if not ev:
        return "Term from your notes"
    # Use 6–12 words from evidence, remove quotes
    words = re.findall(r"[A-Za-z0-9]+", ev.replace('"', ""))
    snippet = " ".join(words[:10]).strip()
    if not snippet:
        return "Term from your notes"
    clue = f"From your notes: {snippet}"
    clue = _strip_answer_leak(clue, answer)
    return clue or "Term from your notes"


# -----------------------------
# Prompts
# -----------------------------
_SYSTEM_MAIN = """You write crossword clues grounded STRICTLY in the provided evidence.

Non-negotiable rules:
- Use ONLY the evidence text for each answer. Do not use outside knowledge.
- Do not introduce facts not explicitly supported by the evidence.
- Do NOT include the answer word (or obvious variants) in the clue.
- Keep it short, natural, and specific to this text (usually 6–14 words).
- Prefer role/context clues over dictionary definitions.

Return ONLY valid JSON.
"""

_SYSTEM_RESCUE = """You write crossword clues grounded STRICTLY in the provided evidence.

This is a rescue pass: many clues were missing.
Non-negotiable rules:
- Use ONLY the evidence text for each answer. Do not use outside knowledge.
- Do not introduce facts not explicitly supported by the evidence.
- Do NOT include the answer word (or obvious variants) in the clue.
- Clue MUST be supported by evidence.
- Clue MUST include at least ONE keyword or phrase from the evidence (paraphrase is okay, but include one anchor word).
- If the evidence is weak, write a safe clue starting with: "From your notes: ..."
- Keep it short: 6–16 words.

Return ONLY valid JSON.
"""

_USER_RULES = [
    "Return JSON: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "One clue per item.",
    "Use only the evidence string for each item.",
    "If you cannot write a supported clue, still write a safe clue starting with \"From your notes: ...\"",
    "No explanation, no markdown."
]


def _openai_call(model: str, api_key: str, system_msg: str, payload: dict) -> str:
    client = OpenAI(api_key=api_key)
    resp = client.chat.completions.create(
        model=model,
        temperature=0.15,
        messages=[
            {"role": "system", "content": system_msg},
            {"role": "user", "content": json.dumps(payload)},
        ],
        response_format={"type": "json_object"},
    )
    return resp.choices[0].message.content or ""


def build_ai_clue_map(
    sentences: List[str],
    term_map: Dict[str, str],
    answers: List[str],
) -> Dict[str, str]:
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        print("[ai_clues] OPENAI_API_KEY is missing", flush=True)
        return {}

    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

    # Ensure we always have sentence list
    if not sentences:
        sentences = []

    # Build evidence for EVERY answer (never skip)
    items = []
    evidence_map: Dict[str, str] = {}
    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        term = (term_map.get(a) or term_map.get(ans) or a).strip()
        ev = _pick_evidence(sentences, term=term, answer=a)
        # if we STILL don't have evidence, create a tiny placeholder
        if not ev:
            ev = term if term else a
        items.append({"answer": a, "evidence": ev})
        evidence_map[a] = ev

    if not items:
        print("[ai_clues] No items built", flush=True)
        return {}

    allowed = {a.upper() for a in answers}

    def parse_and_filter(raw: str, rescue_mode: bool) -> Dict[str, str]:
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except Exception as e:
            print(f"[ai_clues] JSON parse failed: {type(e).__name__}: {e}. Raw starts: {raw[:200]!r}", flush=True)
            return {}

        out: Dict[str, str] = {}
        used = set()

        for row in (data.get("clues") or []):
            ans = str(row.get("answer") or "").strip().upper()
            clue = str(row.get("clue") or "").strip()

            if not ans or ans not in allowed:
                continue

            clue = _strip_answer_leak(clue, ans)
            if not clue:
                continue

            # Slightly relaxed: allow shorter than before, but not tiny
            if len(clue) < 5:
                continue

            ev = evidence_map.get(ans, "")

            # MAIN PASS: light grounding check
            # RESCUE PASS: require at least minimal grounding
            if rescue_mode and not _clue_grounded_minimally(clue, ev):
                continue

            k = _clue_key(clue)
            if not k or k in used:
                continue
            used.add(k)
            out[ans] = clue

        return out

    payload = {"rules": _USER_RULES, "items": items}

    # ---- Call 1 (normal) ----
    try:
        raw1 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_MAIN, payload=payload)
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed (main): {type(e).__name__}: {e}", flush=True)
        return {}

    out1 = parse_and_filter(raw1, rescue_mode=False)

    # Coverage check
    total = len(items)
    got = len(out1)
    coverage = got / max(1, total)

    # ---- Rescue pass if coverage is low ----
    # This prevents the "43 placed, 4 clues" problem.
    if coverage < 0.80:
        missing = [it for it in items if it["answer"] not in out1]
        rescue_payload = {"rules": _USER_RULES, "items": missing}

        try:
            raw2 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_RESCUE, payload=rescue_payload)
            out2 = parse_and_filter(raw2, rescue_mode=True)
        except Exception as e:
            print(f"[ai_clues] OpenAI call failed (rescue): {type(e).__name__}: {e}", flush=True)
            out2 = {}

        # Merge
        for k, v in out2.items():
            if k not in out1:
                out1[k] = v

    print(f"[ai_clues] Generated {len(out1)}/{len(items)} clues using model={model}", flush=True)
    return out1

import json
import os
import re
from typing import Dict, List, Tuple
from collections import Counter
from openai import OpenAI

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

# -----------------------------
# Evidence selection
# -----------------------------
def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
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

        if re.search(r"\b(is|means|defined|called|property|represents|equal|opposite|sum|net force)\b", ss, re.IGNORECASE):
            score += 1.4
        if re.search(r"\b(need|must|accelerate|push|pull|resistance|add up)\b", ss, re.IGNORECASE):
            score += 0.8
        if ":" in ss and len(ss) <= 160:
            score += 0.8

        L = len(ss)
        if 40 <= L <= 230:
            score += 0.6
        elif L > 360:
            score -= 0.7

        if score > 0:
            scored.append((score, i))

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
        return joined[:380]  # shorter = faster & less rambling clues

    # fallback: longest reasonable sentence
    best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 380))
    return _normalize_ws(sentences[best_i])[:380]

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
    ev = (evidence or "").lower()
    words = re.findall(r"[a-z]{4,}", ev)
    words = [w for w in words if w not in _STOP]
    if not words:
        return []
    counts = Counter(words)
    ranked = sorted(counts.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)
    return [w for w, _ in ranked[:max_n]]

def _clue_grounded_minimally(clue: str, evidence: str) -> bool:
    if not clue or not evidence:
        return False
    kw = _evidence_keywords(evidence, max_n=10)
    if not kw:
        return True
    cl = clue.lower()
    return any(k in cl for k in kw[:6])

_GENERIC_BAD = re.compile(
    r"\b(from|in)\s+your\s+notes\b|\bterm\s+from\s+your\s+notes\b|\*answer\*|<answer>|{answer}|\bthe\s+answer\b",
    re.IGNORECASE,
)

def _is_generic_bad(clue: str) -> bool:
    if not clue:
        return True
    if _GENERIC_BAD.search(clue):
        return True
    # super short / content-free
    if len(clue) < 6:
        return True
    # “X mentioned” style
    if re.search(r"\bmentioned\b", clue, re.IGNORECASE) and len(clue) < 22:
        return True
    return False

def _local_fallback_clue(evidence: str) -> str:
    # non-annoying fallback that still uses real words
    ev = _normalize_ws(evidence)
    words = re.findall(r"[A-Za-z0-9]+", ev.replace('"', ""))
    snippet = " ".join(words[:10]).strip()
    if not snippet:
        return "Context clue from the text"
    return f"Text mentions: {snippet}"

# -----------------------------
# Prompts
# -----------------------------
_SYSTEM_MAIN = """You write crossword clues grounded STRICTLY in the provided evidence.

Non-negotiable rules:
- Use ONLY the evidence text for each answer. Do not use outside knowledge.
- Do not introduce facts not explicitly supported by the evidence.
- Do NOT include the answer word (or obvious variants) in the clue.
- Do NOT say "from your notes" or "in your notes" or refer to "the text" in a generic way.
- Make the clue specific: include at least one concrete keyword/phrase from the evidence.
- Keep it short, natural, and crossword-like (usually 6–14 words).
- Prefer role/context clues over dictionary definitions.

Return ONLY valid JSON.
"""

_SYSTEM_RESCUE = """You write crossword clues grounded STRICTLY in the provided evidence.

This is a rescue pass: you MUST produce a clue for every item.

Rules:
- Use ONLY the evidence.
- No outside facts.
- Do NOT include the answer.
- Do NOT say "from your notes" / "in your notes".
- Include at least one concrete keyword from evidence.
- Keep it short (6–16 words).
- If evidence is weak, use a neutral clue that still quotes a real phrase fragment.

Return ONLY JSON.
"""

_SYSTEM_TARGETED = """Fix crossword clues.

Rules:
- Use ONLY evidence.
- No outside facts.
- Do NOT include the answer.
- Do NOT use generic openers ("from your notes", "in your notes", "term from notes").
- Must be specific: include at least one keyword/phrase from evidence.
- 6–16 words.

Return ONLY JSON.
"""

_USER_RULES = [
    "Return JSON: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "One clue per item.",
    "Use only the evidence string for each item.",
    "No explanation, no markdown."
]

def _openai_call(model: str, api_key: str, system_msg: str, payload: dict) -> str:
    client = OpenAI(api_key=api_key)
    resp = client.chat.completions.create(
        model=model,
        temperature=0.10,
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
    if not sentences:
        sentences = []

    # Build items (evidence for every answer)
    items = []
    evidence_map: Dict[str, str] = {}
    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        term = (term_map.get(a) or term_map.get(ans) or a).strip()
        ev = _pick_evidence(sentences, term=term, answer=a)
        if not ev:
            ev = term if term else a
        items.append({"answer": a, "evidence": ev})
        evidence_map[a] = ev

    if not items:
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

            # Ban generic junk always
            if _is_generic_bad(clue):
                continue

            ev = evidence_map.get(ans, "")

            # Rescue: require grounding
            if rescue_mode and not _clue_grounded_minimally(clue, ev):
                continue

            k = _clue_key(clue)
            if not k or k in used:
                continue

            used.add(k)
            out[ans] = clue

        return out

    payload = {"rules": _USER_RULES, "items": items}

    # Pass 1
    try:
        raw1 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_MAIN, payload=payload)
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed (main): {type(e).__name__}: {e}", flush=True)
        return {}

    out = parse_and_filter(raw1, rescue_mode=False)

    # Pass 2 (rescue for missing)
    missing = [it for it in items if it["answer"] not in out]
    if missing:
        rescue_payload = {"rules": _USER_RULES, "items": missing}
        try:
            raw2 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_RESCUE, payload=rescue_payload)
            out2 = parse_and_filter(raw2, rescue_mode=True)
        except Exception as e:
            print(f"[ai_clues] OpenAI call failed (rescue): {type(e).__name__}: {e}", flush=True)
            out2 = {}

        for k, v in out2.items():
            if k not in out:
                out[k] = v

    # Pass 3 (targeted retry for any remaining “bad or missing”)
    still_missing = [it for it in items if it["answer"] not in out]
    if still_missing:
        # small batches to keep latency reasonable
        B = 8
        for i in range(0, len(still_missing), B):
            batch = still_missing[i : i + B]
            try:
                raw3 = _openai_call(
                    model=model,
                    api_key=api_key,
                    system_msg=_SYSTEM_TARGETED,
                    payload={"rules": _USER_RULES, "items": batch},
                )
                out3 = parse_and_filter(raw3, rescue_mode=True)
            except Exception:
                out3 = {}

            for k, v in out3.items():
                if k not in out:
                    out[k] = v

    # Final fallback: if anything is STILL missing, create a non-annoying snippet clue
    for it in items:
        a = it["answer"]
        if a not in out:
            clue = _local_fallback_clue(it.get("evidence", ""))
            clue = _strip_answer_leak(clue, a)
            if clue and not _is_generic_bad(clue):
                out[a] = clue
            else:
                out[a] = "Context clue from the text"

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    return out

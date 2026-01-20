import json
import os
import re
from typing import Dict, List, Tuple
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from openai import OpenAI


# -----------------------------
# Utilities
# -----------------------------
def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()

def _contains_word(text: str, word: str) -> bool:
    if not text or not word:
        return False
    return re.search(r"\b" + re.escape(word.lower()) + r"\b", text.lower()) is not None

def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 160:
        clue = clue[:157].rstrip() + "…"
    if _leaks_answer(clue, answer):
        return ""
    return clue

def _leaks_answer(clue: str, answer: str) -> bool:
    """
    Strong leak guard:
    - exact answer
    - answer with common suffix/prefix trims
    - long substrings/prefixes of answer
    """
    if not clue or not answer:
        return False

    cl = clue.lower()
    a = re.sub(r"[^a-z]", "", answer.lower())

    if not a:
        return False

    # exact
    if re.search(r"\b" + re.escape(a) + r"\b", re.sub(r"[^a-z ]", " ", cl)):
        return True

    # trimmed variants (plural-ish)
    variants = {a}
    if a.endswith("s") and len(a) >= 5:
        variants.add(a[:-1])
    if a.endswith("es") and len(a) >= 6:
        variants.add(a[:-2])
    if a.endswith("ing") and len(a) >= 7:
        variants.add(a[:-3])
    if a.endswith("ed") and len(a) >= 6:
        variants.add(a[:-2])

    # also block big prefixes/suffixes
    k = max(4, len(a) // 2)

    for v in variants:
        if not v:
            continue
        if v in cl:
            return True
        if len(v) >= k:
            if v[:k] in cl or v[-k:] in cl:
                return True

    return False


# -----------------------------
# Evidence selection
# -----------------------------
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

def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Picks 1–2 high-signal sentences.
    Keeps evidence SHORT to reduce model latency/cost and improve grounding.
    """
    if not sentences:
        return ""

    term = (term or "").strip()
    ans = (answer or "").strip()

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 10:
            continue

        score = 0.0
        if term and term.lower() in ss.lower():
            score += 6.0
        if ans and ans.lower() in ss.lower():
            score += 3.0

        if re.search(r"\b(is|means|defined|called|property|represents|equals|opposite|sum|net)\b", ss, re.IGNORECASE):
            score += 1.5
        if ":" in ss and len(ss) <= 170:
            score += 0.9

        L = len(ss)
        if 45 <= L <= 240:
            score += 0.6
        elif L > 360:
            score -= 0.7

        if score > 0:
            scored.append((score, i))

    if not scored:
        # fallback: longest reasonable
        best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 320))
        return _normalize_ws(sentences[best_i])[:320]

    scored.sort(reverse=True)
    _, i0 = scored[0]
    s1 = _normalize_ws(sentences[i0])

    s2 = ""
    for j in (i0 + 1, i0 - 1):
        if 0 <= j < len(sentences):
            cand = _normalize_ws(sentences[j])
            if 20 <= len(cand) <= 240 and cand.lower() not in s1.lower():
                s2 = cand
                break

    ev = (s1 + (" " + s2 if s2 else "")).strip()
    return ev[:320]


# -----------------------------
# Bad clue detection
# -----------------------------
_GENERIC_BAD = re.compile(
    r"\b(from|in)\s+your\s+notes\b|\bterm\s+from\s+your\s+notes\b|\bthe\s+answer\b|\*answer\*|<answer>|{answer}",
    re.IGNORECASE,
)

def _is_generic_bad(clue: str) -> bool:
    if not clue:
        return True
    if _GENERIC_BAD.search(clue):
        return True
    if len(clue) < 6:
        return True
    if re.search(r"\bmentioned\b", clue, re.IGNORECASE) and len(clue) < 22:
        return True
    return False

def _grounded_minimally(clue: str, evidence: str) -> bool:
    if not clue or not evidence:
        return False
    kw = _evidence_keywords(evidence, max_n=10)
    if not kw:
        return True
    cl = clue.lower()
    # must contain at least one evidence anchor word
    return any(k in cl for k in kw[:6])

def _local_fallback_clue(evidence: str) -> str:
    ev = _normalize_ws(evidence)
    words = re.findall(r"[A-Za-z0-9]+", ev.replace('"', ""))
    snippet = " ".join(words[:10]).strip()
    return f"Text mentions: {snippet}" if snippet else "Context clue from the text"


# -----------------------------
# OpenAI call
# -----------------------------
_SYSTEM = """You write crossword clues grounded STRICTLY in the evidence provided per item.

NON-NEGOTIABLE:
- Use ONLY the evidence string. No outside knowledge.
- Do NOT include the answer word or obvious variants.
- Do NOT say "from your notes" / "in your notes" / "term from the text".
- Make it crossword-like: 6–16 words, natural, specific.
- Include at least ONE concrete anchor keyword from the evidence.

Return ONLY valid JSON.
"""

_SYSTEM_RETRY = """Fix the missing/bad clues.

Rules:
- Use ONLY evidence.
- No answer leakage.
- No generic openers ("from your notes", "in your notes").
- Must include at least ONE anchor keyword from evidence.
- 6–16 words.

Return ONLY JSON.
"""

_USER_RULES = [
    "Return JSON exactly: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "One clue per item.",
    "No explanation, no markdown.",
]

def _openai_call(model: str, api_key: str, system_msg: str, payload: dict) -> str:
    client = OpenAI(api_key=api_key)
    resp = client.chat.completions.create(
        model=model,
        temperature=0.12,
        messages=[
            {"role": "system", "content": system_msg},
            {"role": "user", "content": json.dumps(payload)},
        ],
        response_format={"type": "json_object"},
    )
    return resp.choices[0].message.content or ""

def _parse_clues(raw: str) -> List[Tuple[str, str]]:
    try:
        data = json.loads(raw)
    except Exception:
        return []
    out = []
    for row in (data.get("clues") or []):
        ans = str(row.get("answer") or "").strip().upper()
        clue = str(row.get("clue") or "").strip()
        if ans and clue:
            out.append((ans, clue))
    return out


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

    # Build items with evidence for EVERY answer
    items = []
    evidence_map: Dict[str, str] = {}
    allowed = {a.strip().upper() for a in answers if a and a.strip()}

    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        term = (term_map.get(a) or term_map.get(ans) or a).strip()
        ev = _pick_evidence(sentences or [], term=term, answer=a)
        if not ev:
            ev = term if term else a
        items.append({"answer": a, "evidence": ev})
        evidence_map[a] = ev

    if not items:
        return {}

    # Batch strategy (parallel for large puzzles)
    # Keep total calls low to preserve speed/cost
    if len(items) <= 32:
        batches = [items]
        workers = 1
    else:
        # 2 batches in parallel for big lists
        mid = len(items) // 2
        batches = [items[:mid], items[mid:]]
        workers = 2

    def run_batch(batch_items, system_msg):
        payload = {"rules": _USER_RULES, "items": batch_items}
        raw = _openai_call(model=model, api_key=api_key, system_msg=system_msg, payload=payload)
        return _parse_clues(raw)

    out: Dict[str, str] = {}
    used = set()

    # Pass 1
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_batch, b, _SYSTEM) for b in batches]
        for fut in as_completed(futs):
            for ans, clue in fut.result() or []:
                if ans not in allowed:
                    continue
                clue2 = _strip_answer_leak(clue, ans)
                if not clue2:
                    continue
                if _is_generic_bad(clue2):
                    continue
                if not _grounded_minimally(clue2, evidence_map.get(ans, "")):
                    continue
                k = _clue_key(clue2)
                if not k or k in used:
                    continue
                used.add(k)
                out[ans] = clue2

    # Find missing/bad
    missing = []
    for it in items:
        a = it["answer"]
        if a not in out:
            missing.append(it)

    # Pass 2: retry only missing (single call if small, else 2 in parallel)
    if missing:
        if len(missing) <= 32:
            retry_batches = [missing]
            retry_workers = 1
        else:
            mid = len(missing) // 2
            retry_batches = [missing[:mid], missing[mid:]]
            retry_workers = 2

        with ThreadPoolExecutor(max_workers=retry_workers) as ex:
            futs = [ex.submit(run_batch, b, _SYSTEM_RETRY) for b in retry_batches]
            for fut in as_completed(futs):
                for ans, clue in fut.result() or []:
                    if ans not in allowed or ans in out:
                        continue
                    clue2 = _strip_answer_leak(clue, ans)
                    if not clue2:
                        continue
                    if _is_generic_bad(clue2):
                        continue
                    if not _grounded_minimally(clue2, evidence_map.get(ans, "")):
                        continue
                    k = _clue_key(clue2)
                    if not k or k in used:
                        continue
                    used.add(k)
                    out[ans] = clue2

    # Final fallback: guaranteed clue for every placed answer
    for it in items:
        a = it["answer"]
        if a not in out:
            fb = _local_fallback_clue(it.get("evidence", ""))
            fb = _strip_answer_leak(fb, a) or "Context clue from the text"
            if _is_generic_bad(fb):
                fb = "Context clue from the text"
            out[a] = fb

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    return out

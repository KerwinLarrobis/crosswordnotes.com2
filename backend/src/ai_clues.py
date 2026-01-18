import json
import os
import re
from typing import Dict, List, Tuple, Optional

# -----------------------------
# Evidence selection
# -----------------------------

def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def _contains_term(sent: str, term: str) -> bool:
    if not sent or not term:
        return False
    s = sent.lower()
    t = term.lower().strip()
    # full-word match for alphabetic terms; otherwise substring
    if re.fullmatch(r"[a-z ]+", t):
        return re.search(r"\b" + re.escape(t) + r"\b", s) is not None
    return t in s

def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Pick 1–2 sentences that best justify the clue, using ONLY the user's text.
    We prefer sentences containing the original term (from extraction) or the answer.
    """
    if not sentences:
        return ""

    term = (term or "").strip()
    answer = (answer or "").strip()

    # candidates: (score, idx)
    cands: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 10:
            continue

        score = 0.0
        if term and _contains_term(ss, term):
            score += 5.0
        if answer and _contains_term(ss, answer):
            score += 3.0

        # reward richer sentences a bit (but not too long)
        L = len(ss)
        if 40 <= L <= 180:
            score += 1.0
        elif L < 25:
            score -= 0.5
        elif L > 260:
            score -= 0.5

        # light reward for containing action-ish words (helps “do X to get Y” notes)
        if re.search(r"\b(need|must|earn|get|train|level|fight|buy|save|watch)\b", ss, re.IGNORECASE):
            score += 0.5

        if score > 0:
            cands.append((score, i))

    if not cands:
        # fallback: the longest “reasonable” sentence
        best = max(range(len(sentences)), key=lambda i: min(len(_normalize_ws(sentences[i])), 300))
        return _normalize_ws(sentences[best])

    cands.sort(reverse=True)
    _, best_i = cands[0]
    s1 = _normalize_ws(sentences[best_i])

    # optionally add a neighbor sentence if it adds context and is short enough
    s2 = ""
    for j in (best_i + 1, best_i - 1):
        if 0 <= j < len(sentences):
            cand = _normalize_ws(sentences[j])
            if 20 <= len(cand) <= 200:
                # don't duplicate if nearly the same
                if cand.lower() not in s1.lower() and s1.lower() not in cand.lower():
                    s2 = cand
                    break

    if s2:
        joined = f"{s1} {s2}"
        return joined[:420].strip()
    return s1[:420].strip()

# -----------------------------
# Anti-leak / formatting
# -----------------------------

def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    # hard cap length for UI
    if len(clue) > 140:
        clue = clue[:137].rstrip() + "…"
    # If the answer appears verbatim (case-insensitive), reject.
    if answer and re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
        return ""
    return clue

def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()

# -----------------------------
# OpenAI call (one per crossword)
# -----------------------------

_SYSTEM = """You write crossword clues that MUST be grounded in the provided notes only.

Rules:
- Use ONLY the evidence text provided for each answer. No outside facts.
- Clues must reflect the specific role/meaning in the notes (contextual).
- Do NOT include the answer text (or obvious variants) in the clue.
- Keep clues short (6–12 words typically), plain English, no quotes.
- Prefer actionable/role-based clues: e.g., "boss in the desert area", "items saved for selling later".
- If evidence is too weak, still write a clue using only what's there (do not hallucinate).
Return strict JSON only.
"""

def build_ai_clue_map(
    sentences: List[str],
    term_map: Dict[str, str],
    answers: List[str],
) -> Dict[str, str]:
    """
    Build {ANSWER: clue} using ONE model call.
    """
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        # No key => no AI clues
        return {}

    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"

    # Build items with evidence
    items = []
    for ans in answers:
        term = (term_map.get(ans) or ans).strip()
        evidence = _pick_evidence(sentences, term=term, answer=ans)
        if not evidence:
            continue
        items.append({"answer": ans, "evidence": evidence})

    if not items:
        return {}

    user_payload = {
        "task": "Write one crossword clue per item, grounded in evidence only.",
        "items": items,
        "output_schema": {"clues": [{"answer": "STRING", "clue": "STRING"}]},
    }

    # Call OpenAI (supports new SDK, with fallback)
    raw_text = None
    try:
        from openai import OpenAI  # type: ignore
        client = OpenAI(api_key=api_key)
        resp = client.responses.create(
            model=model,
            input=[
                {"role": "system", "content": _SYSTEM},
                {"role": "user", "content": json.dumps(user_payload)},
            ],
            response_format={"type": "json_object"},
        )
        raw_text = resp.output_text
    except Exception:
        # fallback path for older SDKs
        try:
            import openai  # type: ignore
            openai.api_key = api_key
            resp = openai.ChatCompletion.create(
                model=model,
                messages=[
                    {"role": "system", "content": _SYSTEM},
                    {"role": "user", "content": json.dumps(user_payload)},
                ],
                temperature=0.2,
            )
            raw_text = resp["choices"][0]["message"]["content"]
        except Exception:
            return {}

    if not raw_text:
        return {}

    # Parse + clean + dedupe
    try:
        data = json.loads(raw_text)
    except Exception:
        return {}

    out: Dict[str, str] = {}
    used = set()

    for row in (data.get("clues") or []):
        ans = str(row.get("answer") or "").strip().upper()
        clue = str(row.get("clue") or "").strip()
        if not ans or ans not in set(a.upper() for a in answers):
            continue

        clue = _strip_answer_leak(clue, ans)
        if not clue or len(clue) < 6:
            continue

        # no repeated identical-ish clues
        k = _clue_key(clue)
        if not k or k in used:
            continue
        used.add(k)
        out[ans] = clue

    return out

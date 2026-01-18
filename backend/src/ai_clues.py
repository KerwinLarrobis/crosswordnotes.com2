import json
import os
import re
from typing import Dict, List, Tuple

from openai import OpenAI


def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _contains(sent: str, token: str) -> bool:
    if not sent or not token:
        return False
    s = sent.lower()
    t = token.lower().strip()
    # phrase word-boundary match if alphabetic words
    if re.fullmatch(r"[a-z ]+", t):
        return re.search(r"\b" + re.escape(t) + r"\b", s) is not None
    return t in s


def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Pick 1–2 sentences that best support a clue.
    This is the ONLY context the model is allowed to use.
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
            score += 5.0
        if answer and _contains(ss, answer):
            score += 3.0

        # prefer “useful” instruction/definition-ish lines
        if re.search(r"\b(need|must|earn|get|train|level|fight|buy|save|watch|avoid)\b", ss, re.IGNORECASE):
            score += 0.7

        # prefer medium length
        L = len(ss)
        if 40 <= L <= 180:
            score += 0.7
        elif L > 280:
            score -= 0.6

        if score > 0:
            scored.append((score, i))

    if not scored:
        # fallback: pick a reasonable long sentence
        best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 300))
        return _normalize_ws(sentences[best_i])[:420]

    scored.sort(reverse=True)
    _, best_i = scored[0]
    s1 = _normalize_ws(sentences[best_i])

    # optionally add a neighbor sentence for extra context
    s2 = ""
    for j in (best_i + 1, best_i - 1):
        if 0 <= j < len(sentences):
            cand = _normalize_ws(sentences[j])
            if 20 <= len(cand) <= 200 and cand.lower() not in s1.lower():
                s2 = cand
                break

    joined = (s1 + (" " + s2 if s2 else "")).strip()
    return joined[:420]


def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 140:
        clue = clue[:137].rstrip() + "…"

    # do not allow the full answer to appear
    if answer and re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
        return ""
    return clue


_SYSTEM = """You write crossword clues grounded STRICTLY in the provided evidence text.

Rules:
- Use ONLY the evidence text provided for each answer. No outside knowledge.
- The clue must match what the answer means IN THIS TEXT specifically (contextual).
- Do NOT include the answer word (or obvious variants) in the clue.
- Keep it short and natural (usually 6–12 words).
- Prefer role-based clues: "boss in the desert", "items saved for selling later", "NPC you buy from".
Return ONLY valid JSON. No extra text.
"""

_USER_RULES = [
    "Return JSON in this exact shape: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "Write one clue per item.",
    "Use only the evidence string for each item.",
    "Do not output any explanation or markdown."
]


def build_ai_clue_map(
    sentences: List[str],
    term_map: Dict[str, str],
    answers: List[str],
) -> Dict[str, str]:
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        # No key => cannot generate AI clues
        print("[ai_clues] OPENAI_API_KEY is missing", flush=True)
        return {}

    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

    # Build items list with evidence
    items = []
    for ans in answers:
        term = (term_map.get(ans) or ans).strip()
        ev = _pick_evidence(sentences, term=term, answer=ans)
        if not ev:
            continue
        items.append({"answer": ans, "evidence": ev})

    if not items:
        print("[ai_clues] No evidence items built", flush=True)
        return {}

    payload = {
        "rules": _USER_RULES,
        "items": items
    }

    # Call OpenAI with the most stable endpoint
    try:
        client = OpenAI(api_key=api_key)
        resp = client.chat.completions.create(
            model=model,
            temperature=0.2,
            messages=[
                {"role": "system", "content": _SYSTEM},
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_object"},
        )
        raw = resp.choices[0].message.content or ""
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed: {type(e).__name__}: {e}", flush=True)
        return {}

    if not raw:
        print("[ai_clues] OpenAI returned empty content", flush=True)
        return {}

    # Parse JSON
    try:
        data = json.loads(raw)
    except Exception as e:
        print(f"[ai_clues] JSON parse failed: {type(e).__name__}: {e}. Raw starts: {raw[:200]!r}", flush=True)
        return {}

    out: Dict[str, str] = {}
    used = set()
    allowed = {a.upper() for a in answers}

    for row in (data.get("clues") or []):
        ans = str(row.get("answer") or "").strip().upper()
        clue = str(row.get("clue") or "").strip()

        if not ans or ans not in allowed:
            continue

        clue = _strip_answer_leak(clue, ans)
        if not clue or len(clue) < 6:
            continue

        k = _clue_key(clue)
        if not k or k in used:
            continue
        used.add(k)
        out[ans] = clue

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    return out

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
    if re.fullmatch(r"[a-z ]+", t):
        return re.search(r"\b" + re.escape(t) + r"\b", s) is not None
    return t in s


def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Pick evidence that mentions the term/answer and is definition/statement heavy.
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
            score += 3.0

        # Prefer definitional / instructional language
        if re.search(r"\b(is|means|defined|property|represents|equal|opposite|sum|net force)\b", ss, re.IGNORECASE):
            score += 1.3
        if re.search(r"\b(need|must|accelerate|push|pull|resistance|add up)\b", ss, re.IGNORECASE):
            score += 0.8

        # small boost for short header-like lines
        if ":" in ss and len(ss) <= 160:
            score += 0.7

        L = len(ss)
        if 40 <= L <= 240:
            score += 0.6
        elif L > 340:
            score -= 0.8

        if score > 0:
            scored.append((score, i))

    if not scored:
        best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 340))
        return _normalize_ws(sentences[best_i])[:520]

    scored.sort(reverse=True)
    _, best_i = scored[0]
    s1 = _normalize_ws(sentences[best_i])

    # optionally add a neighbor sentence
    s2 = ""
    for j in (best_i + 1, best_i - 1):
        if 0 <= j < len(sentences):
            cand = _normalize_ws(sentences[j])
            if 20 <= len(cand) <= 260 and cand.lower() not in s1.lower():
                s2 = cand
                break

    joined = (s1 + (" " + s2 if s2 else "")).strip()
    return joined[:520]


def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 140:
        clue = clue[:137].rstrip() + "…"
    if answer and re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
        return ""
    return clue


def _clue_supported_by_evidence(clue: str, evidence: str) -> bool:
    """
    Simple grounding check:
    at least one meaningful word from clue must appear in evidence.
    This reduces hallucinations / wrong factual clues.
    """
    if not clue or not evidence:
        return False
    ev = evidence.lower()

    words = re.findall(r"[a-z]{4,}", clue.lower())
    if not words:
        return False

    ignore = {
        "this", "that", "with", "from", "when", "what", "where", "which", "their", "there",
        "into", "over", "under", "between", "about", "after", "before", "while", "during",
        "cause", "causes", "makes", "make", "thing", "things"
    }
    words = [w for w in words if w not in ignore]
    if not words:
        return False

    return any(w in ev for w in words[:10])


def _word_count_from_term(term: str) -> int:
    # Count alphabetic word tokens in the original term/phrase
    toks = re.findall(r"[A-Za-z]+", term or "")
    return len(toks)


def _ensure_word_count_suffix(clue: str, word_count: int) -> str:
    """
    If answer is multiword (e.g. ISAAC NEWTON -> ISAACNEWTON in grid),
    we must indicate (2 words) etc.
    """
    if word_count <= 1:
        return clue
    # Avoid double-appending
    if re.search(r"\b\d+\s+words?\b", clue, re.IGNORECASE):
        return clue
    # keep clue length safe
    suffix = f" ({word_count} words)"
    if len(clue) + len(suffix) <= 140:
        return clue + suffix
    return clue


_SYSTEM = """You write crossword clues grounded STRICTLY in the provided evidence.

Non-negotiable rules:
- Use ONLY the evidence text for each answer. Do not use outside knowledge.
- Do not introduce facts not explicitly supported by the evidence.
- If the evidence does not support a clue for an item, output an empty clue string for that item.
- Do NOT include the answer word (or obvious variants) in the clue.
- Keep it short, natural, and specific to this text (usually 6–14 words).
- Prefer role/context clues over dictionary definitions.

If an item includes "word_count" > 1, write a clue that still works without showing the answer.
(We will append "(N words)" ourselves after.)

Examples of desired style:
- "reason it's hard to move heavy objects"
- "Greek letter meaning add forces together"
- "push or pull that causes acceleration"

Return ONLY valid JSON.
"""

_USER_RULES = [
    "Return JSON: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "One clue per item.",
    "Use only the evidence string for each item.",
    "If you cannot write a supported clue, set clue to \"\".",
    "No explanation, no markdown."
]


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

    items = []
    evidence_map: Dict[str, str] = {}
    wc_map: Dict[str, int] = {}

    for ans in answers:
        term = (term_map.get(ans) or ans).strip()
        ev = _pick_evidence(sentences, term=term, answer=ans)
        if not ev:
            continue
        wc = _word_count_from_term(term)
        items.append({"answer": ans, "evidence": ev, "word_count": wc})
        evidence_map[ans.upper()] = ev
        wc_map[ans.upper()] = wc

    if not items:
        print("[ai_clues] No evidence items built", flush=True)
        return {}

    payload = {"rules": _USER_RULES, "items": items}

    try:
        client = OpenAI(api_key=api_key)
        resp = client.chat.completions.create(
            model=model,
            temperature=0.12,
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

        # allow empty clue when model can't support it
        if not clue:
            continue

        clue = _strip_answer_leak(clue, ans)
        if not clue or len(clue) < 6:
            continue

        ev = evidence_map.get(ans, "")
        if not _clue_supported_by_evidence(clue, ev):
            # reject unsupported / hallucinated phrasing
            continue

        # append word count suffix if needed (multiword answers)
        clue = _ensure_word_count_suffix(clue, wc_map.get(ans, 1))

        k = _clue_key(clue)
        if not k or k in used:
            continue
        used.add(k)
        out[ans] = clue

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    return out

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from typing import Dict, List, Tuple, Any, Optional

from openai import OpenAI

# Create client using env var OPENAI_API_KEY
_client = OpenAI(api_key=(os.getenv("OPENAI_API_KEY") or "").strip())

_MODEL = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

# In-process cache (fast repeats)
_CACHE: Dict[str, Dict[str, Dict[str, str]]] = {}

# Reject clue if too short / too generic
_MIN_CLUE_CHARS = 18
_MAX_CLUE_CHARS = 170

_GENERIC_BAD_PAT = re.compile(
    r"\b(from your notes|in your notes|this note|the notes|the passage|the text)\b|"
    r"\b(defined as|definition:|concept tied to|term from)\b|"
    r"^([A-Za-z]{2,15})$",
    re.IGNORECASE,
)


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _hash_key(payload: Any) -> str:
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode("utf-8", errors="ignore")).hexdigest()


def _answer_tokens_from_phrase(phrase: str) -> List[str]:
    toks = re.findall(r"[A-Za-z0-9]+", phrase or "")
    return [t.lower() for t in toks if t]


def _leaks_answer(clue: str, answer: str, phrase: str) -> bool:
    """
    Strong leak guard:
    - blocks exact answer (letters only)
    - blocks any substantial token from the original phrase (>=4 chars)
    """
    if not clue:
        return True

    cl = clue.lower()

    # 1) exact joined answer leakage
    a = re.sub(r"[^a-z]", "", (answer or "").lower())
    cl_letters = re.sub(r"[^a-z]", "", cl)
    if a and a in cl_letters:
        return True

    # 2) any phrase tokens (for multi-word answers)
    for t in _answer_tokens_from_phrase(phrase):
        if len(t) >= 4 and re.search(r"\b" + re.escape(t) + r"\b", cl):
            return True

    return False


def _is_bad_clue(clue: str, answer: str, phrase: str) -> bool:
    clue = _norm_ws(clue)
    if not clue:
        return True
    if len(clue) < _MIN_CLUE_CHARS:
        return True
    if len(clue) > _MAX_CLUE_CHARS:
        return True
    if _GENERIC_BAD_PAT.search(clue):
        return True
    if _leaks_answer(clue, answer, phrase):
        return True
    return False


def _word_count_phrase(phrase: str) -> int:
    return len(re.findall(r"[A-Za-z0-9]+", phrase or ""))


def _append_word_count_if_needed(clue: str, phrase: str) -> str:
    wc = _word_count_phrase(phrase)
    if wc > 1:
        if not re.search(r"\(\s*\d+\s+words\s*\)\s*$", clue, re.IGNORECASE):
            return f"{clue} ({wc} words)"
    return clue


def _split_sentences(sentences: List[str]) -> List[str]:
    out = []
    for s in sentences or []:
        s2 = _norm_ws(s)
        if len(s2) >= 8:
            out.append(s2)
    return out


def _best_sentence_indices(sentences: List[str], phrase: str, answer: str, k: int = 2) -> List[int]:
    """
    Score sentences that contain any token from the original phrase or the answer.
    Return top indices.
    """
    toks = set(_answer_tokens_from_phrase(phrase))
    a = re.sub(r"[^a-z]", "", (answer or "").lower())

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ls = s.lower()
        score = 0.0

        # phrase token hits
        hit = sum(1 for t in toks if t and t in ls)
        score += hit * 2.2

        # exact joined answer hit (rare in text but possible)
        if a and a in re.sub(r"[^a-z]", "", ls):
            score += 2.0

        # definitional patterns boost
        if re.search(r"\b(is|means|refers to|defined as|called)\b", s, re.IGNORECASE):
            score += 1.3

        # length sweet spot
        L = len(s)
        if 40 <= L <= 220:
            score += 0.6
        elif L > 360:
            score -= 0.8

        if score > 0:
            scored.append((score, i))

    scored.sort(reverse=True)
    return [i for _, i in scored[:k]]


def _evidence_window(sentences: List[str], idx: int) -> str:
    """
    1 sentence before + chosen + 1 after (where available).
    This is the key context improvement you asked for.
    """
    parts = []
    for j in (idx - 1, idx, idx + 1):
        if 0 <= j < len(sentences):
            parts.append(sentences[j])
    ev = " ".join(parts)
    ev = _norm_ws(ev)
    return ev[:520]


def _deterministic_fallback(phrase: str, evidence: str) -> str:
    """
    Grounded fallback that NEVER uses the answer:
    - remove phrase tokens
    - extract definitional tail or use keywords
    """
    ev = _norm_ws(evidence)

    # remove phrase tokens so we don't leak
    for t in sorted(set(_answer_tokens_from_phrase(phrase)), key=len, reverse=True):
        if len(t) >= 4:
            ev = re.sub(r"\b" + re.escape(t) + r"\b", "", ev, flags=re.IGNORECASE)

    ev = _norm_ws(ev)

    # definitional tail
    m = re.search(r"\b(is|means|refers to|defined as|called)\b\s+([^.;:]{18,180})", ev, re.IGNORECASE)
    if m:
        tail = _norm_ws(m.group(2)).strip(" .,:;")
        if len(tail) >= 18:
            return f"{tail}."

    # keyword-ish fallback (still specific, not generic)
    words = [w for w in re.findall(r"[A-Za-z]{4,}", ev) if w.lower() not in {"this", "that", "with", "from", "then", "when", "where", "which"}]
    if len(words) >= 2:
        return f"Topic involving {words[0]} and {words[1]}."
    if len(words) == 1:
        return f"Topic involving {words[0]}."
    return "Key idea described in the passage."


_SYSTEM = """
You write high-quality crossword clues grounded ONLY in the evidence provided.

Hard rules:
- Do NOT include the answer (or any of its words) anywhere in the clue.
- Do NOT mention "notes", "text", "passage", or "evidence".
- Avoid templates like "Defined as", "Concept tied to", "Term from".
- Clues must be natural and specific (typically 6–16 words).
- Vary clue styles naturally across the batch (definition, description, relationship, cause/effect, example, etc.).
- If you cannot write a good clue from the evidence, write "UNSUPPORTED" (exactly).

Return ONLY valid JSON in this format:
{
  "clues": [
    {"answer": "ANSWER", "clue": "CLUE"}
  ]
}
"""


_REPAIR_SYSTEM = """
Repair crossword clues.

Hard rules:
- Do NOT include the answer (or any of its words) anywhere in the clue.
- Do NOT mention "notes", "text", "passage", or "evidence".
- No templates ("Defined as", "Concept tied to", etc.).
- Natural crossword clue, 6–16 words.
- Use ONLY the provided evidence.
- If you cannot write a good clue from the evidence, write "UNSUPPORTED" (exactly).

Return ONLY valid JSON:
{
  "clues": [
    {"answer": "ANSWER", "clue": "CLUE"}
  ]
}
"""


def _call_openai(payload: dict, system: str, temperature: float) -> str:
    try:
        resp = _client.chat.completions.create(
            model=_MODEL,
            temperature=temperature,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_object"},
        )
        return (resp.choices[0].message.content or "").strip()
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed: {e}", flush=True)
        return ""


def _parse_json_list(raw: str) -> List[Dict[str, Any]]:
    try:
        data = json.loads(raw)
    except Exception:
        return []
    items = data.get("clues", [])
    if isinstance(items, list):
        return [x for x in items if isinstance(x, dict)]
    return []


def build_ai_clue_map(sentences: List[str], term_map: Dict[str, str], answers: List[str]) -> Dict[str, Dict[str, str]]:
    """
    Returns: {ANSWER: {"clue": "..."}}
    """
    sents = _split_sentences(sentences or [])
    if not sents:
        sents = [""]

    # build items
    items = []
    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        phrase = (term_map.get(a) or a).strip()

        idxs = _best_sentence_indices(sents, phrase=phrase, answer=a, k=2)
        if not idxs:
            evidence = _evidence_window(sents, 0)
        else:
            # merge top windows
            ev_parts = [_evidence_window(sents, idxs[0])]
            if len(idxs) > 1 and idxs[1] != idxs[0]:
                ev_parts.append(_evidence_window(sents, idxs[1]))
            evidence = _norm_ws(" ".join(ev_parts))[:700]

        items.append({"answer": a, "phrase": phrase, "evidence": evidence})

    # batch for speed
    batch_size = 10
    batches = [items[i : i + batch_size] for i in range(0, len(items), batch_size)]

    out: Dict[str, Dict[str, str]] = {}

    for batch in batches:
        payload = {
            "items": [{"answer": it["answer"], "evidence": it["evidence"]} for it in batch]
        }
        ck = _hash_key(payload)
        if ck in _CACHE:
            out.update(_CACHE[ck])
            continue

        # First pass
        raw = _call_openai(payload, system=_SYSTEM, temperature=0.55)
        rows = _parse_json_list(raw)

        batch_out: Dict[str, Dict[str, str]] = {}
        bad: List[Dict[str, str]] = []

        by_answer = {it["answer"]: it for it in batch}

        for it in batch:
            a = it["answer"]
            phrase = it["phrase"]

            clue = ""
            for r in rows:
                if str(r.get("answer") or "").strip().upper() == a:
                    clue = _norm_ws(str(r.get("clue") or ""))
                    break

            if clue == "UNSUPPORTED":
                clue = ""

            if _is_bad_clue(clue, answer=a, phrase=phrase):
                bad.append({"answer": a, "evidence": it["evidence"]})
            else:
                clue = _append_word_count_if_needed(clue, phrase)
                batch_out[a] = {"clue": clue}

        # Repair pass for bad ones
        if bad:
            repair_payload = {"items": bad}
            raw2 = _call_openai(repair_payload, system=_REPAIR_SYSTEM, temperature=0.35)
            rows2 = _parse_json_list(raw2)

            for b in bad:
                a = b["answer"]
                phrase = by_answer[a]["phrase"]

                clue2 = ""
                for r in rows2:
                    if str(r.get("answer") or "").strip().upper() == a:
                        clue2 = _norm_ws(str(r.get("clue") or ""))
                        break

                if clue2 == "UNSUPPORTED":
                    clue2 = ""

                if _is_bad_clue(clue2, answer=a, phrase=phrase):
                    # deterministic grounded fallback (no answer leakage)
                    clue2 = _deterministic_fallback(phrase=phrase, evidence=by_answer[a]["evidence"])

                clue2 = _append_word_count_if_needed(clue2, phrase)
                batch_out[a] = {"clue": clue2}

        _CACHE[ck] = batch_out
        out.update(batch_out)

    return out

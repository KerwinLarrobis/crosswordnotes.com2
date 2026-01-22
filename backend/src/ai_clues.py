from __future__ import annotations

import hashlib
import json
import os
import re
from typing import Any, Dict, List, Tuple

from openai import OpenAI

# ------------------------------------------------------------
# OpenAI configuration (PROD SAFE)
# ------------------------------------------------------------
_OPENAI_API_KEY = (os.getenv("OPENAI_API_KEY") or "").strip()
_MODEL = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

# Create client only when key is present (prevents noisy failures + fallback loops)
_client = OpenAI(api_key=_OPENAI_API_KEY) if _OPENAI_API_KEY else None


def get_openai_status() -> Dict[str, Any]:
    """
    Used by /health to report whether clue generation is actually able to call OpenAI.
    """
    return {
        "openai_key_set": bool(_OPENAI_API_KEY),
        "openai_model": _MODEL,
        "openai_client_ready": _client is not None,
    }


# In-process cache (fast repeats)
_CACHE: Dict[str, Dict[str, Dict[str, str]]] = {}

# Reject clue if too short / too generic
_MIN_CLUE_CHARS = 18
_MAX_CLUE_CHARS = 170

_GENERIC_BAD_PAT = re.compile(
    r"\b(from your notes|in your notes|this note|the notes|the passage|the text|the evidence)\b|"
    r"\b(defined as|definition:|concept tied to|term from|key term)\b|"
    r"^([A-Za-z]{2,15})$",
    re.IGNORECASE,
)

# If clue is basically copied from evidence, reject it
_COPYLIKE_BAD_PAT = re.compile(r"^\s*(to|in order to|so that)\b", re.IGNORECASE)

_STOP_HINT_WORDS = {"notes", "note", "text", "passage", "evidence", "material", "reading"}


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _hash_key(payload: Any) -> str:
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode("utf-8", errors="ignore")).hexdigest()


def _answer_tokens_from_phrase(phrase: str) -> List[str]:
    toks = re.findall(r"[A-Za-z0-9]+", phrase or "")
    return [t.lower() for t in toks if t]


def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _leaks_answer(clue: str, answer: str, phrase: str) -> bool:
    """
    Strong leak guard:
    - blocks exact joined answer (letters only)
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


def _looks_copied_from_evidence(clue: str, evidence: str) -> bool:
    """
    Reject clues that are basically verbatim evidence (or huge chunks of it).
    This is what causes the "same long sentence" failure mode.
    """
    c = _norm_ws(clue).lower()
    e = _norm_ws(evidence).lower()
    if not c or not e:
        return False

    # Exact substring copy (strong signal)
    if len(c) >= 40 and c in e:
        return True

    # Quick n-gram overlap proxy (no heavy libs).
    def grams(s: str, n: int = 4) -> set:
        s2 = re.sub(r"[^a-z0-9 ]+", " ", s)
        s2 = re.sub(r"\s+", " ", s2).strip()
        if len(s2) < n:
            return set()
        return {s2[i : i + n] for i in range(0, len(s2) - n + 1)}

    cg = grams(c)
    eg = grams(e)
    if not cg or not eg:
        return False

    inter = len(cg & eg)
    ratio = inter / max(1, len(cg))
    if ratio >= 0.78 and len(c) >= 32:
        return True

    # Many bad copies start with "to enable you to..." etc.
    if _COPYLIKE_BAD_PAT.search(c) and len(c) >= 40:
        return True

    return False


def _is_bad_clue(clue: str, answer: str, phrase: str, evidence: str, used_keys: set) -> bool:
    clue = _norm_ws(clue)
    if not clue:
        return True
    if len(clue) < _MIN_CLUE_CHARS:
        return True
    if len(clue) > _MAX_CLUE_CHARS:
        return True
    if _GENERIC_BAD_PAT.search(clue):
        return True
    if any(w in clue.lower() for w in _STOP_HINT_WORDS):
        return True
    if _leaks_answer(clue, answer, phrase):
        return True
    if _looks_copied_from_evidence(clue, evidence):
        return True

    k = _clue_key(clue)
    if not k or k in used_keys:
        return True

    return False


def _split_sentences(sentences: List[str]) -> List[str]:
    out = []
    for s in sentences or []:
        s2 = _norm_ws(s)
        if len(s2) >= 8:
            out.append(s2)
    return out


def _stable_idx(answer: str, mod: int) -> int:
    """
    Deterministic spread so failures don't collapse to sentence 0 for all answers.
    """
    if mod <= 0:
        return 0
    h = hashlib.sha1((answer or "").encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16) % mod


def _select_sentence_pool(sentences: List[str], max_pool: int = 850) -> List[int]:
    """
    SPEED: On huge inputs, scoring every sentence per answer is expensive.
    We deterministically choose a high-signal subset for scoring, while still
    building evidence windows from the full sentence list.

    Returns list of sentence indices (sorted).
    """
    n = len(sentences)
    if n <= max_pool:
        return list(range(n))

    keep: List[int] = []

    bullet_re = re.compile(r"^\s*(\-|\*|•|\d+\.)\s+")
    for i, s in enumerate(sentences):
        if len(s) > 420:
            continue
        if bullet_re.search(s):
            keep.append(i)
            continue
        if ":" in s and len(s) <= 240:
            keep.append(i)
            continue
        if re.search(r"\".+?\"", s) and len(s) <= 320:
            keep.append(i)
            continue
        if re.search(r"\b(is|means|refers to|defined as|called)\b", s, re.IGNORECASE):
            keep.append(i)
            continue

    keep = sorted(set(keep))
    if len(keep) >= max_pool:
        return keep[:max_pool]

    remaining = [i for i in range(n) if i not in set(keep)]
    need = max_pool - len(keep)
    if remaining and need > 0:
        step = max(1, len(remaining) // need)
        sampled = remaining[::step][:need]
        keep.extend(sampled)

    return sorted(set(keep))[:max_pool]


def _best_sentence_indices(
    sentences: List[str],
    phrase: str,
    answer: str,
    k: int = 3,
    candidate_indices: List[int] | None = None,
) -> List[int]:
    """
    Score candidate sentences that contain tokens from the original phrase.
    If nothing matches, return deterministic indices spread across the document.
    """
    toks = set(_answer_tokens_from_phrase(phrase))
    a = re.sub(r"[^a-z]", "", (answer or "").lower())

    scored: List[Tuple[float, int]] = []
    cand = candidate_indices if candidate_indices is not None else list(range(len(sentences)))

    for i in cand:
        s = sentences[i]
        ls = s.lower()
        score = 0.0

        hit = sum(1 for t in toks if t and t in ls)
        score += hit * 2.2

        if a and a in re.sub(r"[^a-z]", "", ls):
            score += 2.0

        if re.search(r"\b(is|means|refers to|defined as|called)\b", s, re.IGNORECASE):
            score += 1.3

        L = len(s)
        if 40 <= L <= 220:
            score += 0.6
        elif L > 360:
            score -= 0.8

        if score > 0:
            scored.append((score, i))

    scored.sort(reverse=True)
    idxs = [i for _, i in scored[:k]]

    if not idxs and sentences:
        base = _stable_idx(answer, len(sentences))
        cand2 = [base, base - 2, base + 2, base - 5, base + 5]
        idxs = [i for i in cand2 if 0 <= i < len(sentences)]
        if not idxs:
            idxs = [0]

    return idxs[:k]


def _evidence_window(sentences: List[str], idx: int) -> str:
    parts = []
    for j in (idx - 1, idx, idx + 1):
        if 0 <= j < len(sentences):
            parts.append(sentences[j])
    ev = _norm_ws(" ".join(parts))
    return ev[:560]


def _deterministic_fallback(phrase: str, evidence: str) -> str:
    ev = _norm_ws(evidence)

    for t in sorted(set(_answer_tokens_from_phrase(phrase)), key=len, reverse=True):
        if len(t) >= 4:
            ev = re.sub(r"\b" + re.escape(t) + r"\b", "", ev, flags=re.IGNORECASE)

    ev = _norm_ws(ev)

    m = re.search(r"\b(is|means|refers to|defined as|called)\b\s+([^.;:]{18,180})", ev, re.IGNORECASE)
    if m:
        tail = _norm_ws(m.group(2)).strip(" .,:;")
        if len(tail) >= 18:
            return f"{tail}."

    words = [
        w for w in re.findall(r"[A-Za-z]{4,}", ev)
        if w.lower() not in {"this", "that", "with", "from", "then", "when", "where", "which"}
    ]
    if len(words) >= 2:
        return f"Topic involving {words[0]} and {words[1]}."
    if len(words) == 1:
        return f"Topic involving {words[0]}."
    return "Key idea described here."


_SYSTEM = """
You write high-quality crossword clues grounded ONLY in the evidence provided.

Hard rules:
- Do NOT include the answer (or any of its words) anywhere in the clue.
- Do NOT mention "notes", "text", "passage", or "evidence".
- Avoid templates like "Defined as", "Concept tied to", "Term from".
- Clues must be natural and specific (typically 6–16 words).
- Vary clue styles naturally across the batch (definition, description, relationship, cause/effect, example, etc.).
- Clues must NOT be identical or near-identical across different answers.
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
- Must be materially different from the avoid_clues list (if provided).
- If you cannot write a good clue from the evidence, write "UNSUPPORTED" (exactly).

Return ONLY valid JSON:
{
  "clues": [
    {"answer": "ANSWER", "clue": "CLUE"}
  ]
}
"""


def _call_openai(payload: dict, system: str, temperature: float) -> str:
    if _client is None:
        return ""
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

    Guarantees:
    - Always returns a clue for every answer (fallback)
    - Prevents repetition (duplicate detection + repair + deterministic final fallback)

    Speed:
    - On very large documents, uses a deterministic sentence pool for scoring
      instead of scanning every sentence for every answer.
    """
    sents = _split_sentences(sentences or [])
    if not sents:
        sents = [""]

    cand_idx = _select_sentence_pool(sents, max_pool=850)

    items = []
    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        phrase = (term_map.get(a) or a).strip()

        idxs = _best_sentence_indices(sents, phrase=phrase, answer=a, k=3, candidate_indices=cand_idx)
        if not idxs:
            idxs = [0]

        ev_parts = []
        for idx in idxs[:2]:
            ev_parts.append(_evidence_window(sents, idx))
        evidence = _norm_ws(" ".join(ev_parts))[:760]

        items.append({"answer": a, "phrase": phrase, "evidence": evidence})

    batch_size = 10
    batches = [items[i : i + batch_size] for i in range(0, len(items), batch_size)]

    out: Dict[str, Dict[str, str]] = {}
    used_keys: set = set()

    for batch in batches:
        payload = {"items": [{"answer": it["answer"], "evidence": it["evidence"]} for it in batch]}
        ck = _hash_key(payload)

        if ck in _CACHE:
            cached = _CACHE[ck]
            for a, obj in cached.items():
                clue = _norm_ws(obj.get("clue", ""))
                k = _clue_key(clue)
                if k and k not in used_keys:
                    used_keys.add(k)
                    out[a] = {"clue": clue}
            continue

        raw = _call_openai(payload, system=_SYSTEM, temperature=0.55)
        rows = _parse_json_list(raw)

        by_answer = {it["answer"]: it for it in batch}

        first_pass: Dict[str, str] = {}
        for it in batch:
            a = it["answer"]
            clue = ""
            for r in rows:
                if str(r.get("answer") or "").strip().upper() == a:
                    clue = _norm_ws(str(r.get("clue") or ""))
                    break
            if clue == "UNSUPPORTED":
                clue = ""
            first_pass[a] = clue

        batch_out: Dict[str, Dict[str, str]] = {}
        bad: List[Dict[str, str]] = []

        for it in batch:
            a = it["answer"]
            phrase = it["phrase"]
            evidence = it["evidence"]
            clue = first_pass.get(a, "")

            if _is_bad_clue(clue, answer=a, phrase=phrase, evidence=evidence, used_keys=used_keys):
                bad.append({"answer": a, "evidence": evidence})
            else:
                used_keys.add(_clue_key(clue))
                batch_out[a] = {"clue": clue}

        if bad:
            avoid = [obj["clue"] for _, obj in list(batch_out.items())[:8] if obj.get("clue")]

            repair_payload: Dict[str, Any] = {"items": bad}
            if avoid:
                repair_payload["avoid_clues"] = avoid

            raw2 = _call_openai(repair_payload, system=_REPAIR_SYSTEM, temperature=0.35)
            rows2 = _parse_json_list(raw2)
            rows2_by_a = {
                str(r.get("answer") or "").strip().upper(): _norm_ws(str(r.get("clue") or ""))
                for r in rows2
            }

            for b in bad:
                a = b["answer"]
                phrase = by_answer[a]["phrase"]
                evidence = by_answer[a]["evidence"]
                clue2 = rows2_by_a.get(a, "")
                if clue2 == "UNSUPPORTED":
                    clue2 = ""

                if _is_bad_clue(clue2, answer=a, phrase=phrase, evidence=evidence, used_keys=used_keys):
                    clue2 = _deterministic_fallback(phrase=phrase, evidence=evidence)

                k2 = _clue_key(clue2)
                if not k2 or k2 in used_keys:
                    clue2 = clue2.rstrip(" .") + " (specific detail)."
                    k2 = _clue_key(clue2)

                used_keys.add(k2)
                batch_out[a] = {"clue": clue2}

        _CACHE[ck] = batch_out
        out.update(batch_out)

    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        if a not in out or not _norm_ws(out[a].get("clue", "")):
            phrase = (term_map.get(a) or a).strip()
            idx = _stable_idx(a, len(sents)) if sents else 0
            ev = _evidence_window(sents, idx) if sents else ""
            out[a] = {"clue": _deterministic_fallback(phrase=phrase, evidence=ev)}

    return out

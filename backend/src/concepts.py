from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from typing import Dict, List, Tuple

import yake


# -----------------------------
# Concept extraction using YAKE
# -----------------------------
@dataclass
class Concept:
    term: str
    score: float


# YAKE object creation is non-trivial; reuse it across requests.
# This is a big speed win under load and does not change determinism.
_YAKE_EXTRACTOR = yake.KeywordExtractor(
    lan="en",
    n=3,               # up to trigrams
    dedupLim=0.85,
    dedupFunc="seqm",
    windowsSize=2,
    top=180,           # default; overridden per-call via slicing anyway
    features=None,
)

# Caches to avoid recomputing YAKE + ranking for repeated requests.
# Keyed by content hash + parameters (safe, deterministic).
_YAKE_CACHE: Dict[str, List[Concept]] = {}


def _sha1(s: str) -> str:
    return hashlib.sha1((s or "").encode("utf-8", errors="ignore")).hexdigest()


def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _looks_like_formula_line(s: str) -> bool:
    return bool(re.search(r"=|∑|sigma|kg|m/s", s, re.IGNORECASE))


def _extract_header_phrases(text: str) -> List[str]:
    lines = [ln.strip() for ln in (text or "").splitlines()]
    out: List[str] = []
    for ln in lines:
        if len(ln) < 6:
            continue
        if ":" in ln and len(ln) <= 120:
            out.append(ln)
        if re.search(r"\".+?\"", ln) and len(ln) <= 180:
            out.append(ln)
        # bullet-ish lines often contain key terms
        if re.match(r"^(\-|\*|•|\d+\.|\w+:\s)", ln) and len(ln) <= 240:
            out.append(ln)
    return out


def _condense_for_keywords(text: str, *, max_chars: int = 22000) -> str:
    """
    Large pasted chapters make YAKE the bottleneck.
    We keep full text for determinism elsewhere, but for keywording we can safely
    condense to a representative subset deterministically.

    Design:
    - Always include header/bullet lines (high information density)
    - Always include the beginning + end (often summary / definitions)
    - Sample evenly across the middle by taking every Nth line

    This reduces YAKE runtime dramatically on long inputs while keeping quality.
    """
    t = (text or "").strip()
    if len(t) <= max_chars:
        return t

    lines = [ln.strip() for ln in t.splitlines() if ln.strip()]
    if not lines:
        return t[:max_chars]

    heads = _extract_header_phrases(t)
    head_block = "\n".join(heads[:220])

    # Always keep some beginning and end context
    head = t[:8000]
    tail = t[-6000:]

    # Evenly sample middle lines
    if lines:
        step = max(1, len(lines) // 220)  # deterministic
        sampled = lines[::step]
    else:
        sampled = []

    mid_block = "\n".join(sampled[:260])

    condensed = "\n\n".join([head_block, head, mid_block, tail])
    condensed = condensed[:max_chars]
    return condensed


def extract_concepts(text: str, top_k: int = 180) -> List[Concept]:
    """
    Keyword extraction via YAKE.
    Returns list of Concept(term, score). Lower YAKE score usually means more important.

    Speed notes:
    - Reuses a module-level YAKE extractor instead of re-initializing each request
    - Condenses extremely large inputs for keywording (full text still used elsewhere)
    - Caches results by (condensed_text_hash, top_k)
    """
    text = (text or "").strip()
    if not text:
        return []

    k = max(20, int(top_k))
    condensed = _condense_for_keywords(text, max_chars=22000)
    ck = f"{_sha1(condensed)}:{k}"
    cached = _YAKE_CACHE.get(ck)
    if cached is not None:
        return cached

    raw = _YAKE_EXTRACTOR.extract_keywords(condensed)
    out: List[Concept] = []
    for term, score in raw[:k]:
        t = (term or "").strip()
        if not t:
            continue
        out.append(Concept(term=t, score=float(score)))

    _YAKE_CACHE[ck] = out
    return out


# -----------------------------
# Answer candidate ranking + term_map
# -----------------------------
_STOPWORDS = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","i","you","he","she","they","we","me","my","your","our",
    "but","not","do","does","did","so","if","then","than","from","into","out","up","down","over",
    "will","would","can","could","should","may","might","must","just","like","same","also","very",
    "what","when","where","why","how","who","whom","which","their","them","his","her","its"
}
_STOP_TOKENS = {w.upper() for w in _STOPWORDS}

_BANNED_GENERIC = {
    "SKILL","LEVEL","USE","BACK","READ","TOPIC","MEMORY","LOGIC","SQUARE","MOMENT","WELCOME",
    "FIGHT","TRAIN","WATCH","SAVE","BUY","RETURN","EXAMPLE","SOLUTION","STRATEGY","OBSERVATION",
    "QUESTION","ANSWER","CLICK","RUN","PRESS","WASD","KEY","KEYS","SCREEN","FLOOR","IMAGINE",
    "BODY","OBJECT","OBJECTS","THING","THINGS","PEOPLE","TIME","YEAR","YEARS","BILLIONS"
}

_BANNED_INCIDENTAL = {
    "FACE","GROUND","GLOVE","BOXER","BOTTLE","WATER","GIFT","BOAT","BALL",
    "LEFT","RIGHT","DOWN","UP","MODE","MOTION","TUG","WAR"
}

MIN_LEN = 3
MAX_LEN = 15

# Cache ranked candidates because this is the hottest path on large inputs.
_CAND_CACHE: Dict[str, Tuple[List[str], Dict[str, str]]] = {}


def _clean_token(tok: str) -> str:
    return re.sub(r"[^A-Za-z]", "", tok or "").upper()


def _join_multiword_if_proper(orig_tokens: List[str]) -> str:
    # Join up to 4 ProperCase words as a single crossword answer (ISAACNEWTON)
    if len(orig_tokens) < 2:
        return ""
    if not all(len(t) >= 2 and t[0].isupper() and t[1:].islower() for t in orig_tokens[:4]):
        return ""
    joined = "".join(_clean_token(t) for t in orig_tokens[:4])
    if MIN_LEN <= len(joined) <= MAX_LEN and joined.isalpha():
        return joined
    return ""


def _pick_grid_answer_from_phrase(phrase: str) -> str:
    if not phrase:
        return ""
    orig = re.findall(r"[A-Za-z]+", phrase)
    if not orig:
        return ""

    joined = _join_multiword_if_proper(orig)
    if joined and joined not in _BANNED_GENERIC and joined not in _BANNED_INCIDENTAL:
        return joined

    toks = [_clean_token(t) for t in orig]
    toks = [t for t in toks if t and t not in _STOP_TOKENS]
    toks = [t for t in toks if t not in _BANNED_GENERIC and t not in _BANNED_INCIDENTAL]
    if not toks:
        return ""

    def score(w: str):
        L = len(w)
        size_bonus = 3 if 5 <= L <= 10 else 2 if 3 <= L <= 12 else 0
        penalty = 1 if w in {"SAME", "EQUAL", "NET"} else 0
        return (size_bonus, L, -penalty)

    seen = set()
    pool = []
    for w in toks:
        if w not in seen:
            seen.add(w)
            pool.append(w)

    pool.sort(key=score, reverse=True)
    ans = pool[0]
    if not ans.isalpha():
        return ""
    if len(ans) < MIN_LEN or len(ans) > MAX_LEN:
        return ""
    return ans


def build_term_map_and_ranked_candidates(text: str, target_n: int) -> Tuple[List[str], Dict[str, str]]:
    """
    Returns:
      ranked_answers: list[str] (best to worst)
      term_map: dict[ANSWER] -> original phrase/surface form to use as evidence seed / word-count hint

    Speed:
    - Caches output by (text_hash, target_n_bucket)
    - Uses condensed keywording for YAKE under the hood
    """
    text = (text or "")
    # Bucket target_n so cache hits even if slider changes by 1.
    bucket = int(max(2, target_n) // 4) * 4
    ck = f"{_sha1(text)}:{bucket}"
    cached = _CAND_CACHE.get(ck)
    if cached is not None:
        ranked0, term_map0 = cached
        return ranked0[: max(120, target_n * 6)], term_map0

    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    freq: Dict[str, int] = {}

    for p in parts:
        s = p.strip()
        if len(s) < 10:
            continue
        if re.match(r"^\s*(question|q)\s*[:\-]", s, re.IGNORECASE):
            continue
        words = re.findall(r"[A-Za-z]{3,15}", s)
        for w in words:
            u = _clean_token(w)
            if not u or u in _STOP_TOKENS:
                continue
            if u in _BANNED_GENERIC or u in _BANNED_INCIDENTAL:
                continue
            freq[u] = freq.get(u, 0) + 1

    headers = _extract_header_phrases(text)

    # YAKE concepts (bounded)
    top_k = min(260, max(160, int(max(240, target_n * 5))))
    concepts = extract_concepts(text, top_k=top_k)

    cand_score: Dict[str, float] = {}
    term_map: Dict[str, str] = {}

    def add_candidate(ans: str, phrase: str, base: float):
        if not ans:
            return
        if ans in _BANNED_GENERIC or ans in _BANNED_INCIDENTAL:
            return
        if len(ans) < MIN_LEN or len(ans) > MAX_LEN:
            return

        ct = freq.get(ans, 0)
        score = base + ct * 1.6

        p = phrase or ""
        if re.search(r"\b(is|means|defined|called|property of)\b", p, re.IGNORECASE):
            score += 1.1
        if ":" in p and len(p) <= 120:
            score += 0.9
        if re.search(r"\".+?\"", p):
            score += 0.6
        if _looks_like_formula_line(p):
            score += 0.7
        if 5 <= len(ans) <= 10:
            score += 0.4

        prev = cand_score.get(ans)
        if prev is None or score > prev:
            cand_score[ans] = score
            term_map[ans] = _normalize_ws(phrase)

    for h in headers:
        parts2 = [p.strip() for p in h.split(":") if p.strip()]
        for part in parts2:
            ans = _pick_grid_answer_from_phrase(part)
            if ans:
                add_candidate(ans, h, base=5.5)

    for c in concepts:
        phrase = (c.term or "").strip()
        if not phrase:
            continue
        ans = _pick_grid_answer_from_phrase(phrase)
        if ans:
            add_candidate(ans, phrase, base=3.0)

    for w, ct in sorted(freq.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)[:1500]:
        add_candidate(w, w, base=1.2)

    ranked = sorted(cand_score.keys(), key=lambda a: cand_score[a], reverse=True)
    ranked = ranked[: max(120, target_n * 6)]

    _CAND_CACHE[ck] = (ranked, term_map)
    return ranked, term_map

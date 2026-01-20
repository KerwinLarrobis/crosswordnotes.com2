from __future__ import annotations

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


def extract_concepts(text: str, top_k: int = 180) -> List[Concept]:
    """
    Fast keyword extraction via YAKE.
    Returns list of Concept(term, score). Lower YAKE score usually means more important.
    """
    text = (text or "").strip()
    if not text:
        return []

    # YAKE config tuned for speed + reasonable quality
    kw_extractor = yake.KeywordExtractor(
        lan="en",
        n=3,               # up to trigrams
        dedupLim=0.85,
        dedupFunc="seqm",
        windowsSize=2,
        top=max(20, int(top_k)),
        features=None
    )

    raw = kw_extractor.extract_keywords(text)
    out: List[Concept] = []
    for term, score in raw:
        t = (term or "").strip()
        if not t:
            continue
        out.append(Concept(term=t, score=float(score)))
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


def _clean_token(tok: str) -> str:
    return re.sub(r"[^A-Za-z]", "", tok or "").upper()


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
    return out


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
    """
    text = (text or "")
    # quick sentence-ish split for frequency
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    freq: Dict[str, int] = {}

    for p in parts:
        s = p.strip()
        if len(s) < 10:
            continue
        # skip explicit question prompts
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

    # YAKE concepts
    concepts = extract_concepts(text, top_k=max(240, target_n * 5))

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

    # Frequent terms
    for w, ct in sorted(freq.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)[:1500]:
        add_candidate(w, w, base=1.2)

    ranked = sorted(cand_score.keys(), key=lambda a: cand_score[a], reverse=True)
    return ranked[: max(120, target_n * 6)], term_map

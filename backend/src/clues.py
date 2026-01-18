import re
from typing import List, Optional, Tuple

import nltk
from nltk.corpus import wordnet as wn


STOP = {
    "i","me","my","mine","we","us","our","ours","you","your","yours",
    "he","him","his","she","her","hers","they","them","their","theirs",
    "this","that","these","those",
    "a","an","the","and","or","but","so","then","yet","when","while","because",
    "to","of","in","on","at","for","by","from","with","without","into","over","under",
    "is","are","was","were","be","been","being","do","does","did","not","no",
    "let","will","soon","now",
}

BAD_START = {
    "of","and","or","to","then","because","if","so","but","while","when","from","with","without","into","over","under",
}

PRONOUNS = {"i","we","you","he","she","they","me","us","him","her","them","my","our","your","their","his","hers","theirs"}


def _clean(s: str) -> str:
    s = (s or "").strip()
    s = re.sub(r"\s+", " ", s)
    s = s.replace("donot", "do not")
    return s.strip()


def _shorten(s: str, limit: int = 115) -> str:
    s = (s or "").strip()
    if len(s) <= limit:
        return s
    return s[:limit - 3].rstrip() + "..."


def _cap_first(s: str) -> str:
    s = (s or "").strip()
    return s[:1].upper() + s[1:] if s else s


def _strip_articles(s: str) -> str:
    return re.sub(r"^(a|an|the)\s+", "", (s or "").strip(), flags=re.IGNORECASE).strip()


def _contains_term(sent: str, term: str) -> bool:
    # strict-ish: full-word match if term is alphabetic; otherwise substring
    if not term:
        return False
    t = term.strip()
    if re.fullmatch(r"[A-Za-z ]+", t):
        patt = r"\b" + re.escape(t) + r"\b"
        return re.search(patt, sent, flags=re.IGNORECASE) is not None
    return t.lower() in sent.lower()


def _has_balanced_parens(s: str) -> bool:
    return s.count("(") == s.count(")")


def _sanitize_definition_rhs(rhs: str, term: str) -> Optional[str]:
    rhs = _clean(rhs)
    rhs = re.split(r"[.;:]", rhs)[0].strip()
    rhs = rhs.strip(" ,;:-")
    rhs = _strip_articles(rhs)

    # reject tiny/vague
    if len(rhs) < 10:
        return None

    # avoid answer leakage
    if term and term.lower() in rhs.lower():
        return None

    # reject pronoun-led fragments
    first = rhs.split(" ", 1)[0].lower()
    if first in BAD_START or first in PRONOUNS:
        return None

    # reject dangling parens
    if not _has_balanced_parens(rhs):
        rhs = rhs.replace("(", "").replace(")", "")
        rhs = rhs.strip()

    rhs = rhs.strip("()[]{} ").strip()
    if len(rhs) < 10:
        return None

    return _cap_first(_shorten(rhs, 110))


def _appositive_definition(sent: str, term: str) -> Optional[str]:
    """
    "Amenti, the land of the dead" -> "Land of the dead"
    """
    s = _clean(sent).rstrip(".")
    if not s:
        return None

    m = re.search(
        rf"\b{re.escape(term)}\b\s*,\s*(?:the|a|an)\s+([^.;:]+)",
        s,
        flags=re.IGNORECASE,
    )
    if not m:
        return None

    rhs = m.group(1).strip()
    rhs = rhs.split(";")[0].split(",")[0].strip()
    rhs = rhs.strip(" ,;:-")
    rhs = _strip_articles(rhs)

    if len(rhs) < 10:
        return None

    if not _has_balanced_parens(rhs):
        rhs = rhs.replace("(", "").replace(")", "").strip()

    first = rhs.split(" ", 1)[0].lower()
    if first in BAD_START or first in PRONOUNS:
        return None

    return _cap_first(_shorten(rhs, 95))


def _definitional_rhs(sent: str, term: str) -> Optional[str]:
    """
    "X is/means/refers to ..." -> definition phrase
    """
    s = _clean(sent).rstrip(".")
    if not s:
        return None

    patterns = [
        re.compile(rf"^\s*{re.escape(term)}\s+(is|are|means|refers to|defined as)\s+(.+)$", re.IGNORECASE),
        re.compile(rf".*\b{re.escape(term)}\b\s+(is|are|means|refers to|defined as)\s+(.+)$", re.IGNORECASE),
    ]

    for p in patterns:
        m = p.match(s)
        if not m:
            continue
        rhs = m.group(2).strip()

        rhs = re.split(r"(?:\s+which\s+|\s+that\s+|\s+who\s+)", rhs, maxsplit=1)[0].strip()
        if len(rhs) > 140:
            rhs = rhs.split(",")[0].strip()

        out = _sanitize_definition_rhs(rhs, term)
        if out:
            return out

    return None


def _wordnet_gloss(answer: str) -> Optional[str]:
    """
    Offline dictionary definition for SINGLE-WORD answers.
    """
    if not re.fullmatch(r"[A-Z]+", answer or ""):
        return None

    synsets = wn.synsets(answer.lower())
    if not synsets:
        return None

    gloss = synsets[0].definition().strip().rstrip(".")
    gloss = re.sub(r"\s{2,}", " ", gloss).strip()
    gloss = _strip_articles(gloss)

    if len(gloss) < 10:
        return None

    if "important concept" in gloss.lower():
        return None

    first = gloss.split(" ", 1)[0].lower()
    if first in BAD_START or first in PRONOUNS:
        return None

    return _cap_first(_shorten(gloss, 110))


def _best_np_near_term(sent: str, term: str) -> Optional[str]:
    """
    Build a *natural* noun-phrase-like clue from tokens near the term.
    - preserves word order
    - extracts contiguous JJ/NN chunks
    """
    s = _clean(sent).rstrip(".")
    if not s:
        return None

    try:
        toks = nltk.word_tokenize(s)
        tags = nltk.pos_tag(toks)
    except LookupError:
        return None

    term_words = [w.lower() for w in re.findall(r"[A-Za-z]+", term)]
    if not term_words:
        return None

    hit = None
    for i, (w, _) in enumerate(tags):
        ww = re.sub(r"[^A-Za-z]", "", w).lower()
        if ww == term_words[0]:
            hit = i
            break
    if hit is None:
        hit = len(tags) // 2

    lo = max(0, hit - 12)
    hi = min(len(tags), hit + 13)
    window = tags[lo:hi]

    filtered: List[Tuple[str, str]] = []
    for w, t in window:
        ww = re.sub(r"[^A-Za-z]", "", w).lower()
        if not ww:
            continue
        if ww in STOP:
            continue
        if ww in term_words:
            continue
        filtered.append((ww, t))

    if not filtered:
        return None

    best_chunk = []
    cur = []
    for w, t in filtered:
        is_np = t.startswith("JJ") or t.startswith("NN")
        if is_np:
            cur.append(w)
        else:
            if len(cur) >= 2:
                best_chunk = max(best_chunk, cur, key=lambda ch: (sum(len(x) for x in ch), len(ch)))
            cur = []
    if len(cur) >= 2:
        best_chunk = max(best_chunk, cur, key=lambda ch: (sum(len(x) for x in ch), len(ch)))

    if not best_chunk:
        words = [w for w, t in filtered if (t.startswith("JJ") or t.startswith("NN"))]
        if len(words) < 2:
            return None
        best_chunk = words[:4]

    phrase = " ".join(best_chunk).strip()
    phrase = _strip_articles(phrase).strip(" ,;:-")

    if len(phrase) < 10:
        return None

    first = phrase.split(" ", 1)[0].lower()
    if first in BAD_START or first in PRONOUNS:
        return None

    return _cap_first(_shorten(phrase, 85))


def _quality_score(clue: str) -> float:
    """
    Higher is better. This is a ranking heuristic.
    """
    s = _clean(clue)
    if not s:
        return -1e9

    score = 0.0

    first = s.split(" ", 1)[0].lower()
    if first in BAD_START:
        score -= 30
    if first in PRONOUNS:
        score -= 25

    if not _has_balanced_parens(s):
        score -= 25
    if re.search(r"\b(of this|of that|then\b|because\b)\b", s.lower()):
        score -= 18

    L = len(s)
    if 30 <= L <= 110:
        score += 12
    elif L < 10:
        score -= 40
    elif L > 135:
        score -= 10

    low = s.lower()
    if "from the notes" in low or "term from" in low or "appearing in" in low:
        score -= 40

    if re.search(r"\b(used|made|forms|creates|occurs|means|refers|defined)\b", low):
        score += 4

    return score


def make_clue(
    sentences: List[str],
    term: str,
    answer: str,
    word_count: int,
    is_abbr: bool,
) -> Optional[str]:
    """
    Returns a REAL clue, or None if we can't generate a real clue.
    IMPORTANT:
    - This function will NEVER include "(N letters)".
    - It will ONLY include "(N words)" for multi-word terms, plus "(Abbr.)" when applicable.
    """
    term = (term or "").strip()
    answer = (answer or "").strip()

    hits = []
    for s in (sentences or []):
        s0 = _clean(s)
        if s0 and term and _contains_term(s0, term):
            hits.append(s0)

    if not hits and answer and re.fullmatch(r"[A-Z]+", answer):
        aw = answer.lower()
        for s in (sentences or []):
            s0 = _clean(s)
            if s0 and re.search(rf"\b{re.escape(aw)}\b", s0.lower()):
                hits.append(s0)

    hits.sort(key=lambda x: abs(len(x) - 110))

    candidates: List[str] = []

    for s in hits[:14]:
        c = _appositive_definition(s, term) if term else None
        if c:
            candidates.append(c)

    for s in hits[:14]:
        c = _definitional_rhs(s, term) if term else None
        if c:
            candidates.append(c)

    if word_count == 1:
        c = _wordnet_gloss(answer)
        if c:
            candidates.append(c)

    if hits:
        c = _best_np_near_term(hits[0], term if term else answer)
        if c:
            candidates.append(c)

    seen = set()
    uniq = []
    for c in candidates:
        key = re.sub(r"[^a-z0-9]+", "", c.lower())
        if key and key not in seen:
            seen.add(key)
            uniq.append(c)

    if not uniq:
        return None

    uniq.sort(key=_quality_score, reverse=True)
    clue_core = uniq[0]

    bad = clue_core.lower()
    if len(clue_core) < 10:
        return None
    if bad.split(" ", 1)[0] in BAD_START:
        return None
    if not _has_balanced_parens(clue_core):
        return None
    if "from the notes" in bad or "term from" in bad:
        return None

    tags = []
    if word_count >= 2:
        tags.append(f"({word_count} words)")
    if is_abbr:
        tags.append("(Abbr.)")

    out = clue_core + ((" " + " ".join(tags)) if tags else "")
    out = re.sub(r"\s{2,}", " ", out).strip()
    return out

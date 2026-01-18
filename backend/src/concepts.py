from dataclasses import dataclass
import re
import yake

# Limit the text processed by YAKE for speed
MAX_CONCEPT_CHARS = 15000

@dataclass
class Concept:
    term: str
    score: float
    evidence: str

def _clean_term(term: str) -> str:
    term = (term or "").strip()
    term = re.sub(r"\s+", " ", term)
    return term

def _crossword_answer(term: str) -> str:
    return re.sub(r"[^A-Za-z]", "", term or "").upper()

def extract_concepts(text: str, top_k: int = 30) -> list[Concept]:
    """
    YAKE-only concept extraction (no spaCy).
    Returns a list of Concept(term, score, evidence).
    Higher score = better candidate.
    """
    text = (text or "").strip()
    if not text:
        return []

    text2 = text[:MAX_CONCEPT_CHARS]

    # n=3 means up to 3-word keyphrases
    kw = yake.KeywordExtractor(lan="en", n=3, top=top_k * 4)
    yake_hits = kw.extract_keywords(text2)

    concepts: list[Concept] = []
    seen_answers = set()

    for phrase, yake_score in yake_hits:
        term = _clean_term(phrase)
        ans = _crossword_answer(term)

        # keep answers crossword-friendly
        if len(ans) < 3 or len(ans) > 12:
            continue
        if not ans.isalpha():
            continue
        if ans in seen_answers:
            continue
        seen_answers.add(ans)

        # YAKE: lower score is better, so invert it
        score = 1.0 / (float(yake_score) + 1e-9)

        concepts.append(
            Concept(
                term=term,
                score=score,
                evidence="YAKE",
            )
        )

        if len(concepts) >= top_k:
            break

    concepts.sort(key=lambda c: c.score, reverse=True)
    return concepts

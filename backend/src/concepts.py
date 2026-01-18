from dataclasses import dataclass
import re
import yake
import spacy

# Limit the text processed by spaCy + YAKE for speed (does NOT affect crossword legality)
MAX_CONCEPT_CHARS = 15000

_nlp = None

def _get_nlp():
    global _nlp
    if _nlp is None:
        _nlp = spacy.load("en_core_web_sm")
    return _nlp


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
    text = (text or "").strip()
    if not text:
        return []

    # Speed cap (safe): concept extraction only
    text2 = text[:MAX_CONCEPT_CHARS]

    kw = yake.KeywordExtractor(lan="en", n=3, top=top_k * 3)
    yake_hits = kw.extract_keywords(text2)

    doc = _get_nlp()(text2)
    noun_phrases = set(_clean_term(np.text.lower()) for np in doc.noun_chunks if len(np.text) <= 40)

    concepts: list[Concept] = []
    seen_answers = set()

    for phrase, yake_score in yake_hits:
        term = _clean_term(phrase)
        ans = _crossword_answer(term)

        if len(ans) < 3 or len(ans) > 12:
            continue
        if ans in seen_answers:
            continue
        seen_answers.add(ans)

        boost = 1.3 if term.lower() in noun_phrases else 1.0
        score = (1.0 / (yake_score + 1e-6)) * boost

        concepts.append(
            Concept(
                term=term,
                score=score,
                evidence="YAKE + NP boost" if boost > 1 else "YAKE",
            )
        )

        if len(concepts) >= top_k:
            break

    concepts.sort(key=lambda c: c.score, reverse=True)
    return concepts

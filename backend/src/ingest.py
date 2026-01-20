import re
from typing import List, Tuple


def _clean_text(text: str) -> str:
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    # Collapse excessive blank lines
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _split_sentences_fast(text: str) -> List[str]:
    """
    Lightweight sentence split:
    - Splits on punctuation boundaries
    - Also treats short lines / bullet lines as sentence-like units
    - Avoids heavy NLP dependencies entirely (faster + no downloads)
    """
    text = _clean_text(text)
    if not text:
        return []

    # First split by lines to preserve bullets/headers
    lines = [ln.strip() for ln in text.split("\n")]
    units: List[str] = []
    for ln in lines:
        if not ln:
            continue
        # If it's a bullet/header-like line, keep as a unit
        if re.match(r"^(\-|\*|•|\d+\.|\w+:\s)", ln) and len(ln) <= 240:
            units.append(ln)
            continue
        units.append(ln)

    joined = " ".join(units)

    # Split on sentence-ending punctuation
    parts = re.split(r"(?<=[.!?])\s+", joined)
    out: List[str] = []
    for p in parts:
        s = p.strip()
        if len(s) >= 8:
            out.append(s)
    return out


def split_sentences_with_flags(text: str) -> List[Tuple[str, bool]]:
    """
    Returns [(sentence, is_question_like)].

    We mark question-like sentences to help concept extraction avoid
    pulling answers mostly from prompts/questions.
    """
    sents = _split_sentences_fast(text)
    out: List[Tuple[str, bool]] = []
    for s in sents:
        ss = s.strip()
        if not ss:
            continue
        is_q = bool(re.match(r"^\s*(question|q)\s*[:\-]", ss, re.IGNORECASE)) or ("?" in ss)
        out.append((ss, is_q))
    return out


def build_doc(text: str):
    """
    Returns a lightweight object with:
      - text
      - sentences (list[str])
    """
    text = _clean_text(text)
    sentences = _split_sentences_fast(text)

    class Doc:
        pass

    doc = Doc()
    doc.text = text
    doc.sentences = sentences
    return doc

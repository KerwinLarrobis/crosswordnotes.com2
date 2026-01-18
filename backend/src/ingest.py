import os
import re
import nltk

# --- NLTK data on cloud hosts (Render) ---
# Render containers start empty, so we ensure punkt is available.
# We store it in a writable local folder so downloads persist within the container.
_NLTK_DIR = os.path.join(os.path.dirname(__file__), ".nltk_data")
os.makedirs(_NLTK_DIR, exist_ok=True)
if _NLTK_DIR not in nltk.data.path:
    nltk.data.path.append(_NLTK_DIR)

# Download quietly if missing (won't spam logs)
try:
    nltk.data.find("tokenizers/punkt")
except LookupError:
    nltk.download("punkt", download_dir=_NLTK_DIR, quiet=True)

try:
    nltk.data.find("tokenizers/punkt_tab")
except LookupError:
    # newer NLTK sometimes expects this
    nltk.download("punkt_tab", download_dir=_NLTK_DIR, quiet=True)


def _clean_text(text: str) -> str:
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def build_doc(text: str):
    """
    Returns a lightweight object with:
      - text
      - sentences (list[str])

    This avoids heavy NLP work inside the request path when possible.
    """
    text = _clean_text(text)

    # Sentence split using NLTK (robust + fast)
    try:
        sents = nltk.sent_tokenize(text)
    except Exception:
        # ultra-safe fallback
        sents = re.split(r"(?<=[.!?])\s+", text)

    # Clean sentences a bit
    sentences = []
    for s in sents:
        s = s.strip()
        if len(s) >= 8:
            sentences.append(s)

    class Doc:
        pass

    doc = Doc()
    doc.text = text
    doc.sentences = sentences
    return doc

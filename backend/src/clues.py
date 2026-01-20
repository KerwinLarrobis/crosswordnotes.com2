from __future__ import annotations

import re
from typing import Optional


def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def make_clue(term: str, answer: Optional[str] = None) -> str:
    """
    Lightweight deterministic clue maker (NO NLTK).
    This exists only as a fallback; AI clues should be used for quality.
    """
    term = _normalize_ws(term)
    if not term:
        return "Key term from the passage"

    # Remove the answer if it appears to avoid leaking
    if answer:
        term = re.sub(re.escape(answer), "", term, flags=re.IGNORECASE).strip()

    # If term looks like a definition header, use that
    # e.g. "Photosynthesis: process by which..."
    if ":" in term and len(term) <= 140:
        left, right = term.split(":", 1)
        right = right.strip()
        if len(right) >= 10:
            return right[:160].rstrip(" .") + "."

    # Simple descriptive fallback
    words = re.findall(r"[A-Za-z0-9]+", term)
    snippet = " ".join(words[:12]).strip()
    if not snippet:
        return "Key term from the passage"

    # Make it crossword-like
    if len(snippet) > 160:
        snippet = snippet[:157].rstrip() + "…"
    return snippet.rstrip(" .") + "."

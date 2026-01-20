from __future__ import annotations

import hashlib
import json
import os
from typing import Dict, List

from openai import OpenAI

client = OpenAI()

_MODEL = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip()
_CACHE: Dict[str, Dict] = {}


def _hash_key(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8", errors="ignore")).hexdigest()


def _word_count_from_term(term: str) -> int:
    return len([w for w in term.strip().split() if w])


def _build_evidence(sentences: List[str], term: str) -> List[str]:
    toks = set(term.lower().split())
    ev = []
    for s in sentences:
        ls = s.lower()
        if any(t in ls for t in toks):
            ev.append(s.strip())
        if len(ev) >= 5:
            break
    return ev


def build_ai_clue_map(sentences, term_map, answers):
    """
    Returns:
      { ANSWER: { "clue": str } }
    """

    out: Dict[str, Dict] = {}

    batches = []
    cur = []

    for a in answers:
        cur.append(a)
        if len(cur) >= 8:
            batches.append(cur)
            cur = []
    if cur:
        batches.append(cur)

    for batch in batches:
        payload = []

        for a in batch:
            orig = term_map.get(a, a)
            ev = _build_evidence(sentences, orig)
            payload.append(
                {
                    "answer": a,
                    "original": orig,
                    "word_count": _word_count_from_term(orig),
                    "evidence": ev,
                }
            )

        key = _hash_key(json.dumps(payload, sort_keys=True))
        if key in _CACHE:
            out.update(_CACHE[key])
            continue

        prompt = f"""
You are creating crossword clues.

Rules:
- Clues must be natural, varied, and informative.
- Use the evidence to understand context.
- Do NOT use templates like:
  "Concept tied to..."
  "Defined as..."
  "This term refers to..."
- Avoid repeating structures.
- Do NOT label clue types.
- Do NOT mention "notes", "passage", or "text".
- Clues must help the solver think toward the answer.
- Use paraphrasing, inference, and understanding.
- Fill-in-the-blank only if it fits naturally.
- Each clue should feel different from the others.

For multi-word answers, append "(N words)" at the end of the clue.

Return JSON:
{{ "ANSWER": "clue" }}

Items:
{json.dumps(payload, indent=2)}
"""

        res = client.chat.completions.create(
            model=_MODEL,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.65,
        )

        txt = res.choices[0].message.content.strip()

        try:
            data = json.loads(txt)
        except Exception:
            data = {}

        block = {}
        for a in batch:
            clue = (data.get(a) or "").strip()

            if not clue:
                orig = term_map.get(a, a)
                wc = _word_count_from_term(orig)
                clue = orig
                if wc > 1:
                    clue += f" ({wc} words)"

            block[a] = {"clue": clue}

        _CACHE[key] = block
        out.update(block)

    return out

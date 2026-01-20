# ai_clues.py — balanced, fast, grounded, diverse

import json
import os
import re
import hashlib
from typing import Dict, List, Tuple, Optional
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, as_completed

from openai import OpenAI


_CLIENT: Optional[OpenAI] = None
_CLUE_CACHE: OrderedDict[str, Dict[str, str]] = OrderedDict()
_CLUE_CACHE_MAX = 140


def _get_client(api_key: str) -> OpenAI:
    global _CLIENT
    if _CLIENT is None:
        _CLIENT = OpenAI(api_key=api_key)
    return _CLIENT


def _cache_get(k: str):
    v = _CLUE_CACHE.get(k)
    if v:
        _CLUE_CACHE.move_to_end(k)
    return v


def _cache_set(k: str, v: Dict[str, str]):
    _CLUE_CACHE[k] = v
    _CLUE_CACHE.move_to_end(k)
    while len(_CLUE_CACHE) > _CLUE_CACHE_MAX:
        _CLUE_CACHE.popitem(last=False)


def _normalize(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "")).strip()


def _strip_answer(clue: str, ans: str) -> str:
    if ans.lower() in clue.lower():
        return ""
    return clue.strip(" .")


BAD_PHRASES = re.compile(
    r"context clue|from your notes|text mentions|the answer",
    re.IGNORECASE
)


def _bad(clue: str) -> bool:
    return not clue or len(clue) < 6 or BAD_PHRASES.search(clue)


def _loose_grounded(clue: str, evidence: str) -> bool:
    # allow paraphrase but require some semantic tie
    ev = evidence.lower()
    cl = clue.lower()
    words = re.findall(r"[a-z]{4,}", ev)
    return any(w in cl for w in words[:10]) or len(words) < 4


def _cloze(answer: str, ev: str) -> str:
    ev = _normalize(ev)
    ev = ev[:180].rsplit(" ", 1)[0]
    ev = re.sub(answer, "____", ev, flags=re.IGNORECASE)
    return f"Complete this note: {ev}"


SYSTEM = """You write crossword clues grounded in the provided evidence.

Rules:
- Do NOT include the answer.
- Do NOT say 'from your notes' or similar.
- Prefer explanatory, paraphrased clues.
- Only use cloze (____) if necessary.
- 6–16 words.

Return JSON only:
{"clues":[{"answer":"WORD","clue":"..."}]}
"""


def _call(client, model, payload):
    r = client.chat.completions.create(
        model=model,
        temperature=0.25,
        max_tokens=900,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": json.dumps(payload)},
        ],
    )
    return r.choices[0].message.content or ""


def _parse(raw):
    try:
        j = json.loads(raw)
    except:
        return []
    return [(x["answer"], x["clue"]) for x in j.get("clues", []) if x.get("answer") and x.get("clue")]


def build_ai_clue_map(sentences, term_map, answers):

    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        return {}

    model = os.getenv("OPENAI_MODEL") or "gpt-4o-mini"
    client = _get_client(api_key)

    sent_blob = "\n".join(sentences[:200])
    key = hashlib.sha1((sent_blob + "|" + "|".join(sorted(answers))).encode()).hexdigest()

    cached = _cache_get(key)
    if cached:
        return cached

    items = []
    ev_map = {}

    for a in answers:
        term = term_map.get(a, a)
        ev = next((s for s in sentences if term.lower() in s.lower()), "")
        if not ev:
            ev = sentences[0] if sentences else term
        ev_map[a] = ev
        items.append({"answer": a, "evidence": ev})

    payload = {"items": items}
    raw = _call(client, model, payload)
    parsed = _parse(raw)

    out = {}
    used = set()

    for ans, clue in parsed:
        clue = _strip_answer(clue, ans)
        if _bad(clue):
            continue
        if not _loose_grounded(clue, ev_map.get(ans, "")):
            continue
        key = clue.lower()
        if key in used:
            continue
        used.add(key)
        out[ans] = clue

    # Only fallback for missing
    for a in answers:
        if a not in out:
            out[a] = _cloze(a, ev_map.get(a, ""))

    _cache_set(key, out)
    return out

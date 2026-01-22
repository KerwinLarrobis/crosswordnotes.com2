from __future__ import annotations

import hashlib
import os
import random
import re
import time
from typing import Any, Dict, List

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from src.ingest import build_doc, split_sentences_with_flags
from src.concepts import build_term_map_and_ranked_candidates
from src.crossword import generate_crossword
from src.numbering import compute_numbers, number_map
from src.generator import crop_grid_to_square, is_single_component, count_intersections, filled_count
from src.ai_clues import build_ai_clue_map, get_openai_status

# Text limits (backend safety)
HARD_LIMIT = 50000

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # restrict later if you want
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenerateIn(BaseModel):
    text: str
    n_terms: int


_RESP_CACHE: Dict[str, Any] = {}
_RESP_CACHE_TTL = 300.0


def _resp_cache_key(text: str, n_terms: int) -> str:
    return hashlib.sha1(f"{n_terms}:{text}".encode("utf-8", errors="ignore")).hexdigest()


def _resp_cache_get(key: str):
    v = _RESP_CACHE.get(key)
    if not v:
        return None
    ts = v.get("_ts", 0.0)
    if time.time() - ts > _RESP_CACHE_TTL:
        _RESP_CACHE.pop(key, None)
        return None
    return v.get("data")


def _resp_cache_set(key: str, data: Any):
    _RESP_CACHE[key] = {"_ts": time.time(), "data": data}


_SENT_CACHE: Dict[str, List[str]] = {}
_SENT_CACHE_MAX = 48


def _sha1(text: str) -> str:
    return hashlib.sha1((text or "").encode("utf-8", errors="ignore")).hexdigest()


def _sentences_cached(text: str) -> List[str]:
    key = _sha1(text)
    v = _SENT_CACHE.get(key)
    if v is not None:
        return v
    try:
        doc = build_doc(text)
        sents = getattr(doc, "sentences", None) or [s for s, _ in split_sentences_with_flags(text)]
    except Exception:
        sents = [s for s, _ in split_sentences_with_flags(text)]
    if len(_SENT_CACHE) >= _SENT_CACHE_MAX:
        _SENT_CACHE.pop(next(iter(_SENT_CACHE)), None)
    _SENT_CACHE[key] = sents
    return sents


def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16)


def _shift_placed_inplace(placed, roff: int, coff: int):
    for p in placed:
        p.row -= roff
        p.col -= coff
    return placed


_WORDS_SUFFIX_RE = re.compile(r"\(\s*\d+\s+words\s*\)\s*$", re.IGNORECASE)


def _phrase_to_joined(phrase: str) -> str:
    return re.sub(r"[^A-Za-z]", "", (phrase or "").upper())


def _word_count_phrase(phrase: str) -> int:
    return len(re.findall(r"[A-Za-z0-9]+", phrase or ""))


def _strip_words_suffix(clue: str) -> str:
    return _WORDS_SUFFIX_RE.sub("", (clue or "").strip()).strip()


def _append_word_count_if_needed(clue: str, placed_answer: str, phrase: str) -> str:
    clue = (clue or "").strip()
    if not clue:
        return clue

    phrase = (phrase or "").strip()
    if not phrase:
        return clue

    wc = _word_count_phrase(phrase)
    if wc <= 1:
        return clue

    if _phrase_to_joined(phrase) != (placed_answer or "").upper():
        return clue

    clue = _strip_words_suffix(clue)
    return f"{clue} ({wc} words)"


def _leaks_answer(clue: str, answer: str, phrase: str) -> bool:
    cl = (clue or "").lower()
    a = re.sub(r"[^a-z]", "", (answer or "").lower())
    cl_letters = re.sub(r"[^a-z]", "", cl)
    if a and a in cl_letters:
        return True
    toks = re.findall(r"[A-Za-z0-9]+", phrase or "")
    for t in toks:
        tt = t.lower()
        if len(tt) >= 4 and re.search(r"\b" + re.escape(tt) + r"\b", cl):
            return True
    return False


def _safe_last_resort_clue() -> str:
    return "Related concept from the material"


def _time_budget_seconds(used_target: int, text_len: int) -> float:
    if used_target <= 18:
        base = 0.9
    elif used_target <= 30:
        base = 1.4
    elif used_target <= 42:
        base = 1.9
    else:
        base = 2.6

    if text_len >= 22000:
        base = max(0.7, base - 0.25)
    return base


def force_generate_best_effort(text: str, target_n: int):
    text = (text or "").strip()
    requested = max(2, min(69, int(target_n)))

    if len(text) < 120:
        used_target = min(requested, 12)
    elif len(text) < 250:
        used_target = min(requested, 18)
    elif len(text) < 450:
        used_target = min(requested, 30)
    else:
        used_target = requested

    ranked, term_map = build_term_map_and_ranked_candidates(text, max(120, used_target * 6))
    if len(ranked) < 2:
        return None, None, {}, requested, used_target, 0, term_map, []

    sentences = _sentences_cached(text)

    if used_target <= 18:
        sizes = [15]
        tries_levels = [8, 14]
    elif used_target <= 30:
        sizes = [17]
        tries_levels = [10, 18]
    elif used_target <= 42:
        sizes = [19]
        tries_levels = [12, 22]
    elif used_target <= 55:
        sizes = [21, 23]
        tries_levels = [14, 24]
    else:
        sizes = [23, 25]
        tries_levels = [16, 26]

    base_seed = _seed_from_text_and_n(text, used_target)
    time_budget = _time_budget_seconds(used_target, len(text))
    t0 = time.perf_counter()

    best = None
    best_score = None

    pool_window = max(140, used_target * 8)
    pool = ranked[:pool_window]

    for size in sizes:
        rng = random.Random(base_seed ^ (size * 131))
        pool_shuf = pool[:]
        rng.shuffle(pool_shuf)

        pairs = [(a, "") for a in pool_shuf[:used_target]]

        for tries in tries_levels:
            if best is not None and (time.perf_counter() - t0) > time_budget:
                break

            grid, placed = generate_crossword(
                pairs,
                size=size,
                max_words=used_target,
                tries=tries,
                seed=base_seed ^ (tries * 911) ^ (size * 37),
            )
            if not placed:
                continue

            grid2, roff, coff = crop_grid_to_square(grid, pad=0)
            placed2 = _shift_placed_inplace(placed, roff, coff)

            if not is_single_component(grid2):
                continue

            inter = count_intersections(grid2)
            fill = filled_count(grid2)
            side = len(grid2)
            score = (len(placed2), inter, fill, -side)

            if best is None or score > best_score:
                best = (grid2, placed2)
                best_score = score

        if best is not None and (time.perf_counter() - t0) > time_budget:
            break

    if best is None:
        return None, None, {}, requested, used_target, 0, term_map, sentences

    grid_best, placed_best = best
    placed_answers = [p.answer for p in placed_best]

    clue_map = build_ai_clue_map(sentences, term_map, placed_answers)
    eligible_count = len(clue_map)

    return grid_best, placed_best, clue_map, requested, used_target, eligible_count, term_map, sentences


@app.get("/")
def root():
    return {"ok": True, "service": "CrosswordNotes API"}


@app.get("/health")
def health():
    return {"ok": True, **get_openai_status()}


@app.post("/generate")
def generate(inp: GenerateIn) -> Dict[str, Any]:
    text_raw = inp.text or ""
    if len(text_raw) > HARD_LIMIT:
        raise HTTPException(
            status_code=413,
            detail=f"Text too long (max {HARD_LIMIT} characters). Please paste a smaller section.",
        )

    ck = _resp_cache_key(text_raw, int(inp.n_terms))
    cached = _resp_cache_get(ck)
    if cached is not None:
        return cached

    grid, placed, clue_map, requested, used_target, eligible_count, term_map, _sentences = force_generate_best_effort(
        text_raw, inp.n_terms
    )

    if grid is None or placed is None or len(placed) == 0:
        resp = {
            "grid": [[None]],
            "nums": [[0]],
            "across": [],
            "down": [],
            "requested": int(requested),
            "placed_count": 0,
            "used_target": int(used_target),
            "eligible_count": int(eligible_count),
        }
        _resp_cache_set(ck, resp)
        return resp

    nums = compute_numbers(grid)
    mp = number_map(nums)

    across: List[List[Any]] = []
    down: List[List[Any]] = []

    for idx, p in enumerate(placed):
        num = mp.get((p.row, p.col), 0) or (900 + idx)

        entry = clue_map.get(p.answer) or {}
        clue = ""

        if isinstance(entry, dict):
            clue = (entry.get("clue") or "").strip()
        elif isinstance(entry, str):
            clue = entry.strip()

        phrase = (term_map.get(p.answer) or p.answer).strip()

        clue = _strip_words_suffix(clue)

        if not clue or _leaks_answer(clue, p.answer, phrase) or len(clue) < 18:
            clue = _safe_last_resort_clue()

        clue = _append_word_count_if_needed(clue, p.answer, phrase)

        if p.direction == "ACROSS":
            across.append([num, clue, p.answer])
        else:
            down.append([num, clue, p.answer])

    across.sort(key=lambda x: x[0])
    down.sort(key=lambda x: x[0])

    resp = {
        "grid": grid,
        "nums": nums,
        "across": across,
        "down": down,
        "requested": int(requested),
        "placed_count": len(placed),
        "used_target": int(used_target),
        "eligible_count": int(eligible_count),
    }
    _resp_cache_set(ck, resp)
    return resp

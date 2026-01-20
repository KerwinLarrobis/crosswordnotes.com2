from __future__ import annotations

import hashlib
import os
import random
import re
import time
from typing import Any, Dict

from fastapi import FastAPI
from pydantic import BaseModel

from src.ingest import build_doc, split_sentences_with_flags
from src.concepts import build_term_map_and_ranked_candidates
from src.crossword import generate_crossword
from src.numbering import compute_numbers, number_map
from src.generator import (
    crop_grid_to_square,
    is_single_component,
    count_intersections,
    filled_count,
)

from src.ai_clues import build_ai_clue_map


app = FastAPI()


# -----------------------------
# Simple in-memory response cache (per process)
# -----------------------------
_RESP_CACHE: Dict[str, Any] = {}
_RESP_CACHE_TTL = 300.0  # seconds


def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _resp_cache_key(text: str, n_terms: int) -> str:
    h = hashlib.sha1(f"{n_terms}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return h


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


def _text_hash(text: str) -> str:
    return hashlib.sha1((text or "").encode("utf-8", errors="ignore")).hexdigest()


_TEXT_CACHE: Dict[str, Any] = {}
_TEXT_CACHE_TTL = 600.0  # seconds


def _text_cache_get(th: str):
    v = _TEXT_CACHE.get(th)
    if not v:
        return None
    ts = v.get("_ts", 0.0)
    if time.time() - ts > _TEXT_CACHE_TTL:
        _TEXT_CACHE.pop(th, None)
        return None
    return v.get("data")


def _text_cache_set(th: str, data: Any):
    _TEXT_CACHE[th] = {"_ts": time.time(), "data": data}


def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16)


def _word_count_from_term(term: str) -> int:
    return max(1, len(re.findall(r"[A-Za-z]+", term or "")))


def _format_clue(clue: str, clue_type: str, term: str) -> str:
    clue = _normalize_ws(clue).strip()
    clue_type = (clue_type or "").strip().lower()

    wc = _word_count_from_term(term)
    extras = []
    if wc > 1:
        extras.append(f"{wc} words")
    if clue_type:
        extras.append(clue_type)

    if extras:
        return f"{clue} [{' · '.join(extras)}]"
    return clue


def _fallback_clue_from_term(term: str) -> str:
    # Only used if EVERYTHING fails; keep it short and non-generic.
    term = _normalize_ws(term)
    if not term:
        return "Key term from the passage"
    words = re.findall(r"[A-Za-z0-9]+", term.replace('"', ""))
    snippet = " ".join(words[:10]).strip()
    return f"Key term: {snippet}" if snippet else "Key term from the passage"


# -----------------------------
# Speed knobs (scaled for larger puzzles)
# -----------------------------
def _sizes_for_n(n: int):
    if n <= 18:
        return [15]
    if n <= 30:
        return [17]
    if n <= 42:
        return [19]
    if n <= 55:
        return [21, 23]
    # big requests
    return [23, 25]


def _tries_levels_for_n(n: int):
    # keep restarts modest (speed), but allow larger puzzles to find denser fits
    if n <= 18:
        return [8, 14]
    if n <= 30:
        return [10, 18]
    if n <= 42:
        return [12, 22]
    if n <= 55:
        return [14, 24]
    return [16, 26]


def _crossword_knobs(n: int):
    # tuned for speed while keeping dense grids
    if n <= 18:
        return dict(top_k_pick=7, anchor_sample=80, idx_sample=6)
    if n <= 30:
        return dict(top_k_pick=7, anchor_sample=85, idx_sample=6)
    if n <= 42:
        return dict(top_k_pick=8, anchor_sample=90, idx_sample=6)
    if n <= 55:
        return dict(top_k_pick=8, anchor_sample=95, idx_sample=6)
    return dict(top_k_pick=9, anchor_sample=110, idx_sample=6)


# -----------------------------
# Two-pass generation
# -----------------------------
def _shift_placed_inplace(placed, roff: int, coff: int):
    for p in placed:
        p.row -= roff
        p.col -= coff
    return placed


def force_generate_best_effort(text: str, target_n: int):
    text = (text or "").strip()
    requested = max(2, min(69, int(target_n)))

    # NO hard cap like 50 — only soft caps when text is too short.
    text_len = len(text)
    soft_cap = requested
    if text_len < 120:
        soft_cap = min(soft_cap, 12)
    elif text_len < 250:
        soft_cap = min(soft_cap, 18)
    elif text_len < 450:
        soft_cap = min(soft_cap, 30)

    capped_target = soft_cap

    # crossword time budget only (clues are separate)
    if capped_target <= 18:
        TIME_BUDGET = 0.95
    elif capped_target <= 30:
        TIME_BUDGET = 1.25
    elif capped_target <= 42:
        TIME_BUDGET = 1.65
    elif capped_target <= 55:
        TIME_BUDGET = 2.20
    else:
        TIME_BUDGET = 2.80

    t0 = time.perf_counter()

    th = _text_hash(text)
    cached = _text_cache_get(th)

    if cached is None:
        try:
            doc = build_doc(text)
            sentences = getattr(doc, "sentences", None) or [s for s, _ in split_sentences_with_flags(text)]
        except Exception:
            sentences = [s for s, _ in split_sentences_with_flags(text)]

        # Cache candidates at a bucket size so retries are fast
        bucket = 30 if capped_target <= 18 else 45 if capped_target <= 30 else 60 if capped_target <= 55 else 80
        ranked, term_map = build_term_map_and_ranked_candidates(text, bucket)

        cached = {
            "sentences": sentences,
            "ranked": ranked,
            "term_map": term_map,
            "bucket": bucket,
        }
        _text_cache_set(th, cached)

    sentences = cached["sentences"]
    ranked = cached["ranked"]
    term_map = cached["term_map"]

    if len(ranked) < 2:
        return None, None, {}, requested, capped_target, 0, term_map, sentences

    # Wider pool for big puzzles helps placement without much cost
    pool_window = max(140, capped_target * 8)
    pool = ranked[:pool_window]

    sizes = _sizes_for_n(capped_target)
    tries_levels = _tries_levels_for_n(capped_target)
    base_seed = _seed_from_text_and_n(text, capped_target)
    knobs = _crossword_knobs(capped_target)

    best = None
    best_score = None

    for size in sizes:
        rng = random.Random(base_seed ^ (size * 131))
        pool_shuf = pool[:]
        rng.shuffle(pool_shuf)

        pairs = [(a, "") for a in pool_shuf[:capped_target]]

        for tries in tries_levels:
            if time.perf_counter() - t0 > TIME_BUDGET and best is not None:
                break

            grid, placed = generate_crossword(
                pairs,
                size=size,
                max_words=capped_target,
                tries=tries,
                seed=base_seed ^ (tries * 911) ^ (size * 37),
                **knobs,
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
            # prioritize placing more answers, then intersections, then fill density
            score = (len(placed2), inter, fill, -side)

            if best is None or score > best_score:
                best = (grid2, placed2)
                best_score = score

        if time.perf_counter() - t0 > TIME_BUDGET and best is not None:
            break

    if best is None:
        return None, None, {}, requested, capped_target, 0, term_map, sentences

    grid_best, placed_best = best

    placed_answers = [p.answer for p in placed_best]

    # AI clues only for placed answers
    clue_map = build_ai_clue_map(sentences, term_map, placed_answers)

    eligible_count = len(clue_map)
    return grid_best, placed_best, clue_map, requested, capped_target, eligible_count, term_map, sentences


# -----------------------------
# API Models
# -----------------------------
class GenerateIn(BaseModel):
    text: str
    n_terms: int


# -----------------------------
# Routes
# -----------------------------
@app.get("/health")
def health():
    key_set = bool((os.getenv("OPENAI_API_KEY") or "").strip())
    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    return {"ok": True, "openai_key_set": key_set, "openai_model": model}


@app.post("/generate")
def generate(inp: GenerateIn) -> Dict[str, Any]:
    ck = _resp_cache_key(inp.text or "", int(inp.n_terms))
    cached = _resp_cache_get(ck)
    if cached is not None:
        return cached

    grid, placed, clue_map, requested, used_target, eligible_count, term_map, sentences = force_generate_best_effort(
        inp.text, inp.n_terms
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

    across = []
    down = []

    # IMPORTANT: guarantee clue for every placed answer
    for idx, p in enumerate(placed):
        num = mp.get((p.row, p.col), 0) or (900 + idx)

        entry = clue_map.get(p.answer)
        clue = ""
        ctype = ""

        if isinstance(entry, dict):
            clue = entry.get("clue", "") or ""
            ctype = entry.get("type", "") or ""
        elif isinstance(entry, str):
            clue = entry

        if not clue:
            term = (term_map.get(p.answer) or p.answer).strip()
            clue = _fallback_clue_from_term(term)
            ctype = "descriptive"

        term = (term_map.get(p.answer) or p.answer).strip()
        clue_out = _format_clue(clue, ctype, term)

        if p.direction == "ACROSS":
            across.append([num, clue_out, p.answer])
        else:
            down.append([num, clue_out, p.answer])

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

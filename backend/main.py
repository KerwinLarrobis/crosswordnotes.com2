from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Any, Dict, List, Tuple
import re
import random
import hashlib
import time
import os
from collections import OrderedDict

from src.ingest import build_doc
from src.concepts import extract_concepts
from src.crossword import generate_crossword
from src.numbering import compute_numbers, number_map

from src.ai_clues import build_ai_clue_map


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class GenerateIn(BaseModel):
    text: str
    n_terms: int


# -----------------------------
# Response cache (instant repeats)
# -----------------------------
_RESP_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_RESP_CACHE_MAX = 300

def _resp_cache_key(text: str, n_terms: int) -> str:
    return hashlib.sha1(f"{n_terms}:{text}".encode("utf-8", errors="ignore")).hexdigest()

def _resp_cache_get(k: str):
    v = _RESP_CACHE.get(k)
    if v is None:
        return None
    _RESP_CACHE.move_to_end(k)
    return v

def _resp_cache_set(k: str, v: Dict[str, Any]):
    _RESP_CACHE[k] = v
    _RESP_CACHE.move_to_end(k)
    while len(_RESP_CACHE) > _RESP_CACHE_MAX:
        _RESP_CACHE.popitem(last=False)


# -----------------------------
# Text-level caches (big speed win on retries)
# -----------------------------
_TEXT_CACHE_MAX = 80
_TEXT_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()

def _text_hash(text: str) -> str:
    return hashlib.sha1((text or "").encode("utf-8", errors="ignore")).hexdigest()

def _text_cache_get(h: str):
    v = _TEXT_CACHE.get(h)
    if v is None:
        return None
    _TEXT_CACHE.move_to_end(h)
    return v

def _text_cache_set(h: str, v: Dict[str, Any]):
    _TEXT_CACHE[h] = v
    _TEXT_CACHE.move_to_end(h)
    while len(_TEXT_CACHE) > _TEXT_CACHE_MAX:
        _TEXT_CACHE.popitem(last=False)


# -----------------------------
# Extraction helpers
# -----------------------------
STOPWORDS = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","i","you","he","she","they","we","me","my","your","our",
    "but","not","do","does","did","so","if","then","than","from","into","out","up","down","over",
    "will","would","can","could","should","may","might","must","just","like","same","also","very",
    "what","when","where","why","how","who","whom","which","their","them","his","her","its"
}
STOP_TOKENS = {w.upper() for w in STOPWORDS}

BANNED_GENERIC = {
    "SKILL","LEVEL","USE","BACK","READ","TOPIC","MEMORY","LOGIC","SQUARE","MOMENT","WELCOME",
    "FIGHT","TRAIN","WATCH","SAVE","BUY","RETURN","EXAMPLE","SOLUTION","STRATEGY","OBSERVATION",
    "QUESTION","ANSWER","CLICK","RUN","PRESS","WASD","KEY","KEYS","SCREEN","FLOOR","IMAGINE",
    "BODY","OBJECT","OBJECTS","THING","THINGS","PEOPLE","TIME","YEAR","YEARS","BILLIONS"
}

BANNED_INCIDENTAL = {
    "FACE","GROUND","GLOVE","BOXER","BOTTLE","WATER","GIFT","BOAT","BALL",
    "LEFT","RIGHT","DOWN","UP","MODE","MOTION","TUG","WAR"
}

MIN_LEN = 3
MAX_LEN = 15

def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def split_sentences_with_flags(text: str) -> List[Tuple[str, bool]]:
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    out: List[Tuple[str, bool]] = []
    for p in parts:
        s = p.strip()
        if len(s) < 8:
            continue
        is_q = bool(re.match(r"^\s*(question|q)\s*[:\-]", s, re.IGNORECASE)) or ("?" in s)
        out.append((s, is_q))
    return out

def clean_token(tok: str) -> str:
    return re.sub(r"[^A-Za-z]", "", tok or "").upper()

def looks_like_formula_line(s: str) -> bool:
    return bool(re.search(r"=|∑|sigma|newtons|kg|m/s", s, re.IGNORECASE))

def extract_header_phrases(text: str) -> List[str]:
    lines = [ln.strip() for ln in (text or "").splitlines()]
    out: List[str] = []
    for ln in lines:
        if len(ln) < 6:
            continue
        if ":" in ln and len(ln) <= 120:
            out.append(ln)
        if re.search(r"\".+?\"", ln) and len(ln) <= 180:
            out.append(ln)
    return out

def join_multiword_if_proper(orig_tokens: List[str]) -> str:
    if len(orig_tokens) < 2:
        return ""
    if not all(len(t) >= 2 and t[0].isupper() and t[1:].islower() for t in orig_tokens[:3]):
        return ""
    joined = "".join(clean_token(t) for t in orig_tokens[:3])
    if MIN_LEN <= len(joined) <= MAX_LEN and joined.isalpha():
        return joined
    return ""

def _answer_quality_ok(ans: str) -> bool:
    if not ans or not ans.isalpha():
        return False
    L = len(ans)
    if L < MIN_LEN or L > MAX_LEN:
        return False
    if ans in BANNED_GENERIC or ans in BANNED_INCIDENTAL:
        return False
    # avoid garbage like AAAAA or very low variety
    uniq = len(set(ans))
    if L >= 8 and uniq <= 3:
        return False
    if L >= 10 and uniq <= 4:
        return False
    return True

def pick_grid_answer_from_phrase(phrase: str) -> str:
    if not phrase:
        return ""
    orig = re.findall(r"[A-Za-z]+", phrase)
    if not orig:
        return ""

    joined = join_multiword_if_proper(orig)
    if joined and _answer_quality_ok(joined):
        return joined

    toks = [clean_token(t) for t in orig]
    toks = [t for t in toks if t and t not in STOP_TOKENS]
    toks = [t for t in toks if t not in BANNED_GENERIC and t not in BANNED_INCIDENTAL]
    if not toks:
        return ""

    def score(w: str):
        L = len(w)
        size_bonus = 3 if 5 <= L <= 10 else 2 if 3 <= L <= 12 else 0
        penalty = 1 if w in {"SAME", "EQUAL", "NET"} else 0
        variety = len(set(w))
        return (size_bonus, variety, L, -penalty)

    seen = set()
    pool = []
    for w in toks:
        if w not in seen:
            seen.add(w)
            pool.append(w)

    pool.sort(key=score, reverse=True)
    ans = pool[0]
    return ans if _answer_quality_ok(ans) else ""

def build_term_map_and_ranked_candidates(text: str, target_n: int) -> Tuple[List[str], Dict[str, str]]:
    text = text or ""
    sent_flags = split_sentences_with_flags(text)

    freq_nonq: Dict[str, int] = {}
    freq_q: Dict[str, int] = {}

    for s, is_q in sent_flags:
        if re.match(r"^\s*(question|q)\s*[:\-]", s, re.IGNORECASE):
            continue

        words = re.findall(r"[A-Za-z]{3,15}", s)
        for w in words:
            u = clean_token(w)
            if not u or u in STOP_TOKENS:
                continue
            if u in BANNED_GENERIC or u in BANNED_INCIDENTAL:
                continue
            if is_q:
                freq_q[u] = freq_q.get(u, 0) + 1
            else:
                freq_nonq[u] = freq_nonq.get(u, 0) + 1

    headers = extract_header_phrases(text)

    try:
        # MUCH cheaper than before (concepts.py is cached + lighter)
        raw = extract_concepts(text, top_k=max(160, target_n * 10))
    except Exception:
        raw = []

    cand_score: Dict[str, float] = {}
    term_map: Dict[str, str] = {}

    def add_candidate(ans: str, phrase: str, base: float):
        if not _answer_quality_ok(ans):
            return

        nonq = freq_nonq.get(ans, 0)
        q = freq_q.get(ans, 0)

        # must appear at least once outside questions
        if nonq <= 0:
            return

        score = base
        score += nonq * 2.2
        score += (nonq + q) * 0.4
        score -= q * 0.9

        p = phrase or ""
        if re.search(r"\b(is|means|defined|called|property of)\b", p, re.IGNORECASE):
            score += 1.7
        if ":" in p and len(p) <= 120:
            score += 1.2
        if re.search(r"\".+?\"", p):
            score += 0.8
        if looks_like_formula_line(p):
            score += 1.0

        if 5 <= len(ans) <= 10:
            score += 0.6

        prev = cand_score.get(ans)
        if prev is None or score > prev:
            cand_score[ans] = score
            term_map[ans] = phrase

    for h in headers:
        parts = [p.strip() for p in h.split(":") if p.strip()]
        for part in parts:
            ans = pick_grid_answer_from_phrase(part)
            if ans:
                add_candidate(ans, h, base=6.0)

    for c in raw:
        phrase = str(getattr(c, "term", "")).strip()
        if not phrase:
            continue
        ans = pick_grid_answer_from_phrase(phrase)
        if ans:
            add_candidate(ans, phrase, base=3.0)

    for w, _ct in sorted(freq_nonq.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)[:900]:
        add_candidate(w, w, base=1.2)

    ranked = sorted(cand_score.keys(), key=lambda a: cand_score[a], reverse=True)
    return ranked, term_map


# -----------------------------
# Grid scoring / cleanup
# -----------------------------
def is_filled(grid, r, c):
    return 0 <= r < len(grid) and 0 <= c < len(grid[0]) and grid[r][c] is not None

def filled_count(grid):
    return sum(1 for r in range(len(grid)) for c in range(len(grid[0])) if grid[r][c] is not None)

def is_single_component(grid):
    R, C = len(grid), len(grid[0])
    start = None
    for r in range(R):
        for c in range(C):
            if grid[r][c] is not None:
                start = (r, c)
                break
        if start:
            break
    if not start:
        return True

    seen = {start}
    stack = [start]
    while stack:
        r, c = stack.pop()
        for dr, dc in [(1,0), (-1,0), (0,1), (0,-1)]:
            rr, cc = r + dr, c + dc
            if 0 <= rr < R and 0 <= cc < C and grid[rr][cc] is not None and (rr, cc) not in seen:
                seen.add((rr, cc))
                stack.append((rr, cc))
    return len(seen) == filled_count(grid)

def count_intersections(grid):
    R, C = len(grid), len(grid[0])
    inter = 0
    for r in range(R):
        for c in range(C):
            if grid[r][c] is None:
                continue
            horiz = (is_filled(grid, r, c-1) or is_filled(grid, r, c+1))
            vert = (is_filled(grid, r-1, c) or is_filled(grid, r+1, c))
            if horiz and vert:
                inter += 1
    return inter

def crop_grid_to_square(grid, pad: int = 0):
    R, C = len(grid), len(grid[0])
    filled = [(r, c) for r in range(R) for c in range(C) if grid[r][c] is not None]
    if not filled:
        return grid, 0, 0

    min_r = max(0, min(r for r, _ in filled) - pad)
    max_r = min(R - 1, max(r for r, _ in filled) + pad)
    min_c = max(0, min(c for _, c in filled) - pad)
    max_c = min(C - 1, max(c for _, c in filled) + pad)

    cropped = [row[min_c:max_c + 1] for row in grid[min_r:max_r + 1]]
    h, w = len(cropped), len(cropped[0])
    n = max(h, w)

    top = (n - h) // 2
    left = (n - w) // 2

    empty_row = [None] * w
    cropped = ([empty_row[:] for _ in range(top)] + cropped + [empty_row[:] for _ in range(n - h - top)])
    cropped = [[None] * left + row + [None] * (n - w - left) for row in cropped]

    row_offset = min_r - top
    col_offset = min_c - left
    return cropped, row_offset, col_offset

def _shift_placed_inplace(placed, roff: int, coff: int):
    for p in placed:
        p.row -= roff
        p.col -= coff
    return placed


# -----------------------------
# Speed knobs
# -----------------------------
def _sizes_for_n(n: int):
    if n <= 18:
        return [15]
    if n <= 30:
        return [17]
    if n <= 42:
        return [19]
    return [21]

def _tries_levels_for_n(n: int):
    # fewer restarts than before (speed), but still good quality
    if n <= 18:
        return [8, 14]
    if n <= 30:
        return [10, 18]
    if n <= 42:
        return [12, 22]
    return [14, 24]

def _crossword_knobs(n: int):
    # tuned for speed while keeping dense grids
    if n <= 18:
        return dict(top_k_pick=7, anchor_sample=80, idx_sample=6)
    if n <= 30:
        return dict(top_k_pick=7, anchor_sample=85, idx_sample=6)
    if n <= 42:
        return dict(top_k_pick=8, anchor_sample=90, idx_sample=6)
    return dict(top_k_pick=8, anchor_sample=95, idx_sample=6)

def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16)

def _fallback_clue_from_term(term: str) -> str:
    term = _normalize_ws(term)
    words = re.findall(r"[A-Za-z0-9]+", term.replace('"', ""))
    snippet = " ".join(words[:10]).strip()
    return f"Text mentions: {snippet}" if snippet else "Context clue from the text"


# -----------------------------
# Generation pipeline
# -----------------------------
def force_generate_best_effort(text: str, target_n: int):
    text = (text or "").strip()
    requested = max(2, min(69, int(target_n)))

    capped_target = min(requested, 50)

    # total time budget (crossword only). Clues are separate.
    TIME_BUDGET = 0.85 if capped_target <= 18 else 1.15 if capped_target <= 30 else 1.45 if capped_target <= 42 else 1.75
    t0 = time.perf_counter()

    th = _text_hash(text)
    cached = _text_cache_get(th)

    if cached is None:
        try:
            doc = build_doc(text)
            sentences = getattr(doc, "sentences", None) or [s for s, _ in split_sentences_with_flags(text)]
        except Exception:
            sentences = [s for s, _ in split_sentences_with_flags(text)]

        # cache candidates at a bucket size so retries are fast
        bucket = 30 if capped_target <= 18 else 40 if capped_target <= 30 else 50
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

    pool_window = max(110, capped_target * 6)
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
                seed=base_seed ^ (tries * 911),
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
    clue_map = build_ai_clue_map(sentences, term_map, placed_answers)

    eligible_count = len(clue_map)
    return grid_best, placed_best, clue_map, requested, capped_target, eligible_count, term_map, sentences


# -----------------------------
# Routes
# -----------------------------
@app.get("/health")
def health():
    key_set = bool((os.getenv("OPENAI_API_KEY") or "").strip())
    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    return {"ok": "true", "openai_key_set": key_set, "openai_model": model}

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

        clue = clue_map.get(p.answer, "")
        if not clue:
            term = (term_map.get(p.answer) or p.answer).strip()
            clue = _fallback_clue_from_term(term)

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

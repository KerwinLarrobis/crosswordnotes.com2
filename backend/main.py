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

# your existing modules (keep these paths)
from src.ingest import build_doc
from src.concepts import extract_concepts
from src.crossword import generate_crossword
from src.numbering import compute_numbers, number_map

# AI clue generator (lives next to this file)
from ai_clues import build_ai_clue_map

app = FastAPI()

origins = [
    "http://localhost:3000",
    "https://crosswordnotes-com2.vercel.app",
    "https://crosswordnotes.com",
    "https://www.crosswordnotes.com",
]

# permissive CORS (keep if you want)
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
# FAST CACHE (huge speed win)
# -----------------------------
_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_CACHE_MAX = 250  # keep last N responses

def _cache_get(key: str):
    v = _CACHE.get(key)
    if v is None:
        return None
    _CACHE.move_to_end(key)
    return v

def _cache_set(key: str, value: Dict[str, Any]):
    _CACHE[key] = value
    _CACHE.move_to_end(key)
    while len(_CACHE) > _CACHE_MAX:
        _CACHE.popitem(last=False)

def _cache_key(text: str, n_terms: int) -> str:
    return hashlib.sha1(f"{n_terms}:{text}".encode("utf-8", errors="ignore")).hexdigest()

# -----------------------------
# Extraction helpers (clean answers)
# -----------------------------
STOPWORDS = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","i","you","he","she","they","we","me","my","your","our",
    "but","not","do","does","did","so","if","then","than","from","into","out","up","down","over",
    "will","would","can","could","should","may","might","must","just","like","same","also","very",
    "what","when","where","why","how","who","whom","which","their","them","his","her","its"
}

STOP_TOKENS = {w.upper() for w in STOPWORDS} | {
    "THE","AND","OR","TO","OF","IN","A","AN","IS","IT","THAT","THIS","WITH","FOR","ON","AS","AT",
    "BE","ARE","WAS","WERE","WILL","WOULD","CAN","COULD","SHOULD","MAY","MIGHT","MUST",
    "YOU","YOUR","WE","OUR","THEY","THEIR","HIM","HER","HIS","ITS",
    "THEN","FROM","INTO","OUT","UP","DOWN","OVER",
}

BANNED_GENERIC = {
    "SKILL","LEVEL","USE","BACK","READ","TOPIC","MEMORY","LOGIC","SQUARE","MOMENT","WELCOME",
    "FIGHT","TRAIN","WATCH","SAVE","BUY","RETURN"
}

def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def split_sentences(text: str) -> List[str]:
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    return [p.strip() for p in parts if len(p.strip()) >= 10]

def clean_token(tok: str) -> str:
    t = re.sub(r"[^A-Za-z]", "", tok or "").upper()
    return t

def pick_grid_answer_from_term(term: str) -> str:
    """
    Turn a phrase into ONE clean crossword answer token.
    Example: "dagger skill to level 20" -> "DAGGER"
    """
    if not term:
        return ""

    orig_tokens = re.findall(r"[A-Za-z]+", term)
    if not orig_tokens:
        return ""

    cleaned = [clean_token(t) for t in orig_tokens]
    cleaned = [t for t in cleaned if t and t not in STOP_TOKENS and t not in BANNED_GENERIC]

    # prefer proper nouns (capitalized tokens in original phrase)
    proper = []
    for o in orig_tokens:
        if len(o) >= 3 and o[0].isupper():
            ct = clean_token(o)
            if ct and ct not in STOP_TOKENS and ct not in BANNED_GENERIC:
                proper.append(ct)

    pool = proper + cleaned
    if not pool:
        return ""

    # de-dupe preserve order
    seen = set()
    pool2 = []
    for w in pool:
        if w not in seen:
            seen.add(w)
            pool2.append(w)
    pool = pool2

    # prefer 4–10 letters, then longer specificity
    def score(w: str):
        L = len(w)
        size_bonus = 2 if 4 <= L <= 9 else 1 if 3 <= L <= 12 else 0
        return (size_bonus, L)

    pool.sort(key=score, reverse=True)
    ans = pool[0]

    if not ans.isalpha():
        return ""
    if len(ans) < 3 or len(ans) > 12:
        return ""
    return ans

def extract_proper_nouns_from_text(text: str) -> List[str]:
    """
    Pull capitalized tokens that often represent important names (Ourik, Skalador, Lich, Forstyll, Aberoth).
    """
    toks = re.findall(r"\b[A-Z][a-z]{2,12}\b", text or "")
    out = []
    seen = set()
    for t in toks:
        u = clean_token(t)
        if u and u not in STOP_TOKENS and u not in BANNED_GENERIC and 3 <= len(u) <= 12:
            if u not in seen:
                seen.add(u)
                out.append(u)
    return out

def extract_fallback_words(text: str, limit: int = 1500) -> List[str]:
    """
    If YAKE misses something, fall back to frequent words in the text.
    """
    words = re.findall(r"[A-Za-z]{3,12}", (text or "").lower())
    freq: Dict[str, int] = {}
    for w in words:
        if w in STOPWORDS:
            continue
        u = w.upper()
        if u in STOP_TOKENS or u in BANNED_GENERIC:
            continue
        freq[u] = freq.get(u, 0) + 1
    ranked = sorted(freq.keys(), key=lambda w: (freq[w], len(w)), reverse=True)
    return ranked[:limit]

# -----------------------------
# Crossword scoring helpers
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

    min_r = min(r for r, _ in filled)
    max_r = max(r for r, _ in filled)
    min_c = min(c for _, c in filled)
    max_c = max(c for _, c in filled)

    min_r = max(0, min_r - pad)
    min_c = max(0, min_c - pad)
    max_r = min(R - 1, max_r + pad)
    max_c = min(C - 1, max_c + pad)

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
# Speed-tuned search parameters
# -----------------------------
def _sizes_for_n(n: int):
    # single size each -> much faster
    if n <= 18:
        return [15]
    if n <= 30:
        return [17]
    return [19]

def _tries_levels_for_n(n: int):
    # reduced -> much faster
    if n <= 18:
        return [20, 35]
    if n <= 30:
        return [25, 45]
    return [30, 55]

def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16)

# -----------------------------
# Core generation
# -----------------------------
def force_generate_best_effort(text: str, target_n: int):
    text = (text or "").strip()
    if not text:
        text = "Crossword puzzle generated from notes."

    requested = max(2, min(69, int(target_n)))

    # cap target by text length (keeps quality and speed sane)
    text_len = len(text)
    capped_target = requested
    if text_len < 250 and capped_target > 18:
        capped_target = 18
    if text_len < 120 and capped_target > 12:
        capped_target = 12

    # time budget
    TIME_BUDGET = 0.60 if capped_target <= 18 else 0.95 if capped_target <= 30 else 1.25
    t0 = time.perf_counter()

    # sentences
    try:
        doc = build_doc(text)
        sentences = getattr(doc, "sentences", None) or split_sentences(text)
    except Exception:
        sentences = split_sentences(text)

    # Extract YAKE concepts
    try:
        raw = extract_concepts(text, top_k=max(200, capped_target * 18))
    except Exception:
        raw = []

    # Candidate building:
    # - prioritize proper nouns from text (names/bosses/NPCs)
    # - then YAKE concepts (mapped to clean single-token answers)
    # - then fallback frequent words
    candidates: List[str] = []
    term_map: Dict[str, str] = {}
    seen = set()

    # 1) proper nouns first
    for pn in extract_proper_nouns_from_text(text):
        if pn not in seen:
            seen.add(pn)
            candidates.append(pn)
            term_map[pn] = pn

    # 2) YAKE concepts
    best_term_for: Dict[str, Tuple[float, str]] = {}
    ordered: List[str] = []
    seen_order = set()

    for concept in raw:
        term = str(getattr(concept, "term", "")).strip()
        if not term:
            continue

        ans = pick_grid_answer_from_term(term)
        if not ans:
            continue

        score = float(getattr(concept, "score", 0.0))
        prev = best_term_for.get(ans)
        if prev is None or score > prev[0]:
            best_term_for[ans] = (score, term)

        if ans not in seen_order:
            ordered.append(ans)
            seen_order.add(ans)

    for ans in ordered:
        _sc, term = best_term_for[ans]
        if ans not in seen:
            seen.add(ans)
            candidates.append(ans)
            term_map[ans] = term

    # 3) fallback words
    for w in extract_fallback_words(text, limit=1200):
        if w in seen:
            continue
        if len(w) < 3 or len(w) > 12:
            continue
        if w in BANNED_GENERIC:
            continue
        seen.add(w)
        candidates.append(w)
        term_map[w] = w

    # BIG speed win: only send ~6x target to AI, not hundreds
    window = max(45, capped_target * 6)
    candidates_window = candidates[:window]

    # AI clue map (ONE call)
    clue_map_all = build_ai_clue_map(sentences, term_map, candidates_window)

    eligible = [a for a in candidates_window if a in clue_map_all]
    eligible_count = len(eligible)

    if eligible_count < 2:
        return None, None, clue_map_all, requested, capped_target, eligible_count

    # don't demand more than we can clue
    capped_target = min(capped_target, eligible_count)

    sizes = _sizes_for_n(capped_target)
    tries_levels = _tries_levels_for_n(capped_target)
    base_seed = _seed_from_text_and_n(text, capped_target)

    best = None
    best_score = None

    for size in sizes:
        rng = random.Random(base_seed ^ (size * 131))
        pool = eligible[:]
        rng.shuffle(pool)

        pairs = [(a, "") for a in pool[:capped_target]]
        if len(pairs) < 2:
            continue

        for tries in tries_levels:
            if time.perf_counter() - t0 > TIME_BUDGET and best is not None:
                return (*best, requested, capped_target, eligible_count)

            grid, placed = generate_crossword(pairs, size=size, max_words=capped_target, tries=tries)
            if not placed:
                continue

            grid2, roff, coff = crop_grid_to_square(grid, pad=0)
            placed2 = _shift_placed_inplace(placed, roff, coff)

            if not is_single_component(grid2):
                continue

            inter = count_intersections(grid2)
            fill = filled_count(grid2)
            side = len(grid2)
            score = (inter, len(placed2), fill, -side)

            if best is None or score > best_score:
                best = (grid2, placed2, clue_map_all)
                best_score = score

    if best is None:
        return None, None, clue_map_all, requested, capped_target, eligible_count

    return (*best, requested, capped_target, eligible_count)

# -----------------------------
# Routes
# -----------------------------
@app.get("/health")
def health():
    key_set = bool((os.getenv("OPENAI_API_KEY") or "").strip())
    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    return {"ok": "true", "openai_key_set": key_set, "openai_model": model}

@app.get("/")
def root():
    return {"message": "Backend is running. Go to /docs or POST /generate."}

@app.post("/generate")
def generate(inp: GenerateIn) -> Dict[str, Any]:
    # cache first (huge speed win)
    ck = _cache_key(inp.text or "", int(inp.n_terms))
    cached = _cache_get(ck)
    if cached is not None:
        return cached

    grid, placed, clue_map_all, requested, used_target, eligible_count = force_generate_best_effort(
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
        _cache_set(ck, resp)
        return resp

    nums = compute_numbers(grid)
    mp = number_map(nums)

    across = []
    down = []
    for idx, p in enumerate(placed):
        num = mp.get((p.row, p.col), 0) or (900 + idx)
        clue = clue_map_all.get(p.answer, "")
        if not clue:
            continue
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
    _cache_set(ck, resp)
    return resp

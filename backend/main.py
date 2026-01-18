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

from ai_clues import build_ai_clue_map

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
# Cache (instant repeats)
# -----------------------------
_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_CACHE_MAX = 300

def _cache_key(text: str, n_terms: int) -> str:
    return hashlib.sha1(f"{n_terms}:{text}".encode("utf-8", errors="ignore")).hexdigest()

def _cache_get(k: str):
    v = _CACHE.get(k)
    if v is None:
        return None
    _CACHE.move_to_end(k)
    return v

def _cache_set(k: str, v: Dict[str, Any]):
    _CACHE[k] = v
    _CACHE.move_to_end(k)
    while len(_CACHE) > _CACHE_MAX:
        _CACHE.popitem(last=False)


# -----------------------------
# Extraction helpers (better answers)
# -----------------------------
STOPWORDS = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","i","you","he","she","they","we","me","my","your","our",
    "but","not","do","does","did","so","if","then","than","from","into","out","up","down","over",
    "will","would","can","could","should","may","might","must","just","like","same","also","very",
    "what","when","where","why","how","who","whom","which","their","them","his","her","its"
}
STOP_TOKENS = {w.upper() for w in STOPWORDS}

# Words that frequently show up but make bad crossword answers
BANNED_GENERIC = {
    "SKILL","LEVEL","USE","BACK","READ","TOPIC","MEMORY","LOGIC","SQUARE","MOMENT","WELCOME",
    "FIGHT","TRAIN","WATCH","SAVE","BUY","RETURN","EXAMPLE","SOLUTION","STRATEGY","OBSERVATION",
    "QUESTION","ANSWER","CLICK","RUN","PRESS","WASD","KEY","KEYS","SCREEN","FLOOR","IMAGINE",
    "BODY","OBJECT","OBJECTS","THING","THINGS","PEOPLE","TIME","YEAR","YEARS","BILLIONS"
}

# Prevent “FACE”-style incidental nouns
BANNED_INCIDENTAL = {
    "FACE","GROUND","GLOVE","BOXER","BOTTLE","WATER","GIFT","BOAT","BALL","MASSIVE",
    "LEFT","RIGHT","DOWN","UP","MODE","MOTION","TUG","WAR"
}

# We allow multiword proper nouns, but keep grid-friendly constraints
MIN_LEN = 3
MAX_LEN = 15  # allow ISAACNEWTON (11), frictionless (12), etc.

def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def split_sentences_with_flags(text: str) -> List[Tuple[str, bool]]:
    """
    Returns list of (sentence, is_question_like).
    We downweight question sentences for answer extraction to avoid incidental nouns.
    """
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
    # detects lines with equals or sigma-like usage
    return bool(re.search(r"=|∑|sigma|newtons|kg|m/s", s, re.IGNORECASE))

def extract_header_phrases(text: str) -> List[str]:
    """
    Pull header-ish phrases like:
      Newton's First Law: Inertia
      Newton's Second Law: Force
      Newton's Third Law: Equal and Opposite Force Pairs
    and also lines with colon that look like term definitions.
    """
    lines = [ln.strip() for ln in (text or "").splitlines()]
    out: List[str] = []
    for ln in lines:
        if len(ln) < 6:
            continue
        # header pattern
        if ":" in ln and len(ln) <= 120:
            out.append(ln)
        # quoted definition lines can carry terms nearby
        if re.search(r"\".+?\"", ln) and len(ln) <= 180:
            out.append(ln)
    return out

def join_multiword_if_proper(orig_tokens: List[str]) -> str:
    """
    If tokens are Proper-Noun-like (capitalized), join them into a grid token:
      Isaac Newton -> ISAACNEWTON
    """
    if len(orig_tokens) < 2:
        return ""
    # require each token starts uppercase and is alpha-ish
    if not all(len(t) >= 2 and t[0].isupper() and t[1:].islower() for t in orig_tokens[:3]):
        return ""
    joined = "".join(clean_token(t) for t in orig_tokens[:3])
    if MIN_LEN <= len(joined) <= MAX_LEN and joined.isalpha():
        return joined
    return ""

def pick_grid_answer_from_phrase(phrase: str) -> str:
    """
    Choose the best grid token from a phrase.
    We prefer:
      - multiword proper noun join (ISAACNEWTON)
      - key concept word (INERTIA, FORCE, ACCELERATION, SIGMA, FRICTION)
      - avoid incidental nouns (FACE, GLOVE, etc.)
    """
    if not phrase:
        return ""

    orig = re.findall(r"[A-Za-z]+", phrase)
    if not orig:
        return ""

    # Multiword proper noun (Isaac Newton)
    joined = join_multiword_if_proper(orig)
    if joined and joined not in BANNED_GENERIC and joined not in BANNED_INCIDENTAL:
        return joined

    toks = [clean_token(t) for t in orig]
    toks = [t for t in toks if t and t not in STOP_TOKENS]
    toks = [t for t in toks if t not in BANNED_GENERIC and t not in BANNED_INCIDENTAL]

    if not toks:
        return ""

    # prefer "concept-like" tokens: longer, not too long
    def score(w: str):
        L = len(w)
        size_bonus = 3 if 5 <= L <= 10 else 2 if 3 <= L <= 12 else 0
        # penalty for overly generic short words that survive
        penalty = 1 if w in {"SAME", "EQUAL", "NET"} else 0
        return (size_bonus, L, -penalty)

    # de-dupe preserve order
    seen = set()
    pool = []
    for w in toks:
        if w not in seen:
            seen.add(w)
            pool.append(w)

    pool.sort(key=score, reverse=True)
    ans = pool[0]
    if not ans.isalpha():
        return ""
    if len(ans) < MIN_LEN or len(ans) > MAX_LEN:
        return ""
    return ans

def build_term_map_and_ranked_candidates(text: str, target_n: int) -> Tuple[List[str], Dict[str, str]]:
    """
    Build candidates with scoring that favors:
      - headers (Newton's First Law: Inertia)
      - definition language ("X is...", "defined as", quotes)
      - repeated terms
      - non-question sentences
    and penalizes incidental question nouns.
    """
    text = text or ""
    sent_flags = split_sentences_with_flags(text)

    # sentence-level token frequencies split by question vs non-question
    freq_nonq: Dict[str, int] = {}
    freq_q: Dict[str, int] = {}
    for s, is_q in sent_flags:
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

    # header phrases
    headers = extract_header_phrases(text)

    # YAKE concepts (phrases)
    try:
        raw = extract_concepts(text, top_k=max(260, target_n * 20))
    except Exception:
        raw = []

    # candidates scored
    cand_score: Dict[str, float] = {}
    term_map: Dict[str, str] = {}

    def add_candidate(ans: str, phrase: str, base: float):
        if not ans:
            return
        if ans in BANNED_GENERIC or ans in BANNED_INCIDENTAL:
            return
        if len(ans) < MIN_LEN or len(ans) > MAX_LEN:
            return

        # core scoring signals
        nonq = freq_nonq.get(ans, 0)
        q = freq_q.get(ans, 0)

        score = base
        score += nonq * 2.2
        score += (nonq + q) * 0.4
        score -= q * 0.9  # penalize question-only words

        # boost definition-y phrases
        p = phrase or ""
        if re.search(r"\b(is|means|defined|called|property of)\b", p, re.IGNORECASE):
            score += 1.7
        if ":" in p and len(p) <= 120:
            score += 1.2
        if re.search(r"\".+?\"", p):
            score += 0.8
        if looks_like_formula_line(p):
            score += 1.0

        # small boosts
        if 5 <= len(ans) <= 10:
            score += 0.6

        # store best phrase for evidence (used by AI clue picker)
        prev = cand_score.get(ans)
        if prev is None or score > prev:
            cand_score[ans] = score
            term_map[ans] = phrase

    # 1) headers are the strongest signal for “real terms”
    for h in headers:
        # try extracting both sides of colon
        parts = [p.strip() for p in h.split(":") if p.strip()]
        for part in parts:
            ans = pick_grid_answer_from_phrase(part)
            if ans:
                add_candidate(ans, h, base=6.0)

    # 2) YAKE terms
    for c in raw:
        phrase = str(getattr(c, "term", "")).strip()
        if not phrase:
            continue
        ans = pick_grid_answer_from_phrase(phrase)
        if ans:
            # YAKE score direction varies; just use modest base
            add_candidate(ans, phrase, base=3.0)

    # 3) frequency fallback from non-question sentences
    for w, ct in sorted(freq_nonq.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)[:1200]:
        add_candidate(w, w, base=1.2)

    # finalize ranked list
    ranked = sorted(cand_score.keys(), key=lambda a: cand_score[a], reverse=True)

    # hard de-dupe of very similar tokens (optional simple)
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
# FAST settings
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
    # hard-bounded, prevents "forever"
    if n <= 18:
        return [10, 18]
    if n <= 30:
        return [12, 22]
    if n <= 42:
        return [14, 26]
    return [16, 30]

def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{text}".encode("utf-8", errors="ignore")).hexdigest()
    return int(h[:8], 16)


# -----------------------------
# Two-pass generation
# 1) place words
# 2) generate clues only for placed
# -----------------------------
def force_generate_best_effort(text: str, target_n: int):
    text = (text or "").strip()
    requested = max(2, min(69, int(target_n)))

    # performance cap (change later if you upgrade CPU)
    capped_target = requested
    if capped_target > 50:
        capped_target = 50

    TIME_BUDGET = 0.95 if capped_target <= 18 else 1.25 if capped_target <= 30 else 1.60 if capped_target <= 42 else 1.95
    t0 = time.perf_counter()

    # sentences for evidence (use your build_doc if available)
    try:
        doc = build_doc(text)
        sentences = getattr(doc, "sentences", None)
        if not sentences:
            sentences = [s for s, _ in split_sentences_with_flags(text)]
    except Exception:
        sentences = [s for s, _ in split_sentences_with_flags(text)]

    # Build ranked candidates + term_map using definition-aware scoring
    ranked, term_map = build_term_map_and_ranked_candidates(text, capped_target)

    if len(ranked) < 2:
        return None, None, {}, requested, capped_target, 0

    # placement pool window
    pool_window = max(140, capped_target * 8)
    pool = ranked[:pool_window]

    sizes = _sizes_for_n(capped_target)
    tries_levels = _tries_levels_for_n(capped_target)
    base_seed = _seed_from_text_and_n(text, capped_target)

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
            score = (len(placed2), inter, fill, -side)

            if best is None or score > best_score:
                best = (grid2, placed2)
                best_score = score

        if time.perf_counter() - t0 > TIME_BUDGET and best is not None:
            break

    if best is None:
        return None, None, {}, requested, capped_target, 0

    grid_best, placed_best = best

    # AI clues ONLY for placed answers
    placed_answers = [p.answer for p in placed_best]
    clue_map = build_ai_clue_map(sentences, term_map, placed_answers)

    eligible_count = len(clue_map)
    return grid_best, placed_best, clue_map, requested, capped_target, eligible_count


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
    ck = _cache_key(inp.text or "", int(inp.n_terms))
    cached = _cache_get(ck)
    if cached is not None:
        return cached

    grid, placed, clue_map, requested, used_target, eligible_count = force_generate_best_effort(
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
        clue = clue_map.get(p.answer, "")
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

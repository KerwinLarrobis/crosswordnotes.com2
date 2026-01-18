from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Any, Dict, List, Tuple
import re
import random
import hashlib
import time
import os
import nltk

# --- import YOUR existing modules (from backend/src/) ---
from src.ingest import build_doc
from src.concepts import extract_concepts
from src.crossword import generate_crossword
from src.clues import make_clue
from src.numbering import compute_numbers, number_map
from fastapi.middleware.cors import CORSMiddleware
app = FastAPI()

# -----------------------------
# NLTK data bootstrap (Render-safe)
# -----------------------------
NLTK_DATA_DIR = os.path.join(os.path.dirname(__file__), ".nltk_data")
os.makedirs(NLTK_DATA_DIR, exist_ok=True)

# Tell NLTK to look here first
if NLTK_DATA_DIR not in nltk.data.path:
    nltk.data.path.insert(0, NLTK_DATA_DIR)

def _ensure_nltk_resource(resource: str):
    """
    Ensure an NLTK resource exists in production.
    Examples:
      - 'corpora/wordnet'
      - 'corpora/omw-1.4'
    """
    try:
        nltk.data.find(resource)
    except LookupError:
        # Download into our local writable folder
        nltk.download(resource.split("/", 1)[1], download_dir=NLTK_DATA_DIR, quiet=True)

# WordNet needs both of these in many setups:
_ensure_nltk_resource("corpora/wordnet")
_ensure_nltk_resource("corpora/omw-1.4")


origins = [
    "http://localhost:3000",                 # local dev frontend
    "https://crosswordnotes-com2.vercel.app", # your deployed frontend
    "https://crosswordnotes.com",            # custom domain (later)
    "https://www.crosswordnotes.com",        # custom domain (later)
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# CORS so your Next.js frontend can call the backend during dev/prod
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tighten later if you want
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class GenerateIn(BaseModel):
    text: str
    n_terms: int


# -----------------------------
# Helpers copied/adapted from your old Streamlit app
# -----------------------------
STOPWORDS = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","i","you","he","she","they","we","me","my","your","our",
    "but","not","do","does","did","so","if","then","than","from","into","out","up","down","over",
    "will","would","can","could","should","may","might","must","just","like","same","also","very",
    "what","when","where","why","how","who","whom","which","their","them","his","her","its"
}

BAD_CLUE_START = {
    "of","and","or","to","then","because","if","so","but","while","when","from","with","without","into","over","under"
}

SAFE = [
    "PUZZLE","STUDY","NOTES","LEARN","REVIEW","TOPIC","TERM","IDEA","FACT","QUIZ",
    "GRADE","CLASS","BOOK","CHAPTER","MEMORY","SKILL","LOGIC","PROBLEM","METHOD","SYSTEM",
    "ANSWER","CLUE","GRID","SQUARE","LETTER","ACROSS","DOWN","SOLVE","CHECK","READ"
]

def _fast_hash(s: str) -> str:
    return hashlib.sha1((s or "").encode("utf-8", errors="ignore")).hexdigest()

def _seed_from_text_and_n(text: str, n: int) -> int:
    h = hashlib.sha1(f"{n}:{_fast_hash(text)}".encode("utf-8")).hexdigest()
    return int(h[:8], 16)

def normalize_answer(term: str) -> str:
    t = (term or "").upper()
    t = re.sub(r"[^A-Z ]+", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t.replace(" ", "")

def split_sentences(text: str):
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    return [p.strip() for p in parts if len(p.strip()) >= 10]

def extract_fallback_words(text: str, limit: int = 2000):
    words = re.findall(r"[A-Za-z]{3,12}", (text or "").lower())
    freq: Dict[str, int] = {}
    for w in words:
        if w in STOPWORDS:
            continue
        freq[w] = freq.get(w, 0) + 1
    ranked = sorted(freq.keys(), key=lambda w: (freq[w], len(w)), reverse=True)
    return [w.upper() for w in ranked[:limit]]

def clean_clue(s: str) -> str:
    s = re.sub(r"\s+", " ", (s or "").strip())
    s = s.strip(" .")
    if len(s) > 140:
        s = s[:137].rstrip() + "…"
    bad = {
        "term from the notes",
        "term from notes",
        "key term from the notes",
        "important concept described in the notes",
        "important concept described in the notes (2 words)",
        "definition unavailable",
    }
    low = s.lower()
    if low in bad or "term from your notes" in low or "definition unavailable" in low:
        return ""
    return s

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

def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()

def build_real_clue_map(sentences, term_map: dict, answers: List[str]) -> dict:
    clue_map = {}
    used = set()

    for ans in answers:
        term = (term_map.get(ans) or ans).strip()
        word_count = max(1, len(re.findall(r"[A-Za-z]+", term)))
        is_abbr = False

        clue = make_clue(
            sentences=sentences,
            term=term,
            answer=ans,
            word_count=word_count,
            is_abbr=is_abbr,
        )
        clue = clean_clue(clue)
        if not clue:
            continue
        if len(clue) < 10:
            continue
        if clue.count("(") != clue.count(")"):
            continue
        first = clue.split(" ", 1)[0].lower()
        if first in BAD_CLUE_START:
            continue

        k = _clue_key(clue)
        if not k or k in used:
            continue
        used.add(k)
        clue_map[ans] = clue

    return clue_map

def _sizes_for_n(n: int):
    if n <= 18:
        return [15, 17]
    if n <= 30:
        return [17, 19]
    if n <= 45:
        return [19, 21]
    return [21, 23]

def _tries_levels_for_n(n: int):
    # tuned for speed
    if n <= 18:
        return [35, 60, 90]
    if n <= 30:
        return [50, 90, 130]
    return [70, 120, 170]

def force_generate_best_effort(text: str, target_n: int):
    """
    Best-effort generator:
    - Prefer real extracted concepts + real words from the notes
    - Only use SAFE filler as a last resort
    - Keep hard time budget
    """
    text = (text or "").strip()
    if not text:
        text = "Crossword puzzle generated from notes."

    requested = max(2, min(69, int(target_n)))

    # caps identical
    text_len = len(text)
    capped_target = requested
    if text_len < 250 and capped_target > 18:
        capped_target = 18
    if text_len < 120 and capped_target > 12:
        capped_target = 12

    TIME_BUDGET = 0.80 if capped_target <= 18 else 1.20 if capped_target <= 30 else 1.60
    t0 = time.perf_counter()

    # sentences
    try:
        doc = build_doc(text)
        sentences = getattr(doc, "sentences", None) or split_sentences(text)
    except Exception:
        sentences = split_sentences(text)

    # concepts (spaCy-based in your src/concepts.py)
    # If this fails, we still proceed with fallback word extraction.
    try:
        raw = extract_concepts(text, top_k=max(420, capped_target * 30))
    except Exception:
        raw = []

    # Build candidates in strict priority order:
    # 1) extracted concepts (dedup by normalized answer, keep best scoring term)
    # 2) fallback frequent words from the actual text
    # 3) SAFE filler LAST
    best_term_for: Dict[str, Tuple[float, str]] = {}
    ordered: List[str] = []
    seen_order = set()

    for concept in raw:
        term = str(getattr(concept, "term", "")).strip()
        if not term:
            continue
        ans = normalize_answer(term)
        if not ans.isalpha():
            continue
        if len(ans) < 3 or len(ans) > 12:
            continue

        score = float(getattr(concept, "score", 0.0))
        prev = best_term_for.get(ans)
        if prev is None or score > prev[0]:
            best_term_for[ans] = (score, term)

        if ans not in seen_order:
            ordered.append(ans)
            seen_order.add(ans)

    candidates: List[str] = []
    term_map: Dict[str, str] = {}

    for ans in ordered:
        _sc, term = best_term_for[ans]
        candidates.append(ans)
        term_map[ans] = term

    # Fallback words from the user's text (still higher priority than SAFE)
    seen = set(term_map.keys())
    for w in extract_fallback_words(text, limit=3000):
        if w in seen:
            continue
        if len(w) < 3 or len(w) > 12:
            continue
        seen.add(w)
        candidates.append(w)
        term_map[w] = w

    # SAFE last resort only
    for w in SAFE:
        if w not in seen:
            candidates.append(w)
            term_map[w] = w
            seen.add(w)

    # Generate clues for candidates (this is expensive, so only do a window)
    # Speed trick: only attempt clue generation on the first N candidates.
    # (If notes are huge, candidates can be thousands.)
    window = max(250, capped_target * 40)
    candidates_window = candidates[:window]

    clue_map_all = build_real_clue_map(sentences, term_map, candidates_window)
    eligible = [a for a in candidates_window if a in clue_map_all]

    eligible_count = len(eligible)
    used_target = capped_target

    if eligible_count < capped_target:
        capped_target = max(2, eligible_count)

    if capped_target < 2:
        return None, None, clue_map_all, used_target, eligible_count, requested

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
        if len(pairs) < capped_target:
            continue

        for tries in tries_levels:
            if time.perf_counter() - t0 > TIME_BUDGET and best is not None:
                return (*best, used_target, eligible_count, requested)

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
        return None, None, clue_map_all, used_target, eligible_count, requested

    return (*best, used_target, eligible_count, requested)

@app.get("/health")
def health() -> Dict[str, str]:
    return {"ok": "true"}

@app.get("/")
def root() -> Dict[str, str]:
    return {"message": "Backend is running. Go to /docs or POST /generate."}

@app.post("/generate")
def generate(inp: GenerateIn) -> Dict[str, Any]:
    grid, placed, clue_map_all, used_target, eligible_count, requested = force_generate_best_effort(
        inp.text, inp.n_terms
    )

    if grid is None or placed is None or len(placed) == 0:
        return {
            "grid": [[None]],
            "nums": [[0]],
            "across": [],
            "down": [],
            "requested": int(requested),
            "placed_count": 0,
            "used_target": used_target,
            "eligible_count": eligible_count,
        }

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

    return {
        "grid": grid,
        "nums": nums,
        "across": across,
        "down": down,
        "requested": int(requested),
        "placed_count": len(placed),
        "used_target": used_target,
        "eligible_count": eligible_count,
    }

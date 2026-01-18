# src/crossword.py
# Dense-crossing, crossword-rule-safe generator
# - Actively maximizes INTERSECTIONS (tries hard for overlap >= 2)
# - Minimizes bounding box growth (compact)
# - Prevents illegal side-touching and “painting over” same-direction runs
# - Still fast (samples candidate words per step)

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Tuple, Optional, Dict
import random
import math


ACROSS = "ACROSS"
DOWN = "DOWN"


@dataclass
class Placement:
    answer: str
    row: int
    col: int
    direction: str  # "ACROSS" or "DOWN"


def _empty_grid(size: int) -> List[List[Optional[str]]]:
    return [[None for _ in range(size)] for _ in range(size)]


def _in_bounds(size: int, r: int, c: int) -> bool:
    return 0 <= r < size and 0 <= c < size


def _cell(grid, r, c) -> Optional[str]:
    if 0 <= r < len(grid) and 0 <= c < len(grid[0]):
        return grid[r][c]
    return None


def _occupied(grid, r, c) -> bool:
    return _cell(grid, r, c) is not None


def _orientation_at_cell(grid, r, c) -> Tuple[bool, bool]:
    """
    Returns (has_across, has_down) signals at cell based on neighbors.
    If a cell has left/right occupied, it's part of an across run.
    If a cell has up/down occupied, it's part of a down run.
    """
    if not _occupied(grid, r, c):
        return (False, False)
    has_across = _occupied(grid, r, c - 1) or _occupied(grid, r, c + 1)
    has_down = _occupied(grid, r - 1, c) or _occupied(grid, r + 1, c)
    return (has_across, has_down)


def _can_place(grid, word: str, r0: int, c0: int, direction: str) -> Tuple[bool, int]:
    """
    Crossword-safe placement:
    - Word must fit in bounds
    - Letters may overlap only if identical
    - No illegal side-touching (new letters cannot touch perpendicular neighbors)
    - Overlap rules prevent “painting on top” of an existing run in same direction:
        If placing ACROSS, overlap cell cannot be across-only.
        If placing DOWN, overlap cell cannot be down-only.
    - Cells immediately before/after word along direction must be empty/out-of-bounds
    Returns: (ok, overlaps)
    """
    size = len(grid)
    L = len(word)
    dr, dc = (0, 1) if direction == ACROSS else (1, 0)

    # bounds
    end_r = r0 + dr * (L - 1)
    end_c = c0 + dc * (L - 1)
    if not _in_bounds(size, r0, c0) or not _in_bounds(size, end_r, end_c):
        return (False, 0)

    # must be “blocked” by empty/outside at both ends along direction
    before_r, before_c = r0 - dr, c0 - dc
    after_r, after_c = end_r + dr, end_c + dc
    if _in_bounds(size, before_r, before_c) and _occupied(grid, before_r, before_c):
        return (False, 0)
    if _in_bounds(size, after_r, after_c) and _occupied(grid, after_r, after_c):
        return (False, 0)

    overlaps = 0

    for i, ch in enumerate(word):
        r = r0 + dr * i
        c = c0 + dc * i
        existing = grid[r][c]

        if existing is not None and existing != ch:
            return (False, 0)

        is_overlap = existing is not None
        if is_overlap:
            overlaps += 1
            has_across, has_down = _orientation_at_cell(grid, r, c)
            # Disallow overlapping on a single-direction run of the SAME direction.
            # Overlaps must be true crossings.
            if direction == ACROSS:
                if has_across and not has_down:
                    return (False, 0)
            else:  # DOWN
                if has_down and not has_across:
                    return (False, 0)
        else:
            # New letter: forbid perpendicular touching (prevents illegal side-by-side)
            if direction == ACROSS:
                if _occupied(grid, r - 1, c) or _occupied(grid, r + 1, c):
                    return (False, 0)
            else:  # DOWN
                if _occupied(grid, r, c - 1) or _occupied(grid, r, c + 1):
                    return (False, 0)

    return (True, overlaps)


def _place_word(grid, word: str, r0: int, c0: int, direction: str) -> None:
    dr, dc = (0, 1) if direction == ACROSS else (1, 0)
    for i, ch in enumerate(word):
        r = r0 + dr * i
        c = c0 + dc * i
        grid[r][c] = ch


def _bounding_box(grid) -> Optional[Tuple[int, int, int, int]]:
    coords = [(r, c) for r in range(len(grid)) for c in range(len(grid[0])) if grid[r][c] is not None]
    if not coords:
        return None
    min_r = min(r for r, _ in coords)
    max_r = max(r for r, _ in coords)
    min_c = min(c for _, c in coords)
    max_c = max(c for _, c in coords)
    return (min_r, max_r, min_c, max_c)


def _area_of_box(box) -> int:
    min_r, max_r, min_c, max_c = box
    return (max_r - min_r + 1) * (max_c - min_c + 1)


def _count_intersections(grid) -> int:
    inter = 0
    for r in range(len(grid)):
        for c in range(len(grid[0])):
            if grid[r][c] is None:
                continue
            has_lr = _occupied(grid, r, c - 1) or _occupied(grid, r, c + 1)
            has_ud = _occupied(grid, r - 1, c) or _occupied(grid, r + 1, c)
            if has_lr and has_ud:
                inter += 1
    return inter


def _letter_positions(grid) -> Dict[str, List[Tuple[int, int]]]:
    pos: Dict[str, List[Tuple[int, int]]] = {}
    for r in range(len(grid)):
        for c in range(len(grid[0])):
            ch = grid[r][c]
            if ch is None:
                continue
            pos.setdefault(ch, []).append((r, c))
    return pos


def _best_candidates_for_word(
    grid,
    word: str,
    letter_pos: Dict[str, List[Tuple[int, int]]],
    rng: random.Random,
    top_keep: int,
    anchor_sample: int,
) -> List[Tuple[float, int, int, str, int]]:
    """
    Returns candidates: (score, r0, c0, direction, overlaps), best-first.
    The scoring is VERY overlap-heavy to produce dense crossings.
    """
    size = len(grid)
    box0 = _bounding_box(grid)
    area0 = _area_of_box(box0) if box0 else 0

    candidates: List[Tuple[float, int, int, str, int]] = []

    for direction in (ACROSS, DOWN):
        dr, dc = (0, 1) if direction == ACROSS else (1, 0)

        idxs = list(range(len(word)))
        rng.shuffle(idxs)

        for i in idxs:
            ch = word[i]
            anchors = letter_pos.get(ch)
            if not anchors:
                continue

            if len(anchors) > anchor_sample:
                anchors = rng.sample(anchors, anchor_sample)
            else:
                anchors = anchors[:]
            rng.shuffle(anchors)

            for (ar, ac) in anchors:
                r0 = ar - dr * i
                c0 = ac - dc * i

                ok, overlaps = _can_place(grid, word, r0, c0, direction)
                if not ok:
                    continue

                end_r = r0 + dr * (len(word) - 1)
                end_c = c0 + dc * (len(word) - 1)

                if box0:
                    min_r, max_r, min_c, max_c = box0
                    min_r2 = min(min_r, r0, end_r)
                    max_r2 = max(max_r, r0, end_r)
                    min_c2 = min(min_c, c0, end_c)
                    max_c2 = max(max_c, c0, end_c)
                    area2 = (max_r2 - min_r2 + 1) * (max_c2 - min_c2 + 1)
                else:
                    min_r2 = min(r0, end_r)
                    max_r2 = max(r0, end_r)
                    min_c2 = min(c0, end_c)
                    max_c2 = max(c0, end_c)
                    area2 = (max_r2 - min_r2 + 1) * (max_c2 - min_c2 + 1)

                area_increase = max(0, area2 - area0)

                center = (size - 1) / 2
                dist_center = abs((r0 + end_r) / 2 - center) + abs((c0 + end_c) / 2 - center)

                # VERY overlap-heavy:
                # overlaps=1 is okay early, but overlaps>=2 is hugely favored.
                score = (
                    overlaps * 2500.0
                    + (500.0 if overlaps >= 2 else 0.0)
                    + (900.0 if overlaps >= 3 else 0.0)
                    - area_increase * 3.0
                    - dist_center * 1.0
                )

                candidates.append((score, r0, c0, direction, overlaps))

    candidates.sort(key=lambda x: x[0], reverse=True)
    return candidates[:top_keep]


def generate_crossword(
    pairs: List[Tuple[str, str]],
    size: int = 21,
    max_words: int = 15,
    tries: int = 90,
    seed: Optional[int] = None,
    top_k_pick: int = 10,
    anchor_sample: int = 120,
):
    """
    Dense-crossing generator:
    - Greedy-best-next-word: at each step, pick the word with best achievable overlaps now.
    - Strongly prefers overlaps>=2 once possible.
    - Still fast: evaluates only a sample of remaining words each step.

    Returns: (grid, placed)
    """
    rng = random.Random(seed)

    words = [w for (w, _t) in pairs if w and isinstance(w, str)]
    words = [w.strip().upper().replace(" ", "") for w in words]
    words = [w for w in words if w.isalpha() and 3 <= len(w) <= 15]
    if not words:
        return _empty_grid(size), []

    # Keep longer words available, but we’ll choose dynamically each step
    words.sort(key=lambda w: (len(w), w), reverse=True)

    best_grid = None
    best_placed: List[Placement] = []
    best_score = None

    # Candidate set size per step (speed knob). Higher -> more effort -> more crossings.
    # This is the key: evaluate many remaining words to find overlap>=2 opportunities.
    def step_sample_count(n_left: int) -> int:
        # scalable: small puzzles still try hard
        return min(n_left, 28 if max_words <= 20 else 36)

    for _t in range(max(1, tries)):
        grid = _empty_grid(size)
        placed: List[Placement] = []

        remaining = words[:]
        rng.shuffle(remaining)
        remaining.sort(key=lambda w: len(w), reverse=True)

        # Seed word: center across
        w0 = remaining.pop(0)
        rr = size // 2
        cc = max(0, (size - len(w0)) // 2)
        ok, _ = _can_place(grid, w0, rr, cc, ACROSS)
        if not ok:
            # try a few alternate positions
            placed0 = False
            for shift in rng.sample(list(range(-4, 5)), k=9):
                rr2 = rr + shift
                ok2, _ = _can_place(grid, w0, rr2, cc, ACROSS)
                if ok2:
                    _place_word(grid, w0, rr2, cc, ACROSS)
                    placed.append(Placement(w0, rr2, cc, ACROSS))
                    placed0 = True
                    break
            if not placed0:
                continue
        else:
            _place_word(grid, w0, rr, cc, ACROSS)
            placed.append(Placement(w0, rr, cc, ACROSS))

        letter_pos = _letter_positions(grid)

        # Place next words by “best achievable overlap now”
        while remaining and len(placed) < max_words:
            n_left = len(remaining)
            sample_k = step_sample_count(n_left)

            # sample remaining words (biased toward longer ones)
            pool = remaining[:max(sample_k * 2, sample_k)]
            rng.shuffle(pool)
            pool = pool[:sample_k]

            best_choice = None  # (best_tuple, word)
            best_overlap = -1

            # once we have a few words, enforce "try hard for overlap>=2"
            want_multi = len(placed) >= 4

            # evaluate candidates for each sampled word
            for w in pool:
                cands = _best_candidates_for_word(
                    grid,
                    w,
                    letter_pos,
                    rng=rng,
                    top_keep=max(40, top_k_pick * 10),
                    anchor_sample=anchor_sample,
                )
                if not cands:
                    continue
                # best candidate for this word
                cand0 = cands[0]
                overlaps = cand0[4]

                # prefer overlap>=2 once possible
                if want_multi and overlaps < 2:
                    # still keep it as a fallback, but deprioritize
                    pass

                if overlaps > best_overlap:
                    best_overlap = overlaps
                    best_choice = (cand0, w)
                elif overlaps == best_overlap and best_choice is not None:
                    # tie-break by score
                    if cand0[0] > best_choice[0][0]:
                        best_choice = (cand0, w)

            # If nothing fits, stop
            if best_choice is None:
                break

            (score, r0, c0, direction, overlaps), wbest = best_choice

            # If we want multi-crossings but only found overlap=1, do one more heavier search
            # over a bigger pool before giving up.
            if want_multi and overlaps < 2:
                bigger_pool = remaining[:]
                rng.shuffle(bigger_pool)
                bigger_pool = bigger_pool[:min(len(bigger_pool), 55)]

                best_choice2 = best_choice
                best_overlap2 = overlaps

                for w in bigger_pool:
                    cands = _best_candidates_for_word(
                        grid,
                        w,
                        letter_pos,
                        rng=rng,
                        top_keep=max(60, top_k_pick * 12),
                        anchor_sample=anchor_sample,
                    )
                    if not cands:
                        continue
                    cand0 = cands[0]
                    ov = cand0[4]
                    if ov > best_overlap2:
                        best_overlap2 = ov
                        best_choice2 = (cand0, w)
                    elif ov == best_overlap2 and cand0[0] > best_choice2[0][0]:
                        best_choice2 = (cand0, w)

                best_choice = best_choice2
                (score, r0, c0, direction, overlaps), wbest = best_choice

            ok, _ = _can_place(grid, wbest, r0, c0, direction)
            if not ok:
                # remove word to avoid loops
                if wbest in remaining:
                    remaining.remove(wbest)
                continue

            _place_word(grid, wbest, r0, c0, direction)
            placed.append(Placement(wbest, r0, c0, direction))

            # remove from remaining
            if wbest in remaining:
                remaining.remove(wbest)

            # update letter positions incrementally
            dr, dc = (0, 1) if direction == ACROSS else (1, 0)
            for i, ch in enumerate(wbest):
                rr3 = r0 + dr * i
                cc3 = c0 + dc * i
                letter_pos.setdefault(ch, []).append((rr3, cc3))

        # attempt score: prioritize intersections HARD, then word count, then compactness
        inter = _count_intersections(grid)
        box = _bounding_box(grid)
        area = _area_of_box(box) if box else size * size
        word_ct = len(placed)

        score = (inter, word_ct, -area)
        if best_score is None or score > best_score:
            best_score = score
            best_grid = grid
            best_placed = placed

    if best_grid is None:
        return _empty_grid(size), []

    return best_grid, best_placed

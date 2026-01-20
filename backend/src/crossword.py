# src/crossword.py
# Dense-crossing, crossword-rule-safe generator

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Tuple, Optional, Dict
import random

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
    if not _occupied(grid, r, c):
        return (False, False)
    has_across = _occupied(grid, r, c - 1) or _occupied(grid, r, c + 1)
    has_down = _occupied(grid, r - 1, c) or _occupied(grid, r + 1, c)
    return (has_across, has_down)

def _can_place(grid, word: str, r0: int, c0: int, direction: str) -> Tuple[bool, int]:
    size = len(grid)
    L = len(word)
    dr, dc = (0, 1) if direction == ACROSS else (1, 0)

    end_r = r0 + dr * (L - 1)
    end_c = c0 + dc * (L - 1)
    if not _in_bounds(size, r0, c0) or not _in_bounds(size, end_r, end_c):
        return (False, 0)

    # ends must be blocked by empty/outside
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
            # overlaps must be true crossings
            if direction == ACROSS:
                if has_across and not has_down:
                    return (False, 0)
            else:
                if has_down and not has_across:
                    return (False, 0)
        else:
            # new letters cannot touch perpendicular neighbors
            if direction == ACROSS:
                if _occupied(grid, r - 1, c) or _occupied(grid, r + 1, c):
                    return (False, 0)
            else:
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
    idx_sample: int,
) -> List[Tuple[float, int, int, str, int]]:
    size = len(grid)
    box0 = _bounding_box(grid)
    area0 = _area_of_box(box0) if box0 else 0

    candidates: List[Tuple[float, int, int, str, int]] = []

    # sample only a few indices (big speed win)
    L = len(word)
    if L <= idx_sample:
        idxs = list(range(L))
        rng.shuffle(idxs)
    else:
        idxs = rng.sample(list(range(L)), k=idx_sample)

    for direction in (ACROSS, DOWN):
        dr, dc = (0, 1) if direction == ACROSS else (1, 0)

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

                end_r = r0 + dr * (L - 1)
                end_c = c0 + dc * (L - 1)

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
    top_k_pick: int = 8,
    anchor_sample: int = 90,
    idx_sample: int = 6,
):
    rng = random.Random(seed)

    words = [w for (w, _t) in pairs if w and isinstance(w, str)]
    words = [w.strip().upper().replace(" ", "") for w in words]
    words = [w for w in words if w.isalpha() and 3 <= len(w) <= 15]
    if not words:
        return _empty_grid(size), []

    words.sort(key=lambda w: (len(w), w), reverse=True)

    best_grid = None
    best_placed: List[Placement] = []
    best_score = None

    def step_sample_count(n_left: int, placed_ct: int) -> int:
        # smaller early, slightly larger later
        if placed_ct < 4:
            return min(n_left, 18 if max_words <= 20 else 22)
        return min(n_left, 22 if max_words <= 20 else 28)

    # if we ever hit this, stop trying more restarts
    def good_enough(inter: int, word_ct: int) -> bool:
        if word_ct < max_words:
            return False
        # dense enough: intersections roughly on the same order as word count
        return inter >= max(3, int(word_ct * 0.85))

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

        while remaining and len(placed) < max_words:
            n_left = len(remaining)
            sample_k = step_sample_count(n_left, len(placed))

            pool = remaining[:max(sample_k * 2, sample_k)]
            rng.shuffle(pool)
            pool = pool[:sample_k]

            best_choice = None
            best_overlap = -1
            want_multi = len(placed) >= 4

            # adapt effort as puzzle grows
            # (keeps quality while staying fast)
            top_keep = 40 if len(placed) < 6 else 28
            anch_samp = anchor_sample if len(placed) < 6 else max(55, int(anchor_sample * 0.75))
            idx_samp = idx_sample if len(placed) < 6 else max(4, int(idx_sample * 0.75))

            for w in pool:
                # quick skip: if word shares no letters with current grid
                if not any((ch in letter_pos) for ch in set(w)):
                    continue

                cands = _best_candidates_for_word(
                    grid,
                    w,
                    letter_pos,
                    rng=rng,
                    top_keep=top_keep,
                    anchor_sample=anch_samp,
                    idx_sample=idx_samp,
                )
                if not cands:
                    continue

                cand0 = cands[0]
                overlaps = cand0[4]

                if overlaps > best_overlap:
                    best_overlap = overlaps
                    best_choice = (cand0, w)
                elif overlaps == best_overlap and best_choice is not None:
                    if cand0[0] > best_choice[0][0]:
                        best_choice = (cand0, w)

            if best_choice is None:
                break

            (score, r0, c0, direction, overlaps), wbest = best_choice

            # if we want multi-crossings but found only overlap=1, do ONE heavier sweep
            if want_multi and overlaps < 2:
                bigger_pool = remaining[:]
                rng.shuffle(bigger_pool)
                bigger_pool = bigger_pool[:min(len(bigger_pool), 40)]  # smaller than 55

                best_choice2 = best_choice
                best_overlap2 = overlaps

                for w in bigger_pool:
                    if not any((ch in letter_pos) for ch in set(w)):
                        continue
                    cands = _best_candidates_for_word(
                        grid,
                        w,
                        letter_pos,
                        rng=rng,
                        top_keep=36,
                        anchor_sample=max(60, anch_samp),
                        idx_sample=idx_sample,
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
                if wbest in remaining:
                    remaining.remove(wbest)
                continue

            _place_word(grid, wbest, r0, c0, direction)
            placed.append(Placement(wbest, r0, c0, direction))

            if wbest in remaining:
                remaining.remove(wbest)

            # update letter positions incrementally
            dr, dc = (0, 1) if direction == ACROSS else (1, 0)
            for i, ch in enumerate(wbest):
                rr3 = r0 + dr * i
                cc3 = c0 + dc * i
                letter_pos.setdefault(ch, []).append((rr3, cc3))

        inter = _count_intersections(grid)
        box = _bounding_box(grid)
        area = _area_of_box(box) if box else size * size
        word_ct = len(placed)

        score = (inter, word_ct, -area)
        if best_score is None or score > best_score:
            best_score = score
            best_grid = grid
            best_placed = placed

            # EARLY STOP when we hit full size with decent density
            if good_enough(inter, word_ct):
                break

    if best_grid is None:
        return _empty_grid(size), []

    return best_grid, best_placed

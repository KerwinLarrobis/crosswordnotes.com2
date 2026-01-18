from dataclasses import dataclass


@dataclass
class ClueItem:
    number: int
    answer: str
    clue: str
    row: int
    col: int


def is_black(cell):
    return cell is None


def compute_numbers(grid):
    """
    Standard crossword numbering:
    Number a cell if it begins an Across entry (length >= 2) or a Down entry (length >= 2).
    """
    R, C = len(grid), len(grid[0])
    nums = [[0] * C for _ in range(R)]
    n = 1

    for r in range(R):
        for c in range(C):
            if is_black(grid[r][c]):
                continue

            starts_across = (c == 0 or is_black(grid[r][c - 1])) and (c + 1 < C and not is_black(grid[r][c + 1]))
            starts_down = (r == 0 or is_black(grid[r - 1][c])) and (r + 1 < R and not is_black(grid[r + 1][c]))

            if starts_across or starts_down:
                nums[r][c] = n
                n += 1

    return nums


def number_map(nums):
    """
    Convenience map: (row, col) -> clue number
    """
    mp = {}
    for r in range(len(nums)):
        for c in range(len(nums[0])):
            if nums[r][c] > 0:
                mp[(r, c)] = nums[r][c]
    return mp


def extract_across(grid, nums, clue_map):
    out = []
    R, C = len(grid), len(grid[0])

    for r in range(R):
        c = 0
        while c < C:
            if is_black(grid[r][c]):
                c += 1
                continue

            start_cell = (c == 0 or is_black(grid[r][c - 1]))
            if start_cell:
                start = c
                letters = []
                while c < C and not is_black(grid[r][c]):
                    letters.append(grid[r][c])
                    c += 1

                ans = "".join(letters)
                if len(ans) >= 2 and nums[r][start] != 0:
                    out.append(ClueItem(nums[r][start], ans, clue_map.get(ans, "—"), r, start))
            else:
                c += 1

    out.sort(key=lambda x: x.number)
    return out


def extract_down(grid, nums, clue_map):
    out = []
    R, C = len(grid), len(grid[0])

    for r in range(R):
        for c in range(C):
            if is_black(grid[r][c]):
                continue

            start_cell = (r == 0 or is_black(grid[r - 1][c]))
            if start_cell:
                rr = r
                letters = []
                while rr < R and not is_black(grid[rr][c]):
                    letters.append(grid[rr][c])
                    rr += 1

                ans = "".join(letters)
                if len(ans) >= 2 and nums[r][c] != 0:
                    out.append(ClueItem(nums[r][c], ans, clue_map.get(ans, "—"), r, c))

    out.sort(key=lambda x: x.number)
    return out

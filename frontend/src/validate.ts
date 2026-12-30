import { limits, id, spell, valid, type Run } from './contracts.ts'
// Recover every run by scanning the finished board, independent of placement.
export function verify(runs: Run[], mini = false) {
  const map = new Map<string, string>(),
    keys = new Set<string>(),
    claims = new Set<string>()
  if (runs.length < 2 || runs.length > limits.max) return false
  let w = 0,
    h = 0
  for (const r of runs) {
    if (
      ![r.x, r.y].every((k) => Number.isInteger(k) && k >= 0 && k < limits.extent) ||
      ![0, 1].includes(r.d) ||
      !valid(r.answer) ||
      r.key !== spell(r.answer) ||
      keys.has(r.key) ||
      !r.clue.trim()
    )
      return false
    keys.add(r.key)
    claims.add([r.x, r.y, r.d, r.key].join(':'))
    for (let i = 0; i < r.key.length; i++) {
      const x = r.x + (1 - r.d) * i,
        y = r.y + r.d * i,
        p = id(x, y)
      if (map.has(p) && map.get(p) !== r.key[i]) return false
      map.set(p, r.key[i])
      w = Math.max(w, x + 1)
      h = Math.max(h, y + 1)
    }
  }
  if (w > limits.extent || h > limits.extent || (mini && (w !== h || ![5, 7].includes(w))))
    return false
  const seen = new Set<string>(),
    stack = [[runs[0].x, runs[0].y]]
  while (stack.length) {
    const [x, y] = stack.pop()!,
      p = id(x, y)
    if (!map.has(p) || seen.has(p)) continue
    seen.add(p)
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
  }
  if (seen.size !== map.size) return false
  let n = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!map.has(id(x, y))) continue
      if (mini && !map.has(id(w - 1 - x, h - 1 - y))) return false
      let start = false
      for (let d = 0; d < 2; d++) {
        const a = 1 - d,
          b = d
        if (map.has(id(x - a, y - b))) continue
        let s = '',
          cross = false
        for (let i = x, j = y; map.has(id(i, j)); i += a, j += b) {
          s += map.get(id(i, j))
          cross ||= map.has(id(i - b, j - a)) || map.has(id(i + b, j + a))
        }
        if (mini && s.length < 3) return false
        if (s.length < 2) continue
        if (!start) {
          n++
          start = true
        }
        if (
          !cross ||
          !claims.delete([x, y, d, s].join(':')) ||
          !runs.some((r) => r.x === x && r.y === y && r.d === d && r.n === n)
        )
          return false
      }
    }
  return claims.size === 0
}

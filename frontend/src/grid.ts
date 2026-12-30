import { id, path, type Run, type Entry } from './contracts.ts'
import { verify } from './validate.ts'
export function number(rs: Run[]) {
  const x = Math.min(...rs.map((r) => r.x)),
    y = Math.min(...rs.map((r) => r.y))
  const starts = new Set<string>()
  return rs
    .map((r) => ({ ...r, x: r.x - x, y: r.y - y }))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((r) => ({ ...r, n: starts.add(id(r.x, r.y)).size }))
    .sort((a, b) => a.d - b.d || a.n - b.n)
}

// Letter buckets compactly represent cliques in the compatibility graph.
export function components(pool: Entry[]) {
  const buckets = new Map<string, Entry[]>()
  for (const e of pool)
    for (const c of new Set(e.key)) {
      if (!buckets.has(c)) buckets.set(c, [])
      buckets.get(c)!.push(e)
    }
  const groups: Entry[][] = [],
    seen = new Set<Entry>()
  for (const first of pool) {
    if (seen.has(first)) continue
    const group = [first]
    seen.add(first)
    for (const e of group)
      for (const c of e.key) {
        const neighbors = buckets.get(c)
        if (!neighbors) continue
        buckets.delete(c)
        for (const next of neighbors)
          if (!seen.has(next)) {
            group.push(next)
            seen.add(next)
          }
      }
    groups.push(group)
  }
  // Prefer a playable component containing pinned vocabulary over an unrelated larger one.
  const pins = (entries: Entry[]) =>
    entries.length < 2 ? 0 : entries.filter((e) => e.weight >= 100).length
  return groups.sort((a, b) => pins(b) - pins(a) || b.length - a.length)
}
export function metrics(rs: Run[]) {
  const occupied = rs.flatMap(path),
    filled = new Set(occupied).size,
    crossings = occupied.length - filled
  const width = Math.max(0, ...rs.map((r) => r.x + (r.d ? 1 : r.key.length))),
    height = Math.max(0, ...rs.map((r) => r.y + (r.d ? r.key.length : 1)))
  return {
    placed: rs.length,
    width,
    height,
    crossings,
    filled,
    density: filled / (width * height || 1),
    checked: crossings / (filled || 1),
  }
}
type Move = { entry: Entry; x: number; y: number; d: 0 | 1; hits: number }
export type Checkpoint = (runs: Run[], iteration: number, work: number) => void
// A stride larger than twice the resource bound lets us index signed cells directly.
const cell = (x: number, y: number) => y * 1024 + x
export function layout(
  pool: Entry[],
  count: number,
  seed = 7,
  restarts = 16,
  ms = 580,
  record?: Checkpoint,
) {
  const until = performance.now() + ms
  const graph = components(pool)
  if (!graph.length || graph[0].length < 2) return []
  const goal = Math.min(count, graph[0].length)
  const index = new Map<string, [Entry, number][]>()
  for (const e of pool)
    Array.from(e.key).forEach((c, i) => {
      if (!index.has(c)) index.set(c, [])
      index.get(c)!.push([e, i])
    })
  const degrees = new Map(
    pool.map((e) => [e, new Set([...e.key].flatMap((c) => index.get(c)!.map(([w]) => w))).size]),
  )
  const anchors = graph
    .filter((g) => g.length >= goal)
    .flat()
    .sort((a, b) => degrees.get(b)! - degrees.get(a)!)
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  let best: Run[] = [],
    high = -Infinity,
    stale = 0,
    work = 0
  const board = new Map<number, string>()
  function legal(m: Move) {
    const { x, y, d, entry } = m,
      l = entry.key.length,
      step = d ? 1024 : 1,
      side = d ? 1 : 1024,
      start = cell(x, y)
    if (board.has(start - step) || board.has(start + l * step)) return false
    let hits = 0
    for (let i = 0, p = start; i < l; i++, p += step) {
      const c = board.get(p)
      if (c) {
        if (c !== entry.key[i] || board.has(p + step) || board.has(p - step)) return false
        hits++
      } else if (board.has(p + side) || board.has(p - side)) return false
    }
    m.hits = hits
    return true
  }
  for (let k = 0; k < restarts && performance.now() < until; k++) {
    const root =
      k === 0
        ? pool[0]
        : k < 12
          ? k % 2
            ? anchors[(k - 1) % anchors.length]
            : pool[(k / 2) % pool.length]
          : anchors[Math.floor(random() * anchors.length)]
    const stack: { prefix: Run[]; next: Move }[] = []
    const rs: Run[] = [],
      used = new Set<Entry>()
    let frontier: Move[] = [],
      left = 0,
      top = 0,
      right = 0,
      bottom = 0,
      tries = goal < 14 ? 22 : goal < 35 ? 8 : 3
    board.clear()
    function append(m: Move) {
      const { entry: e, x, y, d } = m
      used.add(e)
      rs.push({ ...e, x, y, d, n: 0 })
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + (d ? 1 : e.key.length))
      bottom = Math.max(bottom, y + (d ? e.key.length : 1))
      for (let i = 0; i < e.key.length; i++) {
        const u = x + (1 - d) * i,
          v = y + d * i,
          key = cell(u, v)
        if (board.has(key)) continue
        board.set(key, e.key[i])
        for (const [entry, j] of index.get(e.key[i])!) {
          if (!used.has(entry))
            frontier.push({ entry, x: u - d * j, y: v - (1 - d) * j, d: d ? 0 : 1, hits: 1 })
        }
      }
    }
    append({ entry: root, x: 0, y: 0, d: k % 2 ? 1 : 0, hits: 0 })
    const previous = high
    while (true) {
      let first: Move | undefined,
        second: Move | undefined,
        rank = -Infinity,
        nextRank = -Infinity
      if (rs.length < goal && performance.now() < until) {
        // Under monotone insertion, a conflicting cell can never become legal.
        let length = 0
        for (const move of frontier) {
          work++
          const { entry: e, x, y, d } = move
          if (used.has(e) || !legal(move)) continue
          const w = Math.max(right, x + (d ? 1 : e.key.length)) - Math.min(left, x)
          const h = Math.max(bottom, y + (d ? e.key.length : 1)) - Math.min(top, y)
          if (w > 256 || h > 256) continue
          frontier[length++] = move
          const scarcity = k % 3 === 1 ? 12 / Math.sqrt(degrees.get(e)!) : 0
          const score =
            e.weight * 4 +
            move.hits * 16 +
            scarcity -
            (w * h - (right - left) * (bottom - top)) *
              (k % 5 === 2 ? 0.045 : k % 3 === 0 ? 0.24 : 0.13) -
            Math.abs(w - h) * 0.55 +
            (k ? random() * 7 : 0)
          if (score > rank) {
            second = first
            nextRank = rank
            rank = score
            first = move
          } else if (score > nextRank) {
            second = move
            nextRank = score
          }
        }
        frontier.length = length
      }
      if (first) {
        if (second) stack.push({ prefix: rs.slice(), next: second })
        append(first)
        continue
      }
      if (rs.length >= Math.max(2, best.length)) {
        const next = number(rs),
          m = metrics(next)
        const all = next.flatMap(path),
          seen = new Set<string>(),
          checked = new Set<string>()
        for (const p of all) {
          if (seen.has(p)) checked.add(p)
          seen.add(p)
        }
        const longest = Math.max(
          ...next.flatMap((r) =>
            path(r)
              .map((p) => (checked.has(p) ? 'X' : '_'))
              .join('')
              .split('X')
              .map((s) => s.length),
          ),
        )
        const score =
          next.reduce((n, r) => n + (r.weight >= 100 ? 100000 : Math.min(15, r.weight) * 6), 0) +
          m.crossings * 16 -
          m.width * m.height * 0.9 -
          Math.abs(m.width - m.height) * (goal >= 40 ? 3.5 : 2) -
          longest * 2.5
        if ((next.length > best.length || score > high) && verify(next)) {
          high = score
          best = next
          record?.(best, k + 1, work)
        }
      }
      if (rs.length === goal || !tries-- || !stack.length || performance.now() >= until) break
      const alt = stack.pop()!
      rs.length = 0
      board.clear()
      used.clear()
      frontier = []
      left = right = top = bottom = 0
      for (const r of alt.prefix)
        append({ ...r, entry: pool.find((e) => e.key === r.key)!, hits: 0 })
      append(alt.next)
    }
    stale = previous === high ? stale + 1 : 0
    if (
      best.length === goal &&
      (goal === 2 ||
        (metrics(best).density >= 0.52 && metrics(best).checked >= 0.18) ||
        stale >= 26)
    )
      break
    if (stale > 60) break
  }
  return best
}

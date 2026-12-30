import { cells, path, type Puzzle } from './contracts.ts'
export function geometry(p: Puzzle) {
  const answers = cells(p.runs),
    starts = new Map(p.runs.map((r) => [path(r)[0], r.n]))
  const edges = new Set<string>(),
    outer = new Set<string>()
  function add(edge: string) {
    if (edges.has(edge)) outer.delete(edge)
    else outer.add(edge)
    edges.add(edge)
  }
  const tiles = Object.keys(answers).map((k) => {
    const [x, y] = k.split(',').map(Number)
    for (const i of [0, 1]) {
      add('M' + x + ' ' + (y + i) + 'h1')
      add('M' + (x + i) + ' ' + y + 'v1')
    }
    return { k, x, y, n: starts.get(k) }
  })
  const width = Math.max(...tiles.map((t) => t.x)) + 1,
    height = Math.max(...tiles.map((t) => t.y)) + 1
  return {
    tiles,
    width,
    height,
    edges: [...edges],
    outer: [...outer].join(''),
    inner: [...edges].filter((e) => !outer.has(e)).join(''),
    answers,
  }
}
export type Camera = { x: number; y: number; s: number }
export const fit = (w: number, h: number, n: number, m: number) =>
  Math.max(0.1, Math.min((w - 8) / n, (h - 8) / m))
export function centered(w: number, h: number, n: number, m: number) {
  const s = fit(w, h, n, m)
  return { x: (w - n * s) / 2, y: (h - m * s) / 2, s }
}
export function clamp(c: Camera, w: number, h: number, n: number, m: number) {
  function axis(p: number, size: number, total: number) {
    const visible = Math.min(total * 0.5, size * 0.28, 120)
    return Math.min(size - visible, Math.max(visible - total, p))
  }
  return { ...c, x: axis(c.x, w, n * c.s), y: axis(c.y, h, m * c.s) }
}
export function anchor(c: Camera, s: number, x: number, y: number) {
  return { s, x: x - ((x - c.x) * s) / c.s, y: y - ((y - c.y) * s) / c.s }
}

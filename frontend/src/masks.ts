import { bank } from './bank.ts'
import { number } from './grid.ts'
import { path, spell, type Entry, type Run } from './contracts.ts'
import { fair, leaks } from './quality.ts'
import { verify } from './validate.ts'
const masks = [
  ['##...', '#....', '.....', '....#', '...##'],
  ['....###', '....###', '....###', '.......', '###....', '###....', '###....'],
]
const extras =
  'day page waves acid red war pace david aged yes idea near test into deep east optimal article ends lies cage less main'
    .split(' ')
    .map((answer, i): Entry => {
      const choices = bank[answer].split('|')
      return {
        answer,
        key: spell(answer),
        clue: choices[0],
        choices,
        weight: 0,
        sense: '',
        kind: 'Extra',
        source: { id: 'x' + i, label: 'Supplemental vocabulary', paragraph: 0, start: 0, end: 0 },
      }
    })
export function fill(pool: Entry[], supplement: boolean, size = 5, ms = 220) {
  const mask = masks[size === 5 ? 0 : 1]
  const dict = [
    ...pool,
    ...(supplement ? extras.filter((e) => !pool.some((t) => t.key === e.key)) : []),
  ]
  const slots: { x: number; y: number; d: 0 | 1; len: number }[] = []
  mask.forEach((row, y) =>
    Array.from(row).forEach((c, x) => {
      if (c !== '.') return
      for (const d of [0, 1] as const) {
        const a = 1 - d
        if (mask[y - d]?.[x - a] === '.') continue
        let len = 0
        while (mask[y + len * d]?.[x + len * a] === '.') len++
        slots.push({ x, y, d, len })
      }
    }),
  )
  const deadline = performance.now() + ms
  let nodes = 0
  function solve(left: typeof slots, rs: Run[], board: Record<string, string>): Run[] | null {
    if (++nodes > 18000 || performance.now() > deadline) return null
    if (!left.length) {
      const result = number(rs)
      return rs.filter((r) => r.kind !== 'Extra').length >= Math.ceil(rs.length * 0.2) &&
        verify(result, true)
        ? result
        : null
    }
    let best: Run[] | undefined,
      selected = left[0]
    for (const s of left) {
      const domain: Run[] = []
      for (const e of dict) {
        if (e.key.length !== s.len || rs.some((r) => r.key === e.key)) continue
        const r = { ...e, ...s, n: 0 }
        if (path(r).some((p, i) => board[p] && board[p] !== r.key[i])) continue
        if (!fair(r.clue, r.key) || rs.some((t) => leaks(t.clue, r.key) || leaks(r.clue, t.key)))
          continue
        domain.push(r)
      }
      if (!domain.length) return null
      if (!best || domain.length < best.length) {
        best = domain
        selected = s
      }
    }
    for (const r of best!) {
      const next = { ...board }
      path(r).forEach((p, i) => (next[p] = r.key[i]))
      const solution = solve(
        left.filter((s) => s !== selected),
        [...rs, r],
        next,
      )
      if (solution) return solution
    }
    return null
  }
  return solve(slots, [], {})
}

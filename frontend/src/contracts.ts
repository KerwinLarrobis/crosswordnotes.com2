export const limits = {
  bytes: 8000000,
  sections: 80,
  extracted: 500000,
  characters: 80000,
  line: 12000,
  min: 2,
  max: 100,
  inventory: 2000,
  extent: 256,
}
export function target(value: unknown) {
  const n = Number(value)
  return Number.isInteger(n) && n >= limits.min && n <= limits.max ? n : 20
}
export type Page = { label: string; text: string }
export type Evidence = {
  id: string
  label: string
  paragraph: number
  start: number
  end: number
  quote?: string
}
export type Options = {
  format: 'Auto' | 'Notes' | 'List' | 'Pairs'
  subject: string
  style: 'Mixed' | 'Study' | 'Crossword'
  difficulty: 'Approachable' | 'Standard' | 'Challenging'
  count: number
  size: number
  extras: boolean
  pins: string[]
}
export const defaults: Options = {
  format: 'Auto',
  subject: '',
  style: 'Mixed',
  difficulty: 'Standard',
  count: 20,
  size: 0,
  extras: false,
  pins: [],
}
export type Entry = {
  answer: string
  key: string
  clue: string
  choices: string[]
  source: Evidence
  kind: 'Supplied' | 'Notes' | 'Dictionary' | 'Extra' | 'Imported' | 'Edited'
  sense: string
  weight: number
}
export type Run = Entry & { x: number; y: number; d: 0 | 1; n: number; link?: string }
export type Puzzle = {
  target?: number
  recognized?: number
  missing?: number
  groups?: number
  seed?: number
  eligible?: number
  version: 2
  runs: Run[]
  cards: Entry[]
  issues: string[]
  mini: boolean
}
export const spell = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[ .’'\-]/g, '')
    .toUpperCase()
export const valid = (s: string) =>
  /^[A-Z]{3,22}$/.test(spell(s)) || /^(AI|UK|US|EU|TV|PC|UV)$/.test(s)
export const id = (x: number, y: number) => x + ',' + y
export const path = (r: Run) =>
  Array.from(r.key, (_, i) => id(r.x + (r.d ? 0 : i), r.y + (r.d ? i : 0)))
export const label = (r: Run) => r.n + (r.d ? ' Down' : ' Across')
export function cells(runs: Run[]) {
  const map: Record<string, string> = {}
  for (const r of runs) path(r).forEach((p, i) => (map[p] = r.key[i]))
  return map
}

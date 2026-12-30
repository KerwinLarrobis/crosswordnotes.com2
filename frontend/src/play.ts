import { cells, path, type Puzzle, type Run } from './contracts.ts'
export type Letters = Record<string, string>
export type Frame = { values: Letters; marks: Letters; wrong: Letters }
export type Game = Frame & {
  p: Puzzle
  title: string
  prepared?: boolean
  index: number
  pos: number
  past: Frame[]
  future: Frame[]
  help: Letters
  seconds: number
  running: boolean
  pencil: boolean
}
export function start(p: Puzzle, title: string, values: Letters = {}): Game {
  return {
    p,
    title,
    prepared: ['The Mini', 'Seven by seven', 'Night sky'].includes(title),
    index: 0,
    pos: 0,
    values,
    marks: {},
    wrong: {},
    help: {},
    past: [],
    future: [],
    seconds: 0,
    running: false,
    pencil: false,
  }
}
export const settings = {
  count: 20,
  explicit: false,
  linear: false,
  native: false,
  auto: false,
  skip: true,
  jump: true,
  timer: false,
  excerpts: false,
  key: false,
}
export const done = (g: Game) => g.p.runs.length > 0 && g.p.runs.every((r) => correct(g, r))
export const correct = (g: Game, r: Run) => path(r).every((k, i) => g.values[k] === r.key[i])
function scope(g: Game, key: string) {
  const ps = path(g.p.runs[g.index])
  return key.endsWith('letter')
    ? [ps[g.pos]]
    : key.endsWith('word')
      ? ps
      : Object.keys(cells(g.p.runs))
}
export function result(g: Game, key: string) {
  const answers = cells(g.p.runs),
    ps = scope(g, key)
  const empty = ps.filter((k) => !g.values[k]).length,
    correct = ps.filter((k) => g.values[k] === answers[k]).length,
    wrong = ps.length - empty - correct
  if (key.startsWith('reveal'))
    return correct === ps.length ? 'Already correct' : wrong + empty + ' revealed'
  return empty === ps.length
    ? 'Enter a letter first'
    : correct === ps.length
      ? 'All ' + correct + ' correct'
      : [correct && correct + ' correct', wrong && wrong + ' incorrect', empty && empty + ' empty']
          .filter(Boolean)
          .join(' · ')
}
export function act(g: Game, key: string, opt = settings): Game {
  const rs = g.p.runs,
    r = rs[g.index],
    ps = path(r),
    at = ps[g.pos],
    answers = cells(rs)
  const frame = { values: g.values, marks: g.marks, wrong: g.wrong }
  const a = {
    ...g,
    values: { ...g.values },
    marks: { ...g.marks },
    wrong: { ...g.wrong },
    past: [...g.past.slice(-79), frame],
    future: [] as Frame[],
  }
  function focus(index: number, cell?: string) {
    return {
      ...g,
      index,
      pos: Math.max(
        0,
        path(rs[index]).findIndex((p) => (cell ? p === cell : !g.values[p])),
      ),
    }
  }
  if (key === 'undo' || key === 'redo') {
    const back = key === 'undo',
      list = back ? g.past : g.future
    return list.length
      ? {
          ...g,
          ...list.at(-1),
          past: back ? g.past.slice(0, -1) : [...g.past, frame],
          future: back ? [...g.future, frame] : g.future.slice(0, -1),
        }
      : g
  }
  if (key.startsWith('clue:')) return focus(Number(key.slice(5)))
  if (key === 'next' || key === 'prev')
    return focus((g.index + (key === 'next' ? 1 : -1) + rs.length) % rs.length)
  if (key === ' ' || key.startsWith('cell:')) {
    const p = key === ' ' ? at : key.slice(5)
    const choices = rs.filter((w) => path(w).includes(p))
    const target =
      (p === at ? choices.find((w) => w !== r) : choices.find((w) => w.d === r.d)) || choices[0]
    return target ? focus(rs.indexOf(target), p) : g
  }
  if (key.startsWith('Arrow')) {
    const [x, y] = at.split(',').map(Number),
      d = Number(/Up|Down/.test(key)),
      delta = /Left|Up/.test(key) ? -1 : 1
    for (let i = 1; i <= 256; i++) {
      const p = [x + (1 - d) * delta * i, y + d * delta * i].join(',')
      if (answers[p]) {
        const target =
          rs.find((w) => w.d === d && path(w).includes(p)) || rs.find((w) => path(w).includes(p))!
        return focus(rs.indexOf(target), p)
      }
    }
    return g
  }
  if (key === 'clear errors') {
    for (const p of Object.keys(g.wrong)) {
      delete a.values[p]
      delete a.marks[p]
    }
    a.wrong = {}
    return a
  }
  if (/^(check|reveal)/.test(key)) {
    let changed = false
    for (const p of scope(g, key)) {
      if (key.startsWith('reveal')) {
        if (g.values[p] === answers[p]) continue
        changed = true
        a.help = { ...a.help, [p]: 'revealed' }
        a.values[p] = answers[p]
        a.marks[p] = 'revealed'
        delete a.wrong[p]
      } else if (g.values[p] && g.values[p] !== answers[p]) {
        if (g.wrong[p]) continue
        changed = true
        a.wrong[p] = 'wrong'
        a.help = { ...a.help, [p]: a.help[p] || 'missed' }
      }
    }
    return changed ? a : g
  }
  if (key === 'Backspace' || key === 'Delete') {
    if (key === 'Backspace' && !g.values[at]) a.pos = Math.max(0, g.pos - 1)
    const p = ps[a.pos]
    delete a.values[p]
    delete a.marks[p]
    delete a.wrong[p]
    return a
  }
  if (/^[A-Za-z]$/.test(key)) {
    a.values[at] = key.toUpperCase()
    a.marks[at] = g.pencil ? 'pencil' : ''
    delete a.wrong[at]
    if (opt.auto && a.values[at] !== answers[at]) {
      a.wrong[at] = 'wrong'
      a.help = { ...a.help, [at]: a.help[at] || 'missed' }
    }
    const next = ps.findIndex((p, i) => i > g.pos && (!opt.skip || !a.values[p]))
    if (next >= 0) a.pos = next
    else if (opt.jump)
      for (let i = 1; i <= rs.length; i++) {
        const index = (g.index + i) % rs.length,
          pos = path(rs[index]).findIndex((p) => !a.values[p])
        if (pos >= 0) {
          a.index = index
          a.pos = pos
          break
        }
      }
    return a
  }
  return g
}

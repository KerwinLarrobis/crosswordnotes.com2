import { cells, limits, label, target, type Entry } from './contracts.ts'
import { type Frame, type Game, start, settings } from './play.ts'
import { type Puzzle, valid, spell, path } from './contracts.ts'
import { verify } from './validate.ts'
import { fair, leaks } from './engine.ts'
import { demo, starters } from './mini.ts'
export const storageKey = 'crossword.2'
export function portable(p: Puzzle, title?: string): Puzzle & { title?: string } {
  return {
    ...(title ? { title: title.trim().slice(0, 52) } : {}),
    version: 2,
    mini: p.mini,
    issues: [],
    runs: p.runs.map(({ answer, key, clue, x, y, d, n, kind }, i) => ({
      answer,
      key,
      clue,
      x,
      y,
      d,
      n,
      kind: kind === 'Supplied' ? 'Supplied' : 'Imported',
      source: { label: 'Portable puzzle', id: 'i' + i, start: 0, end: 0, paragraph: 0 },
      choices: [clue],
      sense: '',
      weight: 1,
    })),
    cards: [],
  }
}
// Bound JSON before it reaches the parser, including metadata that will be discarded.
function parse(text: string, max: number) {
  if (text.length > max) throw Error('File too large.')
  let depth = 0,
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (!quoted && (c === '{' || c === '[')) {
      if (++depth > 16) throw Error('File too deeply nested.')
    } else if (!quoted && (c === '}' || c === ']')) depth--
  }
  return JSON.parse(text)
}
export async function readPuzzle(file: File) {
  if (!file.size || file.size > 500000) throw Error('Choose a puzzle JSON file.')
  return accept(
    parse(new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer()), 500000),
  )
}
export function accept(p: Puzzle & { title?: string }) {
  if (
    !p ||
    p.version !== 2 ||
    (p.title !== undefined && (typeof p.title !== 'string' || p.title.length > 52)) ||
    typeof p.mini !== 'boolean' ||
    !Array.isArray(p.runs) ||
    p.runs.length > limits.max ||
    p.runs.some(
      (r) =>
        !r ||
        typeof r.answer !== 'string' ||
        r.answer.length > 80 ||
        typeof r.clue !== 'string' ||
        r.clue.length > 260,
    ) ||
    !verify(p.runs, p.mini) ||
    p.runs.some(
      (r) =>
        typeof r.answer !== 'string' ||
        !valid(r.answer) ||
        spell(r.answer) !== r.key ||
        (!fair(r.clue, r.key) &&
          !(
            r.key === 'INK' &&
            p.runs.some((s) => s.key === 'PEN' && r.clue === 'Writing fluid for ' + label(s))
          )) ||
        (r.kind !== 'Supplied' && p.runs.some((w) => leaks(r.clue, w.key))),
    )
  )
    throw Error('Puzzle failed validation.')
  return portable(p, typeof p.title === 'string' ? p.title : undefined) as Puzzle & {
    title?: string
  }
}
// The puzzle is immutable across keystrokes. Strip evidence once, outside the history serializer.
const privateCopies = new WeakMap<Puzzle, Puzzle>()
function withoutEvidence(p: Puzzle) {
  let copy = privateCopies.get(p)
  if (!copy) {
    copy = JSON.parse(
      JSON.stringify(p, (k, v) =>
        k === 'issues' ? [] : k === 'quote' || k === 'label' ? undefined : v,
      ),
    ) as Puzzle
    privateCopies.set(p, copy)
  }
  return copy
}
export function save(
  game: Game,
  opt: typeof settings,
  home: boolean,
  parts: Game[] = [],
  part = 0,
) {
  const g = opt.excerpts ? game : { ...game, p: withoutEvidence(game.p) }
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      g,
      opt,
      home,
      part,
      parts: parts.map((item, i) =>
        i === part ? null : opt.excerpts ? item : { ...item, p: withoutEvidence(item.p) },
      ),
      until: Date.now() + 604800000,
    }),
  )
}
const string = (v: unknown, max = limits.characters) => typeof v === 'string' && v.length <= max
function entry(e: Entry) {
  return (
    e &&
    string(e.answer) &&
    string(e.key) &&
    string(e.clue) &&
    string(e.kind, 32) &&
    string(e.sense) &&
    Number.isFinite(e.weight) &&
    Array.isArray(e.choices) &&
    e.choices.length <= 256 &&
    e.choices.every((v) => string(v)) &&
    e.source &&
    string(e.source.id) &&
    (e.source.label === undefined || string(e.source.label)) &&
    (e.source.quote === undefined || string(e.source.quote, limits.characters)) &&
    [e.source.start, e.source.end, e.source.paragraph].every(Number.isSafeInteger)
  )
}
function validGame(g: Game) {
  const p = g?.p
  if (
    !p ||
    p.version !== 2 ||
    typeof p.mini !== 'boolean' ||
    !string(g.title, 128) ||
    !Array.isArray(p.runs) ||
    p.runs.length > limits.max ||
    !Array.isArray(p.cards) ||
    p.cards.length > limits.inventory * 2 ||
    !Array.isArray(p.issues) ||
    !p.issues.every((v) => string(v, limits.characters)) ||
    !p.cards.every(entry) ||
    !p.runs.every((r) => entry(r) && (r.link === undefined || string(r.link))) ||
    ![p.target, p.recognized, p.missing, p.groups, p.seed, p.eligible].every(
      (v) => v === undefined || Number.isFinite(v),
    ) ||
    !Number.isSafeInteger(g.index) ||
    !Number.isSafeInteger(g.pos) ||
    !Number.isSafeInteger(g.seconds) ||
    g.seconds < 0 ||
    typeof g.running !== 'boolean' ||
    typeof g.pencil !== 'boolean' ||
    (g.prepared !== undefined && typeof g.prepared !== 'boolean')
  )
    return false
  if (
    p.runs.length
      ? !verify(p.runs, p.mini) || !p.runs[g.index] || !path(p.runs[g.index])[g.pos]
      : !p.cards.length
  )
    return false
  const board = cells(p.runs)
  function fields(map: Game['values'], allowed: RegExp) {
    return (
      map &&
      typeof map === 'object' &&
      !Array.isArray(map) &&
      Object.entries(map).every(
        ([k, v]) => Object.hasOwn(board, k) && typeof v === 'string' && allowed.test(v),
      )
    )
  }
  function frame(f: Frame) {
    return (
      f &&
      fields(f.values, /^[A-Z]$/) &&
      fields(f.marks, /^(revealed|pencil)?$/) &&
      fields(f.wrong, /^wrong$/)
    )
  }
  return (
    frame(g) &&
    fields(g.help, /^(revealed|missed)$/) &&
    [g.past, g.future].every(
      (history) => Array.isArray(history) && history.length <= 80 && history.every(frame),
    )
  )
}
export function restore() {
  try {
    const obj = parse(localStorage.getItem(storageKey) || 'null', 5500000)
    if (Number.isSafeInteger(obj?.until) && obj.until > Date.now() && validGame(obj.g)) {
      const g: Game = obj.g,
        parts: (Game | null)[] = obj.parts ?? [],
        part = obj.part ?? 0
      if (
        Array.isArray(parts) &&
        parts.length <= limits.inventory / 2 &&
        Number.isInteger(part) &&
        part >= 0 &&
        part < Math.max(1, parts.length) &&
        parts.every((item, i) => (i === part ? item === null : !!item && validGame(item)))
      ) {
        const opt = {
          ...settings,
          count: target(obj.opt?.count ?? obj.options?.count ?? g.p.target),
          explicit: !!obj.opt?.count && obj.opt.count !== 20,
        }
        for (const key of Object.keys(settings) as (keyof typeof settings)[])
          if (key !== 'count' && typeof obj.opt?.[key] === 'boolean') opt[key] = obj.opt[key]
        return {
          g,
          part,
          parts: parts.map((item) => item ?? g),
          opt,
          home: obj.home === true,
          first: false,
        }
      }
    }
    localStorage.removeItem(storageKey)
  } catch {
    /* Storage can be disabled. */
  }
  return {
    g: { ...start(demo, 'New Waves', starters), prepared: true, index: 2, pos: 2 },
    opt: settings,
    parts: [] as Game[],
    part: 0,
    home: true,
    first: true,
  }
}

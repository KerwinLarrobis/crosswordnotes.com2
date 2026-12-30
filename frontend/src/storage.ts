import { label, target } from './contracts.ts'
import { type Game, start, settings } from './play.ts'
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
export function accept(p: Puzzle & { title?: string }) {
  if (
    p.version !== 2 ||
    typeof p.mini !== 'boolean' ||
    !Array.isArray(p.runs) ||
    p.runs.some(
      (r) =>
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
export function restore() {
  try {
    const obj = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (obj && obj.until > Date.now()) {
      const g: Game = obj.g
      if (
        g.p.version === 2 &&
        ((!g.p.runs.length && g.p.cards.length) ||
          (verify(g.p.runs, g.p.mini) && path(g.p.runs[g.index])[g.pos]))
      )
        return {
          g,
          part: Number(obj.part) || 0,
          parts: (Array.isArray(obj.parts)
            ? obj.parts.map((item: Game | null) => item ?? g)
            : []) as Game[],
          opt: {
            ...settings,
            ...obj.opt,
            explicit: obj.opt?.explicit ?? (!!obj.opt?.count && obj.opt.count !== 20),
            count: target(obj.opt?.count ?? obj.options?.count ?? g.p.target),
          } as typeof settings,
          home: Boolean(obj.home),
          first: false,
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

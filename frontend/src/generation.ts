import {
  spell,
  limits,
  target,
  type Entry,
  type Puzzle,
  type Page,
  type Options,
} from './contracts.ts'
import { extract, generate } from './engine.ts'
import { cleanSource } from './prose.ts'
import { analyze } from './input.ts'
import { fair, leaks } from './quality.ts'
import { clues, contextWords, type Lexicon } from './lexicon.ts'
import { components, layout } from './grid.ts'

export type Setup = {
  seed?: number
  extended?: boolean
  collection?: boolean
  fillMissing?: boolean
}
export type Progress = (stage: string, current?: Puzzle) => void
export function prepare(pages: Page[], options: Options, lex: Lexicon, fillMissing = false) {
  const text = pages.map((p) => p.text).join('\n')
  if (text.length > limits.characters) throw Error('Choose up to 80,000 characters.')
  const a = analyze(text, options.format, options.count)
  if (a.terms.length > limits.inventory)
    throw Error('Choose up to ' + limits.inventory + ' terms at once.')
  const pool: Entry[] = [],
    cards: Entry[] = [],
    issues = a.flags.slice(),
    seen = new Set<string>(),
    used = new Set<string>()
  const keys = new Set(a.terms.map((t) => spell(t.answer)))
  const context = [options.subject, ...a.terms.slice(0, 150).map((t) => t.answer)].join(' ')
  const topics = contextWords(
    context,
    a.terms.map((t) => t.answer),
    lex,
  )
  const pending: { entry: Entry; problem?: string }[] = []
  for (const t of a.terms) {
    const answer = t.answer,
      key = spell(answer)
    const authored = !!t.clue
    const missingPair =
      !authored && (options.format === 'Pairs' || a.kind === 'Pairs') && !fillMissing
    const alternatives = authored
      ? [t.clue, ...(cleanSource(t.clue) !== t.clue ? [cleanSource(t.clue)] : [])]
      : missingPair
        ? []
        : clues(answer, context, lex, topics)
    const entry: Entry = {
      answer,
      key,
      clue: alternatives[0] || '',
      choices: alternatives,
      sense: authored ? 'Supplied clue' : alternatives.length > 1 ? 'Check the meaning' : '',
      weight: options.pins.includes(key) ? 100 : authored ? 12 : 9,
      kind: authored ? 'Supplied' : 'Dictionary',
      source: {
        label: authored ? 'Your clue' : 'Local dictionary',
        id: 'term' + t.line,
        paragraph: t.line,
        quote: t.raw.length > 300 ? answer : t.raw,
        start: 0,
        end: t.raw.length > 300 ? answer.length : t.raw.length,
      },
    }
    pending.push({ entry, problem: t.problem })
  }
  // Test possible leaked keys once per phrase rather than comparing every pair of terms.
  function conflict(s: string) {
    const tokens =
      s
        .toUpperCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .match(/[A-Z]+/g) || []
    return tokens.some((w, i) =>
      [
        w,
        w.replace(/(?:ES|S|ED|ING|LY)$/, ''),
        w.replace(/IES$/, 'Y'),
        w.replace(/(?:D|S)$/, ''),
        ...[2, 3, 4, 5].map((n) => tokens.slice(i, i + n).join('')),
      ].some((k) => keys.has(k)),
    )
  }
  for (const { entry: e, problem } of pending.sort((a, b) => b.entry.weight - a.entry.weight)) {
    if (problem || seen.has(e.key)) {
      cards.push({ ...e, sense: problem || 'Duplicate answer' })
      continue
    }
    seen.add(e.key)
    const supplied = e.kind === 'Supplied'
    const chosen = e.choices.find(
      (c) => fair(c, e.key) && !used.has(c.toLowerCase()) && (supplied || !conflict(c)),
    )
    if (!chosen) {
      const reason = !e.choices.length
        ? 'Needs a clue'
        : 'Check for duplicate clues or an answer in the clue'
      issues.push(e.answer + ' — ' + reason)
      cards.push({ ...e, sense: reason })
      continue
    }
    if (supplied && cleanSource(chosen) !== chosen)
      issues.push(e.answer + ' — citation in your clue. Use Rephrase for a clean version.')
    if (supplied && conflict(chosen)) issues.push(e.answer + ' — your clue mentions another answer')
    used.add(chosen.toLowerCase())
    pool.push({ ...e, clue: chosen })
  }
  const missing = cards.length
  if (a.notes.trim() && !a.explicit) {
    const source = extract(a.terms.length ? [{ label: 'Notes', text: a.notes }] : pages, {
      ...options,
      format: 'Notes',
    })
    for (const e of source.pool) {
      if (keys.has(e.key)) continue
      const c = [e.clue, ...e.choices].find(
        (c) =>
          !used.has(c.toLowerCase()) && !conflict(c) && !pool.some((w) => leaks(w.clue, e.key)),
      )
      if (c) {
        pool.push({ ...e, clue: c })
        used.add(c.toLowerCase())
      } else cards.push(e)
    }
    issues.push(...source.issues)
    cards.push(...source.cards)
  }
  return { pool, cards, issues, missing, total: a.terms.length, explicit: a.explicit }
}
export function construct(
  pages: Page[],
  options: Options,
  lex: Lexicon,
  setup: Setup = {},
  progress: Progress = () => {},
) {
  if (options.size && options.format !== 'List' && options.format !== 'Pairs')
    return [generate(pages, options, progress)]
  progress('Writing and checking clues')
  const source = prepare(pages, options, lex, setup.fillMissing)
  const seed = setup.seed ?? 7,
    goal = target(options.count)
  const { pool, cards, issues, missing, total } = source
  progress('Finding shared letters')
  const groups = components(pool)
  if (groups.length === 1) groups[0] = pool
  const base: Puzzle = {
    version: 2,
    mini: false,
    eligible: pool.length,
    recognized: total,
    missing,
    groups: groups.length,
    issues,
    cards,
    target: goal,
    seed,
    runs: [],
  }
  if (!groups.length || groups[0].length < 2) return [{ ...base, cards: [...cards, ...pool] }]
  const puzzles: Puzzle[] = [],
    used = new Set<string>()
  progress('Fitting words')
  const start = performance.now(),
    budget = setup.collection ? 18000 : setup.extended ? 10000 : 5500
  let last = 0
  for (const group of groups) {
    if (puzzles.length && !setup.collection) break
    let rest = group
    while (rest.length >= 2 && performance.now() - start < budget) {
      const size = Math.min(goal, rest.length)
      const candidates =
        rest.length > Math.max(160, size * 2) ? rest.slice(0, Math.max(160, size * 2)) : rest
      const limit = setup.collection
        ? Math.min(600, Math.max(100, (18000 * size) / pool.length))
        : budget
      const runs = layout(
        candidates,
        size,
        seed + puzzles.length,
        setup.collection ? 4 : setup.extended ? 240 : 70,
        Math.min(limit, budget - (performance.now() - start)),
        (rs) => {
          if (setup.collection || performance.now() - last < 130) return
          last = performance.now()
          progress(
            rs.length === goal
              ? 'Trying a more compact arrangement'
              : 'Fitting ' + rs.length + ' of ' + goal + ' answers',
            {
              ...base,
              runs: rs,
              cards: [...cards, ...pool.filter((e) => !rs.some((r) => r.key === e.key))],
            },
          )
        },
      )
      if (!runs.length) break
      for (const r of runs) used.add(r.key)
      puzzles.push({ ...base, target: setup.collection ? size : goal, runs, cards: [], issues: [] })
      if (!setup.collection) break
      rest = rest.filter((e) => !used.has(e.key))
      progress('Built ' + puzzles.length + ' puzzles · ' + used.size + ' answers')
    }
  }
  const remaining = [...cards, ...pool.filter((e) => !used.has(e.key))]
  if (!puzzles.length) return [{ ...base, cards: remaining }]
  puzzles[0].cards = remaining
  puzzles[0].issues = issues
  return puzzles
}

export function shortfall(p: Puzzle) {
  const n = p.runs.length,
    ready = p.eligible ?? 0,
    goal = p.target || 0
  return [
    n + ' of ' + goal + ' answers fit.',
    p.missing ? p.missing + ' entries need review.' : '',
    p.groups && p.groups > 1
      ? 'Some words share no letters with the other groups.'
      : ready < goal
        ? 'Only ' + ready + ' distinct clues were usable. Add terms or more context.'
        : 'The search stopped before all the words connected. Try another arrangement.',
    'Your saved puzzle is unchanged.',
  ]
    .filter(Boolean)
    .join(' ')
}

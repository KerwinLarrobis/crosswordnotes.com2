import { segments, cleanSource, harvest, genericSubject } from './prose.ts'
import { target, limits } from './contracts.ts'
import { generic, tables } from './table.ts'
import { device, linked } from './editorial.ts'
import { bank, senses } from './bank.ts'
import {
  defaults,
  spell,
  valid,
  type Entry,
  type Options,
  type Page,
  type Puzzle,
  type Evidence,
} from './contracts.ts'
import { leaks, fair } from './quality.ts'
import { fill } from './masks.ts'
export { leaks, fair }
import { layout } from './grid.ts'
export const sample = `The solar system
Orbit: Curved path around a celestial body
Gravity: Attraction between objects with mass
Sun: The star at the center of our solar system
Mars: Home of the volcano Olympus Mons
Venus: Hottest planet in our solar system
Comet: Icy body that can develop a tail
Moon: Earth’s natural satellite
Eclipse: Event in which one celestial body obscures another
Asteroid: Rocky object often found in the main belt
Telescope: Instrument that magnifies distant objects
Galaxy: Vast collection of stars, gas and dust
Mercury: Smallest planet in our solar system
Neptune: Outermost of the eight planets
Jupiter: Largest planet in our solar system`
const pair = /^(.{1,70}?)(?:\s*[:=–—\t]\s*|\s+-\s+|\s+(?:is|are|was|were|means|refers to)\s+)(.+)$/i
const verbs =
  'pulls?|published|has|binds?|leads?|marks?|indicates?|supported|controlled|combines?|imitates?|explains?|serves?|removes?|carries|moves?|absorbs?|uses?|contains?|creates?|stores?|protects?|pumps?|produces?|converts?|transports?|controls?|connects?|provides?|causes?|forms?|measures?|describes?|powers?|releases?|reduces?|increases?|filters?|opened|discovered|invented|wrote|founded|developed|built|led|painted|won|joined|travels?|helps?|supports?|includes?|holds?|keeps?|makes?|drives?|regulates?|allows?|prevents?|requires?|breaks down|breaks?|changes?|pivots?|rotates?|spins?|vibrates?|turns?|splits?|passes|pushes|blocks?|separates?|distributes?|stabilizes?|reflects?|transmits?|emits?|detects?|shapes?|encodes?|replaces?|extends?|captures?|anchors?|selects?|opens?|closes?'
// Require an article-led subject, a verb ending and an overt object phrase.
const regular =
  /^((?:the|an|a) [a-z]{3,}) ([a-z]{3,}(?:ed|es|s)) ((?:the|a|an|[a-z]{3,}ing) [a-z][^.!?]+)$/i
const relation = new RegExp(
  '^((?:(?:the|an|a)\\s+)?[^\\s].{0,64}?)\\s+(' + verbs + ')\\s+(.+)$',
  'i',
)
const clean = (s: string) => s.replace(/^(?:[•*–-]|\d+[.)])\s*/, '').trim()
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export function detect(line: string) {
  const s = clean(line)
  if (!s || /^#|:$/.test(s)) return 'Heading'
  if (/(?:[.!?](?:\[[^\]]{1,18}\])*\s+[A-Z]|\[citation needed\]|\[\d+\]$)/.test(s)) return 'Prose'
  if (/^(it|they|she|he|that|this)\b/i.test(s) && /[.!?]$/.test(s)) return 'Prose'
  if (/^Q:\s/i.test(s)) return 'Definition'
  if (pair.test(s) && !/^The \w+ ate | lent .+ returned /.test(s)) return 'Definition'
  if (
    relation.test(s) ||
    /[.!?]$|\b(lent|ate|returned|did|has|had|can|will|may|must|not)\b/i.test(s)
  )
    return 'Prose'
  if (
    /[,;|]/.test(s) ||
    s.split(/\s+/).every((w) => bank[w.toLowerCase()] || senses[w.toLowerCase()])
  )
    return 'List'
  return 'Uncertain'
}
export function format(text: string) {
  const types = new Set(
    text
      .slice(0, 8000)
      .split('\n')
      .map(detect)
      .filter((s) => !['Heading', 'Uncertain'].includes(s)),
  )
  return types.size > 1
    ? 'Mixed'
    : Array.from(types)[0] || (text.trim().startsWith('#') ? 'Heading' : 'Uncertain')
}
function splitList(s: string) {
  const parts = s
    .split(/[,;|\t]/)
    .map((a) => a.trim())
    .filter(Boolean)
  if (parts.length > 1) return parts
  const tokens = s.split(/\s+/),
    out = []
  for (let i = 0; i < tokens.length;) {
    let n = Math.min(4, tokens.length - i)
    while (
      n > 1 &&
      !bank[
        tokens
          .slice(i, i + n)
          .join(' ')
          .toLowerCase()
      ]
    )
      n--
    out.push(tokens.slice(i, i + n).join(' '))
    i += n
  }
  return out
}
export function extract(pages: Page[], o = defaults) {
  const issues: string[] = [],
    all = new Map<string, Entry>(),
    conflict = new Set<string>()
  const stats = {
    mentions: 0,
    unique: new Set<string>(),
    evidence: new Set<string>(),
    accepted: 0,
    repaired: 0,
    clauses: 0,
  }
  let bonus = 0
  let src: Evidence,
    sequence = 0
  function add(answer: string, defs: string[], kind: Entry['kind'] = 'Notes', sense = '') {
    answer = answer.trim().replace(/^(the|an|a) /i, '')
    if (
      kind === 'Notes' &&
      / (?:slowly|quickly|carefully|gradually|rapidly|frequently|usually)$/i.test(answer)
    )
      answer = answer.replace(/ \w+$/, '')
    const key = spell(answer)
    stats.mentions++
    stats.unique.add(key)
    if (
      !valid(answer) ||
      /^(?:IT|THE|AND|THEY|THAT|THIS|SHE|WHO|ONE|WHAT|THERE|WHICH|THESE|SOME|YOU|THOSE|THEN)$/.test(
        key,
      )
    ) {
      issues.push(answer + ' — invalid answer')
      return
    }
    stats.evidence.add(key)
    const special = kind === 'Dictionary' ? device(key) : undefined
    if (special && o.style !== 'Study' && (special.family !== 'completion' || o.count >= 10))
      defs = [...defs, special.clue]
    const variants = defs.flatMap((d) => {
      const compact = d
        .replace(/ (?:at|in|on) the [\w-]+$/i, '')
        .replace(/\b(from|through|at|on) the [\w-]+ ([\w-]+)$/i, '$1 the $2')
      return compact !== d && compact.split(' ').length >= 5 ? [d, compact] : [d]
    })
    const choices = variants
      .map((c) => cap(c.trim().replace(/\.$/, '')))
      .filter((c) => fair(c, key))
    if (!choices.length) {
      issues.push(answer + ' — needs a clearer definition')
      return
    }
    const old = all.get(key)
    if (old && old.source.label !== src.label && old.choices.includes(choices[0]))
      old.weight += 0.45
    if (old && bonus) {
      if (old.kind === 'Notes' && old.source.quote === src.quote)
        old.choices = [...new Set([...old.choices, ...choices])]
      old.weight += 0.06
      return
    }
    if (old) {
      if (kind === 'Notes' && old.kind === 'Notes' && old.choices[0] !== choices[0]) {
        conflict.add(key)
        issues.push(answer + ' — competing definitions, check source')
        return
      }
      if (old.kind === 'Notes' || kind !== 'Notes') {
        issues.push(answer + ' — duplicate or spelling collision')
        return
      }
    }
    const n = all.size
    const question =
      o.style === 'Study' || o.difficulty === 'Approachable' || (o.style === 'Mixed' && n % 3 === 2)
    const preferred = choices.find((c) => c.endsWith('?') === question)
    const clue =
      (o.difficulty === 'Challenging' || (o.style === 'Crossword' && special)) &&
      kind === 'Dictionary'
        ? choices.at(-1)!
        : preferred || choices[0]
    all.set(key, {
      answer,
      key,
      clue,
      choices: [...new Set(choices)],
      kind,
      sense,
      source: { ...src, id: 's' + ++sequence },
      weight:
        bonus +
        (o.pins.includes(key) ? 100 : 0) +
        (kind === 'Notes' ? 3 : 2) +
        Math.min(0.35, key.length * 0.025) +
        (choices[0].length >= 16 && choices[0].length <= 95 ? 0.22 : 0) +
        1 / (src.paragraph + 1),
    })
  }
  function list(s: string) {
    for (const word of splitList(s)) {
      const k = word.toLowerCase()
      if (Object.hasOwn(senses, k)) {
        const matches = senses[k].filter(([re]) =>
          new RegExp('\\b(' + re + ')', 'i').test(
            o.subject || s.replace(new RegExp('\\b' + k + '\\b', 'ig'), ''),
          ),
        )
        if (matches.length !== 1) {
          issues.push(word + ' — ambiguous, add a subject or definition')
          continue
        }
        add(word, [matches[0][1]], 'Dictionary', matches[0][0])
        continue
      }
      if (Object.hasOwn(bank, k)) add(word, bank[k].split('|'), 'Dictionary')
      else issues.push(word + (valid(word) ? ' — no local definition' : ' — invalid answer'))
    }
  }
  const headers = new Map<string, number>()
  for (const page of pages) {
    const lines = page.text.trim().split('\n')
    for (const h of new Set([lines[0], lines.at(-1)!]))
      if (h.length < 70 && !/[:=.!?]/.test(h)) headers.set(h, (headers.get(h) || 0) + 1)
  }
  pages.forEach((page, p) => {
    let heading = '',
      offset = 0
    const lines = page.text.split('\n')
    let references = false,
      skip = -1
    const table = o.format === 'List' ? tables([]) : tables(lines)
    lines.forEach((raw, i) => {
      const start = offset
      offset += raw.length + 1
      if (i <= skip) return
      if (
        ((i === 0 || i === lines.length - 1) && (headers.get(raw) || 0) > 2) ||
        /^(?:Jump to content|From Wikipedia, the free encyclopedia|Toggle the table of contents|Main menu|Page \d+ of \d+)$/i.test(
          raw.trim(),
        )
      )
        return
      const row = table.get(i)
      if (row === null) return
      let line = row ? row.term + ': ' + row.definition : clean(raw)
      if (
        row &&
        (!row.term || !row.definition || generic.test(row.term) || generic.test(row.definition))
      ) {
        issues.push('Check term and definition columns on line ' + (i + 1))
        return
      }
      if (!row) {
        if (/^(?:#+\s*)?(references|bibliography|external links|sources)\s*:?\s*$/i.test(line)) {
          references = true
          return
        }
        if (
          references &&
          (/^#|^[A-Z][\w ]{1,38}:?$/.test(line) ||
            (!/^(?:\[|\d|https?:|doi|ISBN|\^)/i.test(line) &&
              /[.!?]$/.test(line) &&
              !/(?:\bRetrieved\b|\bISBN\b|https?:|\bdoi:)/i.test(line)))
        )
          references = false
        if (references || /^(?:https?:\/\/|doi:|ISBN |\[\d+\]\s*https?:)/i.test(line)) return
        if (!/^[#•]|[:=\t]|(?:[.!?]|\])$/.test(line) && line.split(' ').length >= 5) {
          let j = i
          while (
            j + 1 < lines.length &&
            /^[a-z]/.test(lines[j + 1]) &&
            !/[:=\t]/.test(lines[j + 1]) &&
            !/[.?!]$/.test(lines[j]) &&
            j - i < 24
          )
            j++
          if (j > i) {
            skip = j
            line = lines
              .slice(i, j + 1)
              .join(' ')
              .replace(/([a-z])- (?=[a-z])/g, '$1')
          }
        }
      }
      if (!line) return
      if (
        !row &&
        /^(?:name|term|word|answer|definition|chapter|unit|lesson|title|date|page|slide|topic|summary|instructions?)\s*[:=]/i.test(
          line,
        )
      ) {
        issues.push('Skipped label on line ' + (i + 1))
        return
      }
      if (line.length > limits.line) {
        issues.push('Split long line ' + (i + 1) + ' into shorter paragraphs')
        return
      }
      const flash = /^Q:\s*(.+)$/i.exec(line),
        response = /^A:\s*(.+)$/i.exec(lines[i + 1] || '')
      if (flash && response) line = response[1] + ': ' + flash[1]
      else if (/^A:/i.test(line) && /^Q:/i.test(lines[i - 1] || '')) return
      const original = line
      line = cleanSource(line)
      const type = detect(line)
      if (
        o.format !== 'List' &&
        (type === 'Heading' ||
          (type === 'Uncertain' &&
            lines[i + 1] &&
            detect(lines[i + 1]) === 'Definition' &&
            line.length < 55 &&
            !bank[line.toLowerCase()]))
      ) {
        heading = line.replace(/^#+\s*|:$/g, '')
        return
      }
      const quote =
        skip > i
          ? lines.slice(i, skip + 1).join('\n')
          : flash && response
            ? raw + '\n' + lines[i + 1]
            : row
              ? lines.slice(i, row.end + 1).join('\n')
              : raw
      src = {
        id: '',
        label: [page.label || 'Section ' + (p + 1), heading].filter(Boolean).join(' · '),
        paragraph: i + 1,
        start,
        end: start + quote.length,
        quote,
      }
      if (/ignore (previous|all|the)|system prompt|<script|instructions?:/i.test(line)) {
        issues.push('Skipped instruction-like text on line ' + (i + 1))
        return
      }
      const pieces = segments(original)
      stats.clauses += pieces.length
      const prose =
        !row &&
        !flash &&
        o.format !== 'List' &&
        !/ lent .+ returned /.test(line) &&
        ((pieces.length >= 2 &&
          !(
            pieces.length <= 4 &&
            pieces.some((p) => relation.test(p.text)) &&
            pieces.every(
              (p) => pair.test(p.text) || (relation.test(p.text) && p.text.split(' ').length <= 8),
            )
          )) ||
          (pieces.length === 1 && type === 'Prose' && line.split(/\s+/).length >= 10) ||
          /\b(?:created|invented|designed) by\b|^(?:Today|Yesterday|Tomorrow|Now|Recently|Currently), /i.test(
            line,
          ))
      if (prose) {
        const before = stats.mentions
        for (const piece of pieces) {
          const direct = raw.indexOf(original),
            offset = direct >= 0 ? start + direct + piece.start : start
          src = {
            ...src,
            quote: direct >= 0 ? original.slice(piece.start, piece.end) : quote,
            start: offset,
            end: direct >= 0 ? start + direct + piece.end : start + quote.length,
          }
          const prior = stats.mentions
          harvest(piece.text, (a, defs, weight) => {
            bonus = 0.6 + weight
            add(a, defs)
            bonus = 0
          })
          if (
            stats.mentions === prior &&
            piece.text.length < 80 &&
            !/\b(?:not|never|but|and|or|may|might)\b/i.test(piece.text)
          ) {
            const fallback = regular.exec(piece.text)
            if (fallback && !genericSubject(fallback[1]))
              add(fallback[1], [fallback[2] + ' ' + fallback[3]])
          }
        }
        if (stats.mentions > before) return
        if (
          pieces.length > 1 ||
          line.length > 110 ||
          /^(?:Today|Yesterday|Tomorrow|Now|Recently|Currently), /i.test(line)
        ) {
          issues.push('No concise relationship on line ' + (i + 1))
          return
        }
      }
      if (o.format === 'List' || (o.format === 'Auto' && ['List', 'Uncertain'].includes(type))) {
        if (
          o.format === 'Auto' &&
          type === 'Uncertain' &&
          line.split(' ').length > 9 &&
          line
            .split(/\s+/)
            .filter(
              (w) => Object.hasOwn(bank, w.toLowerCase()) || Object.hasOwn(senses, w.toLowerCase()),
            ).length <
            line.split(/\s+/).length * 0.8
        ) {
          issues.push('Unclear phrase on line ' + (i + 1))
          return
        }
        list(line)
        return
      }
      const loan = line.match(
        /^([A-Z]\w*) lent ([A-Z]\w*) (an? [\w -]+)\. (?:He|She|They|\2) returned it on (\w+)\.?$/,
      )
      if (loan) {
        const [, a, b, obj, day] = loan
        add(a, ['Who lent ' + obj + ' to ' + b + '?', 'Who was the lender?'])
        add(b, ['Who borrowed ' + obj + ' from ' + a + '?', 'Who was the borrower?'])
        add(obj, ['What did ' + b + ' return?', 'Item returned to the lender'])
        add(day, [
          'When did ' + b + ' return the ' + obj.replace(/^an? /, '') + '?',
          'On which day was the loan returned?',
        ])
        return
      }
      for (const sentence of line.split(
        /(?<!\b(?:[A-Z]|Dr|Mr|Mrs|Prof|St|Ms)\.)(?<=[.?!])\s+(?=[A-Z])/,
      )) {
        const s = sentence.replace(/\.$/, '')
        const qualifier =
          /^(.{3,45}?) (does not|do not|did not|may|can|cannot|must|will|never) ([a-z]+ .+)$/i.exec(
            s,
          )
        if (qualifier && !pair.test(s)) {
          if (
            /not|never/i.test(qualifier[2]) &&
            !/\b(?:but|unlike|whereas|instead)\b/i.test(qualifier[3])
          )
            issues.push(qualifier[1] + ' — add a positive distinguishing fact')
          else add(qualifier[1], ['What ' + qualifier[2] + ' ' + qualifier[3] + '?'])
          continue
        }
        const ate = s.match(/^The (\w+) ate the (\w+)$/i)
        if (ate) {
          add(ate[1], ['Which animal ate the ' + ate[2] + '?'])
          add(ate[2], ['What did the ' + ate[1] + ' eat?'])
          continue
        }
        const m = s.match(pair)
        if (m && /^(?:not |never )/i.test(m[2])) {
          issues.push(m[1] + ' — negative definition omitted')
          continue
        }
        if (m) {
          const [, term, d] = m
          if (
            generic.test(d) ||
            (!row && d.includes(';') && d.split(';').some((f) => f.trim().split(/\s+/).length < 3))
          ) {
            issues.push(term + ' — unclear definition on line ' + (i + 1))
            continue
          }
          const q = s.slice(term.length).match(/^\s(is|was|are|were)\s/i)
          if (/^(?:he|she|it|they|we|this|these|those)$/i.test(term)) {
            issues.push('Unclear subject on line ' + (i + 1))
            continue
          }
          const alt = q
            ? 'What ' + q[1].toLowerCase() + ' ' + d + '?'
            : /^(a |an |the )/i.test(d)
              ? 'What is ' + d[0].toLowerCase() + d.slice(1) + '?'
              : ''
          const definition = d.replace(/^[Tt]he (?=[a-z])/, '')
          const alternate = /^(\w+) (that|which) (.+)$/i.exec(definition)
          const prompt = alternate
            ? 'Which ' + alternate[1].toLowerCase() + ' ' + alternate[3] + '?'
            : ''
          add(
            term,
            [definition, prompt, ...(o.style === 'Study' || q ? [alt] : [])].filter(Boolean),
          )
          continue
        }
        const known = s.match(relation)
        const r = known ?? s.match(regular)
        if (r) {
          const [, term, verb, obj] = r,
            action = verb + ' ' + obj
          const who =
            /^(published|discovered|invented|wrote|founded|painted|led|won|developed)$/i.test(verb)
          const ordered = /^serves (\w+)s in (?:arrival )?order$/i.exec(action)
          const special = ordered
            ? ['Structure that serves the earliest ' + ordered[1] + ' first']
            : []
          add(
            term,
            known ? [...special, (who ? 'Who ' : 'What ') + action + '?', action] : [action],
          )
          continue
        }
        issues.push('No supported claim · ' + src.label + ', line ' + (i + 1))
      }
    })
  })
  stats.accepted = all.size - conflict.size
  const letters = new Map<string, number>()
  for (const k of all.keys()) for (const c of new Set(k)) letters.set(c, (letters.get(c) || 0) + 1)
  const sections = new Map<string, number>()
  // Favor an explicit heading once, independent of how often it repeats.
  const headings = pages
    .flatMap((page) => page.text.split(/\r?\n/).filter((s) => /^#{1,4} /.test(s)))
    .map(spell)
  const headingTerms = new Set(headings)
  const sorted = [...all.values()]
    .filter((e) => !conflict.has(e.key))
    .map((e) => {
      const section = e.source.label + '#' + e.source.paragraph
      const depth = sections.get(section) || 0
      sections.set(section, depth + 1)
      return {
        ...e,
        weight:
          e.weight +
          (headingTerms.has(e.key) ? 0.8 : 0) +
          0.8 / (1 + depth) +
          [...new Set(e.key)].reduce(
            (s, c) => s + Math.min(1, (letters.get(c) || 0) / Math.max(1, all.size)),
            0,
          ) *
            0.045,
      }
    })
    .sort((a, b) => b.weight - a.weight)
  const canonical = (text: string) =>
    text
      .toLowerCase()
      .replace(/^(?:what (?:is|are) |which )?(?:the |an? )?/, '')
      .replace(/[^a-z0-9]/g, '')
  const counts = new Map<string, number>()
  for (const e of sorted) {
    for (const c of new Set(e.choices.map(canonical))) counts.set(c, (counts.get(c) || 0) + 1)
  }
  const pool: Entry[] = [],
    cards: Entry[] = []
  for (const e of sorted) {
    if (
      e.kind === 'Notes' &&
      /^[A-Z][a-z]+$/.test(e.answer) &&
      pool.some(
        (w) =>
          w.answer.endsWith(' ' + e.answer) &&
          /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(w.answer) &&
          /^Who /.test(w.clue),
      )
    ) {
      cards.push(e)
      issues.push(e.answer + ' — possible short name')
      continue
    }
    if (pool.length >= Math.max(64, Math.min(160, target(o.count) * 2))) {
      cards.push(e)
      issues.push(e.answer + ' — reserve limit')
      continue
    }
    const choices = [e.clue, ...e.choices]
      .filter((c) => counts.get(canonical(c)) === 1)
      .filter((c) => !pool.some((a) => leaks(c, a.key) || canonical(a.clue) === canonical(c)))
    const changes = pool.map((a) =>
      leaks(a.clue, e.key)
        ? a.choices.find(
            (c) =>
              counts.get(canonical(c)) === 1 &&
              !leaks(c, e.key) &&
              !pool.some((b) => leaks(c, b.key) || canonical(b.clue) === canonical(c)) &&
              canonical(c) !== canonical(choices[0] || ''),
          )
        : a.clue,
    )
    if (
      !choices.length ||
      changes.includes(undefined) ||
      new Set(changes.map((c) => canonical(c || ''))).size !== changes.length
    ) {
      cards.push(e)
      issues.push(e.answer + ' — ' + 'clue conflict')
      continue
    }
    changes.forEach((c, i) => {
      if (pool[i].clue !== c) stats.repaired++
      pool[i].clue = c!
    })
    if (choices[0] !== e.clue) stats.repaired++
    pool.push({ ...e, clue: choices[0] })
  }
  return {
    pool,
    cards,
    issues: [...new Set(issues)],
    stats: { ...stats, unique: stats.unique.size, evidence: stats.evidence.size },
  }
}
export function generate(
  pages: Page[],
  o: Options = defaults,
  stage?: (s: string) => void,
): Puzzle {
  if (!pages.length || pages.reduce((a, b) => a + b.text.length, 0) > limits.characters)
    throw Error('Choose up to 80,000 characters.')
  stage?.('Checking clues')
  const { pool, cards, issues } = extract(pages, o)
  stage?.('Fitting words')
  const mini = o.size ? fill(pool, o.extras, o.size) : null
  if (o.size && !mini)
    issues.push('No fair Mini fit the time limit and 20% source minimum. Used Study rules.')
  const limit = target(o.count)
  let runs = mini ?? layout(pool, limit, 7, 20, 650)
  if (o.style === 'Crossword') runs = linked(runs)
  if (runs.length < 10)
    runs = runs.map((r) => (r.clue.includes('___') ? { ...r, clue: r.choices[0] } : r))
  for (const k of o.pins)
    if (!runs.some((r) => r.key === k))
      issues.push(k + ' — pinned word could not fit with these clues')
  return {
    version: 2,
    mini: !!mini,
    target: mini ? 0 : limit,
    eligible: pool.length,
    runs,
    issues,
    cards: [...cards, ...pool.filter((e) => !runs.some((r) => r.key === e.key))],
  }
}

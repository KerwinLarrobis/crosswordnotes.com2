import { limits, spell, valid, type Options } from './contracts.ts'
import { tables } from './table.ts'
import { bank, senses } from './bank.ts'
export const modes = { Auto: 'Detect', Notes: 'Notes', List: 'Word list', Pairs: 'Words + clues' }
export type Mode = Options['format']
export type Term = { answer: string; clue: string; line: number; raw: string; problem?: string }
const prefix = /^\s*(?:[•*–-]|\d+[.)])\s+/
const known = (s: string) =>
  Object.hasOwn(bank, s.toLowerCase()) || Object.hasOwn(senses, s.toLowerCase())
const phrase = /^(?:[A-Z][\w'-]*\s+){1,3}[A-Z][\w'-]*$/
function words(s: string, count: number, explicit: boolean) {
  const parts = s
    .split(/[,;\t|]+/)
    .map((w) => w.trim().replace(prefix, ''))
    .filter(Boolean)
  if (parts.length !== 1) return parts
  const tokens = s.split(/\s+/)
  if (
    known(s) ||
    (phrase.test(s) &&
      tokens.length !== count &&
      tokens.length <= 3 &&
      !tokens.every((t) => t === t.toUpperCase())) ||
    (tokens.length < 3 && !tokens.every(known))
  )
    return [s]
  if (
    tokens.length >= 5 ||
    (tokens.length >= 3 &&
      tokens.every((w) => /^[a-z]+$/.test(w)) &&
      !sentence.test(s) &&
      (explicit || !/\b(?:of|in|by|to|on|as|at)\b/i.test(s))) ||
    tokens.length === count ||
    tokens.every(known) ||
    (explicit && tokens.length > 3)
  )
    return tokens
  return [s]
}
const sentence =
  /(?:[.?!](?:\[[^\]]+\])*$|\b(?:is|are|was|were|became|has|have|and|but|which|who|that|from|the|with|its|into|this|their|during|had|can|will|been|would|they|when|then|an|for)\s)/i
const pair = /^(.{1,75}?)(?:\s*[:=—–]\s*|\s+-\s+)(.*)$/
export function analyze(text: string, mode: Mode = 'Auto', count = 20) {
  const lines = text
      .slice(0, limits.characters)
      .normalize('NFC')
      .replace(/[，、]/g, ',')
      .replace(/；/g, ';')
      .replace(/\u00a0/g, ' ')
      .split(/\r\n?|\n/),
    table = tables(lines)
  const terms: Term[] = [],
    notes: string[] = [],
    flags: string[] = []
  let pairs = 0,
    listed = 0,
    prose = 0,
    skip = -1
  const cols = lines.filter((l) => /^[^\t|]+[\t|][^\t|]+$/.test(l))
  const columnPairs =
    cols.length >= 2 &&
    cols.filter((l) => l.split(/[\t|]/)[1]?.trim().includes(' ')).length >= cols.length / 2
  function add(answer: string, clue: string, i: number, asPair: boolean) {
    terms.push({ answer: answer.trim(), clue: clue.trim(), line: i + 1, raw: lines[i] })
    if (asPair && !clue.trim()) flags.push('Line ' + (i + 1) + ' · Missing clue')
    if (asPair) pairs++
    else listed++
  }
  const context = lines.some((l) => l.length > 55 && sentence.test(l) && !pair.test(l))
  for (const [i, raw] of lines.entries()) {
    if (i <= skip) continue
    const s = raw.trim().replace(prefix, '')
    if (
      !s ||
      /^#|^\[?edit\]?$|^(?:Jump to content|From Wikipedia, the free encyclopedia|Toggle the table of contents)$/i.test(
        s,
      )
    ) {
      notes.push(raw)
      continue
    }
    // An isolated section label before prose is not an unanswered flashcard.
    if (
      mode === 'Auto' &&
      context &&
      /^[^:]{1,55}:$/.test(s) &&
      sentence.test(lines[i + 1] || '')
    ) {
      notes.push('# ' + s.slice(0, -1))
      continue
    }
    const row = table.get(i)
    const flash = /^Q:\s*(.+)/i.exec(s),
      response = /^A:\s*(.+)/i.exec(lines[i + 1] || '')
    const m =
      s.match(pair) ??
      (columnPairs || mode === 'Pairs' || /^[^\t]+\t[^\t]+ +\w[^\t]*$/.test(s)
        ? s.match(/^([^\t|]+)[\t|](.*)$/)
        : null)
    const looksPair =
      !!m &&
      !/^https?:|^\[\d+\]|^doi:|^isbn /i.test(s) &&
      (mode === 'Pairs' || !/[.!?]\s+[A-Z]/.test(s)) &&
      m[1].split(' ').length <= 6
    if (mode !== 'List' && mode !== 'Notes') {
      if (row === null) continue
      if (row) {
        add(row.term, row.definition, i, true)
        skip = row.end
        continue
      }
      if (flash && response) {
        add(response[1], flash[1], i, true)
        skip = i + 1
        continue
      }
      if (looksPair && m) {
        add(m[1], m[2], i, true)
        continue
      }
    }
    const separatedPhrase =
      !/[,;\t|]/.test(s) &&
      s.includes(' ') &&
      lines.length > 1 &&
      s.split(/\s+/).length <= 4 &&
      valid(s)
    const bits = separatedPhrase ? [s] : words(s, count, mode === 'List')
    const heading =
      !prefix.test(raw) &&
      i + 1 < lines.length &&
      pair.test(lines[i + 1]) &&
      s.includes(' ') &&
      !/[.!?]$/.test(s) &&
      !known(s)
    if (mode === 'Auto' && heading) {
      notes.push('# ' + s)
      continue
    }
    const isNotes =
      /[.!?](?:\[[^\]]+\])*$/.test(s) ||
      (sentence.test(s) &&
        !known(s) &&
        (!phrase.test(s) || s.split(' ').length > 4) &&
        !(/[,;\t]/.test(s) && bits.every((w) => valid(w) && w.split(' ').length <= 2))) ||
      bits.some((w) => w.split(/\s+/).length > 5) ||
      (context &&
        bits.length === 1 &&
        !prefix.test(raw) &&
        !known(s) &&
        ![lines[i - 1], lines[i + 1]].some((l) => l && /^[\p{L}-]{3,22}$/u.test(l.trim())))
    if (mode === 'Notes' || (mode === 'Auto' && (isNotes || s.endsWith(':')))) {
      notes.push(raw)
      if (isNotes) prose++
      continue
    }
    if (mode === 'Pairs') {
      add(s, '', i, true)
      continue
    }
    for (const w of bits) add(w, '', i, false)
  }
  const seen = new Map<string, Term>()
  for (const t of terms) {
    const key = spell(t.answer),
      old = seen.get(key)
    if (!valid(t.answer)) t.problem = 'Use 3–22 grid letters'
    else if (old) {
      t.problem =
        t.clue && old.clue && t.clue !== old.clue ? 'Conflicting clues' : 'Duplicate answer'
      if (t.problem === 'Conflicting clues') old.problem = t.problem
    } else seen.set(key, t)
    if (t.problem) flags.push('Line ' + t.line + ' · ' + t.problem)
  }
  const kind: Mode =
    prose || (pairs && listed) ? (terms.length ? 'Auto' : 'Notes') : pairs ? 'Pairs' : 'List'
  const summary = !text.trim()
    ? ''
    : kind === 'Auto'
      ? 'Mixed notes and vocabulary'
      : kind === 'Notes'
        ? 'Study notes'
        : seen.size + (pairs ? ' terms and clues' : ' vocabulary words')
  return {
    terms,
    notes: notes.join('\n'),
    kind,
    summary,
    flags,
    total: seen.size,
    explicit: !!terms.length && !prose,
  }
}

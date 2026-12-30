// Only infer a column mapping from an explicit header. Preserve original offsets
// in the caller. Empty term cells may continue the preceding definition.
const role = /^(?:term|concept|name|answer|word|item)$/i
const description = /^(?:definition|description|meaning|explanation|clue)$/i
export const generic =
  /^(?:(?:key|important|main|primary|related|notable) )?(?:associations?|relationships?|terms?|definitions?|descriptions?|headings?|examples?|concepts?|notes?|details?|meaning|category|names?|clues?|answers?|information)[.:]?$/i
// Parse a single physical CSV row. Fail closed on an unclosed quoted field.
function csvRow(s: string) {
  const cells: string[] = []
  let quoted = false,
    value = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') {
      if (quoted && s[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = !quoted
    } else if (s[i] === ',' && !quoted) {
      cells.push(value.trim())
      value = ''
    } else value += s[i]
  }
  return quoted ? [] : [...cells, value.trim()]
}
export function tables(lines: string[]) {
  const rows = new Map<number, { term: string; definition: string; end: number } | null>()
  let map: { separator: string; term: number; definition: number; width: number } | undefined
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const sep = ['\t', '|', ';', ','].find((s) => raw.includes(s))
    if (!sep) {
      map = undefined
      continue
    }
    if (sep === ',' && !map && !/\b(?:term|concept|name|answer|word|item)\b/i.test(raw)) continue
    const split = (s: string) =>
      sep === ','
        ? csvRow(s)
        : s
            .replace(/^\s*\|/, '')
            .replace(/\|\s*$/, '')
            .split(sep)
            .map((x) => x.trim())
    const cells = split(raw),
      term = cells.findIndex((c) => role.test(c)),
      definition = cells.findIndex((c) => description.test(c))
    if (
      term >= 0 &&
      (definition >= 0 || (sep !== ',' && cells.some((c) => generic.test(c) && !role.test(c))))
    ) {
      map = { separator: sep, term, definition, width: cells.length }
      rows.set(i, null)
      continue
    }
    if (!map || map.separator !== sep) continue
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
      rows.set(i, null)
      continue
    }
    const row = {
      term: cells[map.term] || '',
      definition: cells.length === map.width ? cells[map.definition] || '' : '',
      end: i,
    }
    rows.set(i, row)
    while (row.definition && lines[i + 1]?.includes(sep)) {
      const continuation = split(lines[i + 1])
      if (
        continuation.length !== map.width ||
        continuation[map.term] ||
        !continuation[map.definition] ||
        continuation.some((v, j) => j !== map!.definition && v)
      )
        break
      row.definition += ' ' + continuation[map.definition]
      rows.set(++i, null)
      row.end = i
    }
  }
  return rows
}

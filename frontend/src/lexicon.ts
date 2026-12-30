import { bank, senses } from './bank.ts'
import { fair } from './quality.ts'
import { spell } from './contracts.ts'
export type Lexicon = Record<string, string[]>
let cache: Promise<Lexicon> | undefined
export function dictionary() {
  return (cache ??= fetch('/lex/wn30.bin')
    .then(async (response) => {
      if (!response.ok || !response.body) throw Error('Local dictionary unavailable')
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
      return JSON.parse(await new Response(stream).text()) as Lexicon
    })
    .catch(() => {
      cache = undefined
      throw Error('Could not open the local dictionary. Retry or supply clues in Words + clues.')
    }))
}
const own = <T>(map: Record<string, T>, k: string) => (Object.hasOwn(map, k) ? map[k] : undefined)
export function contextWords(context: string) {
  return new Set(
    context
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 4),
  )
}
export function clues(
  answer: string,
  context: string,
  lex: Lexicon,
  related = contextWords(context),
) {
  const term = answer.toLowerCase(),
    key = spell(answer)
  const options = own(senses, term) || []
  const selected = options.filter(([tags]) => new RegExp(tags, 'i').test(context))
  const alternatives = own(lex, term) || []
  const supplied = own(bank, term)?.split('|') || []
  // Only fall back to attested singular nouns when the plural has no entry of its own.
  if (
    !alternatives.length &&
    !options.length &&
    !supplied.length &&
    /^[a-z]{3,}s$/.test(term) &&
    !/(ss|us|is)$/.test(term)
  ) {
    const stem = term.replace(/ies$/, 'y').replace(/(ch|sh|x|ss)es$/, '$1')
    const noun = stem === term ? term.slice(0, -1) : stem
    const gloss = own(bank, noun)?.split('|')[0] ?? own(lex, noun)?.[0]
    if (gloss && !/^(?:to |used |having )/i.test(gloss)) {
      const clue = gloss.replace(/^./, (c) => c.toUpperCase()) + ' (plural)'
      if (fair(clue, key) && fair(gloss, spell(noun)) && clue.length <= 135) return [clue]
    }
  }
  const lengthPenalty = (s: string) =>
    Number(
      s.length > 75 &&
        !s.includes(' and is ') &&
        alternatives.some((d) => d.length >= 24 && d.length <= 75 && /^(?:an? |the )/.test(d)),
    )
  const score = (s: string) => s.split(' ').filter((w) => related.has(w.toLowerCase())).length
  // Keep the context-selected reading when a secondary definition would change the sense.
  const defs = [...alternatives].sort(
    (a, b) =>
      score(b) - score(a) ||
      Number(/^a native or (?:inhabitant|resident) of /i.test(a)) -
        Number(/^a native or (?:inhabitant|resident) of /i.test(b)) ||
      Number(a.length < 12) - Number(b.length < 12) ||
      lengthPenalty(a) - lengthPenalty(b),
  )
  const concise = defs.flatMap((d) => {
    const purpose = d.match(/\band is (\w+ed|built|made) (.{8,56} to .{4,44})$/)
    const ability = d.match(/\bthat (can [^,;]{15,70})$/)
    const variants = [d]
    if (purpose && d.length > 75) variants.unshift(purpose[1] + ' ' + purpose[2])
    if (ability) variants.push(ability[1])
    return variants
  })
  const all = selected.length
    ? selected.map((v) => v[1])
    : [...supplied, ...options.map((v) => v[1]), ...concise]
  return [
    ...new Set(
      all
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
        .filter(
          (s) =>
            fair(s, key) &&
            s.length <= 135 &&
            !/\b(?:offensive term|vulgar|derogatory|disparaging|[a-z]+ or)\s*$/i.test(s),
        ),
    ),
  ]
}

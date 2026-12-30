import { generate, extract, leaks } from '../src/engine.ts'
import { defaults, path } from '../src/contracts.ts'
import { cleanSource } from '../src/prose.ts'
import { layout } from '../src/grid.ts'
import { writeFileSync } from 'node:fs'
const notes =
  'An orbit is the curved path of a satellite in the sky.[1] Gravity is the attraction between masses. The Moon is Earth’s natural satellite. A comet is an icy body with a visible tail. A crater is a bowl-shaped hollow. Mars is the fourth planet from the Sun. A star is a glowing ball of gas. The sky is the expanse above the horizon. A meteor is a streak of light in the atmosphere.\nNebula: Important association'
const pages = [{ text: notes, label: 'Practice' }],
  count = 9
const start = performance.now()
const p = generate(pages, { ...defaults, count })
const elapsed = +(performance.now() - start).toFixed(2)
const { pool, issues, stats } = extract(pages)
const first = layout(pool, count, 7, 1)
function measure(rs: typeof first) {
  const a = rs.flatMap(path)
  return a.length - new Set(a).size
}
const trace = pool.map((e) => ({
  key: e.key,
  raw: e.source.quote!,
  clean: cleanSource(e.source.quote!),
  clue: e.clue,
  conflict: e.choices.find((c) => pool.some((w) => leaks(c, w.key))) || '',
}))
console.log(trace, stats, issues, measure(first), measure(p.runs))
writeFileSync(
  'src/example.ts',
  '// Generated with node bench/example.ts\nimport type {Puzzle} from "./contracts.ts"\nexport const example=' +
    JSON.stringify({
      trace,
      stats,
      issues,
      elapsed,
      chars: notes.length,
      initial: measure(first),
      final: measure(p.runs),
    }) +
    '\nexport const puzzle:Puzzle=' +
    JSON.stringify(p) +
    '\nexport const attempt:Puzzle=' +
    JSON.stringify({ ...p, runs: first }) +
    '\n',
)

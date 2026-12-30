import { bank } from './bank.ts'
import { path, type Puzzle, type Run } from './contracts.ts'
import { number } from './grid.ts'
import { verify } from './validate.ts'
const words = ['day', 'page', 'waves', 'acid', 'red', 'war', 'pace', 'david', 'aged', 'yes']
export const demo: Puzzle = {
  version: 2,
  mini: true,
  cards: [],
  issues: [],
  runs: number(
    words.map((answer, i) => {
      const j = i % 5,
        a = Math.max(0, 2 - j),
        choices = bank[answer].split('|')
      return {
        answer,
        key: answer.toUpperCase(),
        choices,
        clue: choices[0],
        kind: 'Extra',
        weight: 1,
        sense: '',
        source: { id: 'm' + i, label: 'Original Mini', paragraph: 0, start: 0, end: 0 },
        x: i < 5 ? a : j,
        y: i < 5 ? j : a,
        d: i < 5 ? 0 : 1,
        n: 0,
      } as Run
    }),
  ),
}
if (!verify(demo.runs, true)) throw Error('Invalid Mini')
export const starters = Object.fromEntries(
  demo.runs
    .filter((r) => ['WAVES', 'RED', 'AGED'].includes(r.key))
    .flatMap((r) => path(r).map((p, i) => [p, r.key[i]])),
)

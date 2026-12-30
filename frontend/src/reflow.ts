import { type Puzzle, type Entry, valid, spell } from './contracts.ts'
import { fair, leaks } from './quality.ts'
import { layout } from './grid.ts'
import { verify } from './validate.ts'

// Rebuild from the current entries so a saved puzzle does not require the original file.
export function reflow(
  p: Puzzle,
  oldKey: string,
  answer: string,
  clue: string,
  pins: string[],
): Puzzle {
  const key = spell(answer)
  if (p.mini || !valid(answer) || !p.runs.some((r) => r.key === oldKey))
    throw Error('Edit a Study grid with a supported answer.')
  if ([...p.runs, ...p.cards].some((r) => r.key === key && r.key !== oldKey))
    throw Error('That spelling is already in the puzzle.')
  const entries: Entry[] = p.runs.map((r) => {
    const weight = r.key === oldKey || pins.includes(r.key) ? 100 : Math.min(r.weight, 8)
    if (r.key === oldKey)
      return {
        answer,
        key,
        clue,
        choices: [clue],
        weight,
        kind: 'Edited',
        sense: '',
        source: { id: r.source.id, label: 'Your edit', paragraph: 0, start: 0, end: 0 },
      }
    const next = r.link ? r.choices[0] : r.clue
    return {
      answer: r.answer,
      key: r.key,
      clue: next,
      choices: r.choices,
      source: r.source,
      kind: r.kind,
      sense: r.sense,
      weight,
    }
  })
  if (
    entries.some(
      (e) =>
        !fair(e.clue, e.key) ||
        entries.some(
          (t) => leaks(e.clue, t.key) || (t !== e && t.clue.toLowerCase() === e.clue.toLowerCase()),
        ),
    )
  )
    throw Error('A clue would give away an answer or lose its reference. Adjust the clue first.')
  const runs = layout(entries, entries.length)
  if (!verify(runs) || !runs.some((r) => r.key === key))
    throw Error('The new answer could not cross the other words. Your puzzle has not changed.')
  const unplaced = entries.filter((e) => !runs.some((r) => r.key === e.key))
  return {
    ...p,
    runs,
    cards: [...unplaced, ...p.cards],
    issues: [...p.issues, ...unplaced.map((e) => e.answer + ' — left out after editing')],
  }
}

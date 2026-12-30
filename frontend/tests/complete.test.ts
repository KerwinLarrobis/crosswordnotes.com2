import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { generate, extract, leaks } from '../src/engine.ts'
import { verify } from '../src/validate.ts'
import { example, puzzle, attempt } from '../src/example.ts'
import { cleanSource, segments } from '../src/prose.ts'
import { act, result, start, done } from '../src/play.ts'
import { cells, path, target } from '../src/contracts.ts'
import { accept, portable } from '../src/storage.ts'
const notes = (text: string) => [{ text, label: 'Notes' }]
for (const fixture of ['film', 'glossary']) {
  test(fixture + ' has twenty connected, cited answers', () => {
    const text = fs
      .readFileSync('tests/fixtures/' + fixture + '.txt', 'utf8')
      .trim()
      .replaceAll('\r', '')
    const p = generate(notes(text))
    assert.equal(p.runs.length, 20)
    assert(verify(p.runs))
    for (const { source, clue } of p.runs) {
      assert.equal(text.slice(source.start, source.end), source.quote)
      assert(!/\[|\]/.test(clue))
      assert(!p.runs.some((w) => leaks(clue, w.key)))
    }
  })
}
test('recorded repair and alternative arrangement', () => {
  const orbit = example.trace.find((t) => t.key === 'ORBIT')!
  assert(leaks(orbit.conflict, 'SKY'))
  assert(!leaks(orbit.clue, 'SKY'))
  assert(puzzle.runs.length >= attempt.runs.length && example.final > example.initial)
  assert.equal(
    example.final,
    puzzle.runs.flatMap(path).length - Object.keys(cells(puzzle.runs)).length,
  )
  assert.equal(accept(portable(puzzle, 'Orbit notes')).title, 'Orbit notes')
})
test('citations and original dates, successive sections', () => {
  assert.equal(cleanSource('Fact.[3][a][citation needed] [2012] [local]'), 'Fact. [2012] [local]')
  assert.equal(segments('Dr. S. Finch built the observatory.[3]It opened in 1920.').length, 2)
  const { pool } = extract(
    notes('References\n[2] https://example.org\n# Geography\nDelta: Deposit at a river mouth'),
  )
  assert.deepEqual(
    pool.map((e) => e.key),
    ['DELTA'],
  )
  assert.deepEqual([0, 'Auto', undefined, 101, 2, 12, 20].map(target), [20, 20, 20, 20, 2, 12, 20])
})
test('scoped feedback, assistance and undo', () => {
  const g = start(puzzle, 'Practice'),
    r = puzzle.runs[0],
    ps = path(r)
  assert.equal(result(g, 'check letter'), 'Enter a letter first')
  assert.equal(act(g, 'check puzzle'), g)
  const typed = act(act(g, r.key[0]), 'Z')
  const wrong = act(typed, 'check word')
  assert.deepEqual(typed.values, wrong.values)
  assert.equal(Object.keys(wrong.wrong).length, 1)
  assert.match(result(wrong, 'check puzzle'), /1 incorrect/)
  const corrected = act({ ...wrong, pos: 1 }, r.key[1])
  assert(!corrected.wrong[ps[1]])
  for (const s of ['word', 'letter', 'puzzle']) {
    const filled = act(wrong, 'reveal ' + s)
    assert.equal(filled.marks[ps[0]], '')
    assert.equal(act(filled, 'reveal ' + s), filled)
    assert.equal(done(filled), s === 'puzzle')
    const undone = act(filled, 'undo')
    assert.deepEqual(undone.values, wrong.values)
    assert.deepEqual(undone.help, filled.help)
  }
  assert(
    !done({
      ...g,
      values: Object.fromEntries(Object.keys(cells(puzzle.runs)).map((k) => [k, 'Z'])),
    }),
  )
})

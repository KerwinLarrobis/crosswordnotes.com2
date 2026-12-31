import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { readFile } from '../src/files.ts'
import { demo } from '../src/mini.ts'
import { start, settings } from '../src/play.ts'
import { portable, readPuzzle, restore, save } from '../src/storage.ts'

test('document readers enforce format, structure and section limits without quoting input', async () => {
  const word = (xml: string) =>
    new File([Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }))], 'sample.docx')
  const sample = '<w:document xmlns:w="sample"><w:p><w:t>Science &amp; art</w:t></w:p></w:document>'
  assert.equal((await readFile(word(sample)))[0].text.trim(), 'Science & art')
  for (const file of [
    word('<other>private notes</other>'),
    word('<document>private notes'),
    word('<!DOCTYPE document>' + sample),
    word('<document>' + '<p>'.repeat(81) + 'private notes' + '</p>'.repeat(81) + '</document>'),
    new File(['private notes'], 'notes.pdf'),
    new File(['section\f'.repeat(81)], 'notes.txt'),
    new File(['x'.repeat(500001)], 'notes.txt'),
    new File([new Uint8Array([255])], 'notes.txt'),
  ])
    await assert.rejects(readFile(file), (e: Error) => !e.message.includes('private notes'))
})
test('portable puzzles discard application state and require bounded valid JSON', async () => {
  const open = (obj: unknown) => readPuzzle(new File([JSON.stringify(obj)], 'puzzle.json'))
  const puzzle = portable(demo, 'Study')
  const clean = await open({ ...puzzle, progress: 'private', cards: [{}] })
  assert.deepEqual(clean, puzzle)
  for (const bad of [
    { version: 1 },
    { title: 42 },
    { runs: [null] },
    { runs: [...puzzle.runs, puzzle.runs[0]] },
    { extra: Array.from({ length: 20 }).reduce<unknown>((a) => [a], 0) },
  ])
    await assert.rejects(open({ ...puzzle, ...bad }))
})
test('saved collections require valid member boards, history and selected index', () => {
  let value = ''
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      setItem(_: string, v: string) {
        value = v
      },
      getItem() {
        return value
      },
      removeItem() {
        value = ''
      },
    },
  })
  try {
    const g = start(demo, 'Study')
    save(g, settings, false, [g, g], 0)
    const original = value
    assert.equal(restore().parts.length, 2)
    for (const update of [
      { part: 2 },
      { parts: [null, {}] },
      { until: 1 },
      { g: { ...g, past: [{}] } },
      { g: { ...g, values: { other: 'A' } } },
    ]) {
      value = JSON.stringify({ ...JSON.parse(original), ...update })
      assert.equal(restore().first, true)
    }
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

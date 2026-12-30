import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extract } from '../src/engine.ts'
import { accept } from '../src/storage.ts'
import { readFileSync } from 'node:fs'
import { geometry } from '../src/geometry.ts'
test('sparse portable study set has exactly four checked cells', () => {
  const { width, height, tiles } = geometry(
    accept(JSON.parse(readFileSync('bench/sparse.json', 'utf8'))),
  )
  assert.deepEqual([width, height, tiles.length], [21, 21, 62])
})
test('table headers, unrelated columns and wrapped evidence', () => {
  const text =
    'Term\tImportant association\tDefinition\nLathe\tWorkshop\tMachine for shaping\n\t\trotating stock\nKiln\tPottery\tOven for firing clay'
  const { pool, cards } = extract([{ label: 'Craft', text }])
  const all = [...pool, ...cards]
  assert.deepEqual(all.map((e) => e.key).sort(), ['KILN', 'LATHE'])
  const lathe = all.find((e) => e.key === 'LATHE')!
  assert.equal(lathe.clue, 'Machine for shaping rotating stock')
  assert.equal(text.slice(lathe.source.start, lathe.source.end), lathe.source.quote)
})
test('reordered columns, ambiguous role and generic definitions', () => {
  for (const text of [
    'Meaning;Name;Category\nContainer for cut flowers;Vase;Studio',
    '| Definition | Term |\n|---|---|\n| Container for cut flowers | Vase |',
  ]) {
    const { pool, cards } = extract([{ label: 'Trial', text }])
    assert.deepEqual(
      [...pool, ...cards].map((e) => e.key),
      ['VASE'],
    )
  }
  for (const text of [
    'Term;Important association\nKiln;Pottery',
    'Vase: Important association',
    'Lathe: wood; spindle; workshop',
    'Term|Definition\nTable|Key relationship',
  ]) {
    const { pool, cards, issues } = extract([{ label: 'Trial', text }])
    assert.equal(pool.length + cards.length, 0)
    assert(issues.length > 0)
  }
})

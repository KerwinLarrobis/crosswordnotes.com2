import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/input.ts'
import { clues } from '../src/lexicon.ts'
import { components } from '../src/grid.ts'
import { prepare } from '../src/generation.ts'
import { defaults } from '../src/contracts.ts'

test('heading, full-width punctuation, quoted columns and mixed sections', () => {
  assert.equal(analyze('oceans；pencils；forests').total, 3)
  assert.equal(
    analyze('Word,Definition\nOrbit,"Path around a star, for example"').terms[0].clue,
    'Path around a star, for example',
  )
  const text = 'The librarian carefully restored a manuscript from the archive.'
  assert.equal(analyze('Background:\n' + text).kind, 'Notes')
  assert.equal(analyze(text + '\n\njasmine\nviolin\nblanket').total, 3)
  assert.equal(analyze('hammer violin jasmine').total, 3)
})
test('plural backoff preserves the grid answer and prefers exact entries', () => {
  assert.match(clues('lanterns', '', { lantern: ['light in a case'] })[0], /plural/)
  assert.equal(clues('lanterns', '', { lanterns: ['portable lights'] })[0], 'Portable lights')
})
test('pinned component takes precedence when playable', () => {
  const text =
    'Camp: Temporary shelter\nPalm: Hand surface\nBed: Sleeping furniture\nRed: Scarlet hue\nRug: Floor covering'
  const { pool } = prepare([{ text, label: 'Pairs' }], { ...defaults, pins: ['CAMP'] }, {})
  assert.deepEqual(
    components(pool)[0]
      .map((e) => e.key)
      .sort(),
    ['CAMP', 'PALM'],
  )
})

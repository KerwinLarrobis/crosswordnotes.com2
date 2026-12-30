import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { defaults, spell } from '../src/contracts.ts'
import { verify } from '../src/validate.ts'
import { prepare, construct, shortfall } from '../src/generation.ts'
import { analyze, type Mode } from '../src/input.ts'
import { clues } from '../src/lexicon.ts'
import { extract } from '../src/engine.ts'
import { portable, accept } from '../src/storage.ts'
import { frames } from '../src/replay.ts'
const lex = JSON.parse(gunzipSync(readFileSync('public/lex/wn30.bin')).toString())
const file = (name: string) =>
  readFileSync('tests/fixtures/' + name + '.txt', 'utf8')
    .trim()
    .replaceAll('\r', '')
const words = file('control').split(', ')
const pages = (text: string) => [{ text, label: 'Example' }]
test('control vocabulary stays intact in all six combinations', () => {
  for (const format of ['Auto', 'List'] as Mode[])
    for (const sep of [', ', '\n', ' ']) {
      const text = words.join(sep)
      assert.equal(analyze(text, format).total, 15)
      const [p] = construct(pages(text), { ...defaults, count: 15, format }, lex)
      assert.equal(p.eligible, 15)
      assert.match(p.runs.find((r) => r.key === 'CANDLE')!.clue, /wax|wick/i)
      assert(verify(p.runs))
      assert.deepEqual(p.runs.map((r) => r.answer).sort(), words.slice().sort())
    }
  assert.equal(frames.at(-1)?.placed, 15)
  assert(frames[0].placed < 15)
})
test('mode evidence, mixed documents, phrases, ambiguity and unknown words', () => {
  assert.equal(
    analyze('The engineer moved a lamp to the far end of the long narrow table today').kind,
    'Notes',
  )
  assert.equal(
    analyze('New York\nComputer Science\nArtificial Intelligence\nSolar System').total,
    4,
  )
  for (const sep of [';', '\t']) assert.equal(analyze(words.join(sep)).total, 15)
  assert.equal(analyze('1. planet\n2. candle\n• forest').total, 3)
  assert.equal(analyze('Orbit: Curved path\nOrbit: Another path').flags.length, 1)
  assert.equal(
    analyze('Term\tDefinition\nOrbit\tPath around a planet\nPond\tSmall body of water').total,
    2,
  )
  assert.equal(analyze('Q: What surrounds Earth?\nA: Atmosphere').terms[0].answer, 'Atmosphere')
  assert.equal(
    analyze('A glacier moves slowly through the valley.\nIce: Water in solid form\n• volcano').kind,
    'Auto',
  )
  assert.match(clues('Python', 'Java Compiler Algorithm Variable', lex)[0], /language/i)
  assert.match(clues('Python', 'Cobra Reptile Venom Snake', lex)[0], /constrictor/i)
  const animals = prepare(pages('badger, beaver, otter, hedgehog, raccoon'), defaults, lex)
  const sense = (key: string) => animals.pool.find((e) => e.key === key)?.clue ?? ''
  assert.match(sense('BADGER'), /mammal/i)
  assert.match(sense('BEAVER'), /rodent/i)
  assert.match(sense('HEDGEHOG'), /spines/i)
  assert.match(sense('RACCOON'), /mammal/i)
  assert.equal(clues('Zqllaxica', '', lex).length, 0)
  const { pool, cards } = prepare(
    pages('Atom — A unit of matter\nLantern — \nZqllaxica'),
    { ...defaults, format: 'Pairs' },
    lex,
    true,
  )
  assert.equal(pool.find((e) => e.key === 'ATOM')?.clue, 'A unit of matter')
  assert(pool.some((e) => e.key === 'LANTERN'))
  assert(cards.some((e) => e.key === 'ZQLLAXICA'))
})
test('meaning, agency and disconnected letters', () => {
  const p = construct(pages('CAT\nDOG\nFLY'), { ...defaults, count: 3 }, lex)[0]
  assert.equal(p.groups, 3)
  assert.equal(p.eligible, 3)
  assert.equal(p.runs.length, 0)
  assert.match(shortfall(p), /share no letters/)
  const a = extract(pages('Today, Ada sketched the bridge.'))
  const candidates = [...a.pool, ...a.cards]
  assert.deepEqual(candidates.map((e) => e.key).sort(), ['ADA', 'BRIDGE'])
  assert(candidates.some((e) => e.choices.includes('Who sketched the bridge?')))
  assert(extract(pages('Today: Morning television show')).pool.some((e) => e.key === 'TODAY'))
  for (const name of ['harbor', 'printshop', 'film', 'glossary']) {
    const [p] = construct(pages(file(name)), defaults, lex)
    assert(verify(p.runs))
    assert.equal(p.runs.length, 20)
    assert(
      !p.runs.some(
        (e) =>
          e.key === 'TODAY' ||
          (e.key === 'GLUE' && /^Who/.test(e.clue)) ||
          (['NIKO', 'ALMA'].includes(e.key) && /^What/.test(e.clue)),
      ),
    )
    assert(accept(portable(p)))
  }
})
test('100 supplied terms, independent verification and portable round trip', () => {
  const entries = Object.keys(lex)
    .filter((w) => /^[a-z]{5,8}$/.test(w))
    .filter((_, i) => i % 131 === 0)
    .slice(0, 100)
  const text = entries.map((w, i) => w + ' — Reference item number ' + (i + 1)).join('\n')
  const [p] = construct(pages(text), { ...defaults, count: 100, format: 'Pairs' }, lex)
  assert.equal(p.runs.length, 100)
  assert(verify(p.runs))
  assert.deepEqual(
    accept(portable(p))
      .runs.map((r) => r.key)
      .sort(),
    entries.map(spell).sort(),
  )
})

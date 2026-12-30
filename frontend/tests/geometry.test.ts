import test from 'node:test'
import assert from 'node:assert/strict'
import { fit, centered, clamp, anchor, geometry } from '../src/geometry.ts'
import { sample, generate, extract } from '../src/engine.ts'
import { demo } from '../src/mini.ts'
test('Glossary articles do not create malformed wrappers', () => {
  const p = generate([{ label: 'Glossary', text: sample }])
  assert.equal(p.runs.find((r) => r.key === 'SUN')?.clue, 'Star at the center of our solar system')
  assert.equal(
    extract([{ label: 'Edited', text: 'Index: The alphabetical list at the back' }]).pool[0].clue,
    'Alphabetical list at the back',
  )
})
test('Fit covers sparse, dense and elongated grids with a single edge per boundary', () => {
  for (const p of [
    demo,
    ...[
      sample,
      'cat apple',
      'Internationalization: Preparing a product for new languages\nArt: Creative expression',
    ].map((text) => generate([{ label: 'Source', text }])),
  ]) {
    const { tiles, edges, width: n, height: m, answers } = geometry(p)
    assert(tiles.length)
    const shared = tiles.reduce(
      (s, { x, y }) =>
        s + Number(!!answers[[x + 1, y].join(',')]) + Number(!!answers[[x, y + 1].join(',')]),
      0,
    )
    assert.equal(edges.length, tiles.length * 4 - shared)
    for (const w of [271.7, 313, 600.3, 1050])
      for (const h of [120.5, 445, 790.125]) {
        const s = fit(w, h, n, m),
          c = centered(w, h, n, m)
        assert.equal(clamp({ ...c, x: c.x + 25 }, w, h, n, m).x, c.x + 25)
        assert(c.x >= 3.999 && c.y >= 3.999 && c.x + n * s <= w - 3.999 && c.y + m * s <= h - 3.999)
        for (const { x, y } of tiles) {
          const a = c.x + s * (x + 0.5),
            b = c.y + s * (y + 0.5),
            z = anchor(c, s * 1.6, a, b)
          assert.equal(Math.floor((a - z.x) / z.s), x)
          assert.equal(Math.floor((b - z.y) / z.s), y)
        }
      }
  }
})
test('rebuilding updates source attribution and rejects collisions', async () => {
  const { reflow } = await import('../src/reflow.ts')
  const p = generate([{ label: 'Notes', text: 'cat apple' }])
  const next = reflow(p, 'CAT', 'Pear', 'Fruit with a narrow neck', [])
  assert(next.runs.some((r) => r.key === 'PEAR' && r.kind === 'Edited' && !r.source.quote))
  assert.throws(() => reflow(p, 'CAT', 'Apple', 'Pome', []))
  assert.throws(() => reflow(p, 'CAT', 'Xyz', 'Secret sequence', []))
})
test('article-led transitives require an object and preserve the action', () => {
  const t = 'The mechanic polished a brass fitting. A lens focuses incoming rays. A crowd gathered.'
  const { pool, cards } = extract([{ label: 'Test', text: t }])
  const all = [...pool, ...cards]
  assert.equal(all.find((e) => e.key === 'MECHANIC')?.clue, 'Polished a brass fitting')
  assert.equal(all.find((e) => e.key === 'LENS')?.clue, 'Focuses incoming rays')
  assert(!all.some((e) => e.key === 'CROWD'))
})

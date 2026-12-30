import test from 'node:test'
import assert from 'node:assert/strict'
import { lines, sequence } from '../src/typing.ts'

test('each typing cycle corrects the title once through single-character edits', () => {
  let seed = 49,
    total = 0,
    correct = 0
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const history: string[] = [],
    variants = new Set<string>(),
    counts = new Set<number>()
  for (let i = 0; i < 1000; i++) {
    const state: string[] = [...lines]
    const frames = sequence(history, (_, text) => text.length <= 10, random)
    let attempts = 0
    for (const { line, text, ms, attempt, success } of frames) {
      const old = state[line]
      assert.equal(Math.abs(text.length - old.length), 1)
      assert(old.startsWith(text) || text.startsWith(old))
      state[line] = text
      assert.equal(
        state.every((v, j) => v === lines[j]),
        !!success,
      )
      if (attempt) {
        variants.add(text)
        attempts++
        assert(ms >= 450 && ms <= 950)
      }
      if (success) correct += ms
      else assert(ms <= 950)
      total += ms
    }
    assert(frames.at(-1)?.success)
    assert(attempts >= 6 && attempts <= 12)
    counts.add(attempts)
    assert(history.length <= 14)
  }
  console.log(
    variants.size,
    'distinct typos, correct share',
    correct / total,
    'average cycle ms',
    total / 1000,
  )
  assert.equal(counts.size, 7)
  assert(variants.size > 60)
  assert(correct / total >= 0.1 && correct / total <= 0.2)
})

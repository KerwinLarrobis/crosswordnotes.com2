export const lines = ['Crossword', 'Notes'] as const
type Row = 0 | 1
type Frame = { line: Row; text: string; ms: number; attempt?: boolean; success?: boolean }

// Only nearby keys with recognizable results for these two words.
const neighbors: Record<string, string> = {
  r: 'et',
  o: 'ip',
  s: 'ad',
  w: 'qe',
  d: 'sf',
  t: 'ry',
  e: 'wr',
}
function variants(line: Row) {
  const word = lines[line]
  const common =
    line === 0
      ? [
          'Crosword',
          'Crosswrod',
          'Crossowrd',
          'Crossworrd',
          'Crosswoard',
          'Croswsord',
          'Cross word',
          'Crosswor',
          'Crosswore',
          'Crossord',
        ]
      : ['Ntoes', 'Noets', 'Notse', 'Nootes', 'Nots', 'Notees', 'Nites', 'N tes', 'notEs', 'Motes']
  const options = new Set<string>(common)
  for (let i = 1; i < word.length; i++) {
    const a = word.slice(0, i),
      key = word[i],
      b = word.slice(i + 1)
    options.add(a + b)
    if (b) {
      options.add(a + key + key + b)
      options.add(a + b[0] + key + b.slice(1))
      if (i > 1) options.add(a + ' ' + key + b)
      if (b.length > 1) options.add(a + b.slice(0, 2) + key + b.slice(2))
    }
    if (i >= 2) options.add(a + key.toUpperCase() + b)
    for (const neighbor of neighbors[key] ?? '') options.add(a + neighbor + b)
  }
  options.add(word.toLowerCase())
  options.add(line === 0 ? 'Crosssword' : 'Noootes')
  options.delete(word)
  return { common, other: [...options].filter((v) => !common.includes(v)) }
}
const pool = [variants(0), variants(1)]

// Each script starts and ends at the real heading. Across scripts retain only recent typos.
export function sequence(
  recent: string[],
  fits: (line: Row, text: string) => boolean,
  random = Math.random,
) {
  const frames: Frame[] = []
  const current: string[] = [...lines]
  const between = (low: number, high: number) => Math.round(low + (high - low) * random())
  const count = 6 + Math.floor(random() * 7)
  function mistake(line: Row) {
    const { common, other } = pool[line]
    const groups = random() < 0.45 ? [common, other] : [other, common]
    for (const group of groups) {
      const offset = Math.floor(random() * group.length)
      for (let i = 0; i < group.length; i++) {
        const candidate = group[(offset + i) % group.length]
        if (candidate === current[line] || recent.includes(candidate) || !fits(line, candidate))
          continue
        recent.push(candidate)
        if (recent.length > 14) recent.shift()
        return candidate
      }
    }
    return null
  }
  function edit(line: Row, target: string) {
    let text = current[line]
    function emit(next: string, ms: number) {
      text = next
      frames.push({ line, text, ms })
    }
    let keep = 0
    while (keep < text.length && text[keep] === target[keep]) keep++
    if (keep > 1 && random() < 0.2) keep--
    const erase = between(37, 66)
    while (text.length > keep) emit(text.slice(0, -1), erase + between(0, 19))
    if (text.length < current[line].length && text !== target)
      frames.at(-1)!.ms += between(100, 210)
    const burst = between(44, 73)
    while (text.length < target.length) {
      const accent = (text.length - keep) % 3 === 0
      emit(target.slice(0, text.length + 1), burst + (accent ? 54 : 0) + between(0, 10))
    }
    current[line] = target
  }
  let line: Row = random() < 0.5 ? 0 : 1
  for (let i = 0; i < count; i++) {
    // Start the next typo *before* cleaning up the previous line.
    const previous: Row = line
    if (i > 0 && (random() < 0.33 || i === Math.floor(count / 2))) line = line === 0 ? 1 : 0
    const target = mistake(line)
    if (!target) return []
    edit(line, target)
    const landing = frames.at(-1)!
    landing.attempt = true
    landing.ms = between(480, 840)
    if (previous !== line) {
      const cut = frames.length
      edit(previous, lines[previous])
      frames.at(-1)!.ms = between(250, 480)
      // Sometimes notice the first error midway through typing the second word.
      if (
        line === 1 &&
        random() < 0.5 &&
        landing.text.length >= 4 &&
        frames[cut - 2]?.line === line &&
        frames[cut - 2].text === landing.text.slice(0, -1) &&
        frames[cut - 2].text !== lines[line]
      ) {
        frames.splice(cut - 1, 1)
        frames[cut - 2].ms = between(270, 440)
        frames.push(landing)
      }
    }
  }
  edit(line, lines[line])
  const end = frames.at(-1)!
  end.success = true
  end.ms = between(2100, 3100)
  return frames
}

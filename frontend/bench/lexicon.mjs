// Extract WNdb-3.0.tar.gz under .private before running. Keep the original license with the data.
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
const read = (n) => fs.readFileSync('.private/dict/' + n, 'utf8').split(/\r?\n/)
const license = read('data.noun')
  .slice(0, 29)
  .map((x) => x.slice(4).trimEnd())
  .join('\n')
fs.writeFileSync('public/lex/LICENSE.txt', license + '\n')
const index = new Map()
for (const pos of ['noun', 'verb', 'adj', 'adv']) {
  const dict = new Map()
  for (const line of read('data.' + pos)) {
    if (!/^\d/.test(line)) continue
    const [data, gloss] = line.split(' | '),
      parts = data.split(' ')
    const synonyms = Array.from({ length: parseInt(parts[3], 16) }, (_, i) =>
      parts[4 + i * 2].replaceAll('_', ' '),
    ).filter((w) => w.length >= 4 && /^[a-z -]+$/i.test(w))
    const def = gloss
      .split(/; |\. |: "| -- /)[0]
      .trim()
      .replace(/^\([^)]*\) /, '')
      .replace(/ \([^()]+\)/g, '')
      .replace(
        / of the class [A-Z][a-z]+ including ([^,]+), ([^,]+), .{20,}$/,
        ' such as $1 and $2',
      )
      .replace(/^the branch of .+? that deals? with /, '')
      .replace(/^the branch of (.+?) that studies /, 'study of ')
    dict.set(parts[0], [def, ...synonyms.slice(0, 4)])
  }
  for (const line of read('index.' + pos)) {
    if (!/^[a-z]/.test(line)) continue
    const [word, , , n, ...rest] = line.trim().split(/ +/),
      term = word.replaceAll('_', ' ')
    if (
      !/^[a-z][a-z .'-]+$/.test(term) ||
      term.replace(/[^a-z]/g, '').length > 22 ||
      term.length < 3
    )
      continue
    const arr = index.get(term) || []
    for (const id of rest.slice(+n + 2, +n + 5)) {
      const [def, ...syn] = dict.get(id)
      if (
        def.length >= 7 &&
        def.length <= 135 &&
        !def.includes('"') &&
        !def
          .toLowerCase()
          .split(/[^a-z]+/)
          .includes(term)
      )
        arr.push(def)
      const alt = syn.find(
        (x) => !x.toLowerCase().includes(term) && !term.includes(x.toLowerCase()),
      )
      if (alt) arr.push(alt)
    }
    if (arr.length) index.set(term, [...new Set(arr)].slice(0, 7))
  }
}
const bytes = JSON.stringify(Object.fromEntries([...index].sort(([a], [b]) => (a < b ? -1 : 1))))
const zip = gzipSync(bytes, { level: 9 })
fs.writeFileSync('public/lex/wn30.bin', zip)
console.log(index.size, bytes.length, zip.length)

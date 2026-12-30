import { readFileSync, writeFileSync } from 'node:fs'
import { generate } from '../src/engine.ts'
import { metrics } from '../src/grid.ts'
import { verify } from '../src/validate.ts'
const measurements = ['harbor', 'printshop', 'caves'].map((name) => {
  const text = readFileSync('tests/fixtures/' + name + '.txt', 'utf8')
    .replaceAll('\r', '')
    .trim()
  const start = performance.now()
  const { runs } = generate([{ text, label: name }])
  const ms = +(performance.now() - start).toFixed(1)
  if (!verify(runs)) throw Error(name)
  const { placed, crossings, density } = metrics(runs)
  return { name, chars: text.length, placed, crossings, density: +density.toFixed(3), ms }
})
writeFileSync(
  'src/measurements.ts',
  '// One local run, Node ' +
    process.version +
    '\nexport const measurements=' +
    JSON.stringify(measurements) +
    '\n',
)

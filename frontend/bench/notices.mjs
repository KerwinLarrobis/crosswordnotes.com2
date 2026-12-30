// Vite reports main bundle licenses. Include lazy document workers separately.
import { readFileSync, realpathSync, existsSync, appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
const seen = new Set()
function notice(name, from = process.cwd()) {
  let dir = from
  while (!existsSync(resolve(dir, 'node_modules', name, 'package.json'))) {
    if (dirname(dir) === dir) throw new Error('Missing license source for ' + name)
    dir = dirname(dir)
  }
  const root = realpathSync(resolve(dir, 'node_modules', name))
  if (seen.has(root)) return
  seen.add(root)
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  const license = resolve(root, 'LICENSE')
  const content = existsSync(license)
    ? readFileSync(license, 'utf8')
    : pkg.license + ' license. Author ' + pkg.author + ' — ' + pkg.repository.url
  appendFileSync(
    'dist/third-party-licenses.md',
    '\n## ' + pkg.name + ' ' + pkg.version + ' (' + pkg.license + ')\n\n' + content + '\n',
  )
  for (const dep of Object.keys(pkg.dependencies || {})) notice(dep, root)
}
for (const name of ['pdfjs-dist', 'fast-xml-parser', 'fflate']) notice(name)

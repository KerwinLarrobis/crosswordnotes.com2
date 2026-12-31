import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { readFileSync } from 'node:fs'

const site = process.env.PREVIEW || 'http://127.0.0.1:4326'
const browser = await chromium.launch()
try {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' })
  const pdf = await ctx.newPage()
  const marker = 'Orbit: Path around a star in SpecimenR19'
  await pdf.setContent('<p>' + marker + '</p>')
  const bytes = await pdf.pdf()
  await pdf.close()
  const p = await ctx.newPage()
  p.setDefaultTimeout(12000)
  const errors = [],
    requests = []
  ctx.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol === 'blob:' || u.protocol === 'data:') return
    if (
      u.origin !== new URL(site).origin ||
      r.method() !== 'GET' ||
      r.postData() ||
      u.search ||
      u.href.includes('SpecimenR19')
    )
      errors.push([r.method(), u.pathname])
    requests.push(u.pathname)
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.text().includes('SpecimenR19')) errors.push('Private text appeared in a console message')
    if (m.type() === 'error') errors.push(m.text().slice(0, 110))
  })
  const button = (name) => p.getByRole('button', { name, exact: true }).click()
  const notes = p.locator('#notes')
  const files = p.locator('input[accept*=".txt"]')
  await p.goto(site)
  await notes.fill(marker)
  await button('Clear')
  const upload = async (name, buffer) =>
    files.setInputFiles({ name, buffer, mimeType: 'application/octet-stream' })
  const puzzle = p.locator('input[accept=".json"]')
  await puzzle.setInputFiles({
    name: 'incomplete.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":2}'),
  })
  await p.getByRole('dialog', { name: 'Unable to open puzzle' }).waitFor()
  await button('Close')
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['crossword.2']).g.title), 'New Waves')
  await upload('invalid.docx', Buffer.from('broken'))
  await p.getByRole('alert').first().waitFor()
  for (const [name, entry] of [
    ['txt'],
    ['docx', 'word/document.xml'],
    ['pptx', 'ppt/slides/slide1.xml'],
    ['pdf'],
  ]) {
    const tag = name === 'docx' ? 'w' : 'a'
    const root = name === 'docx' ? 'document' : 'sld'
    const xml =
      '<' +
      root +
      ' xmlns:' +
      tag +
      '="sample"><' +
      tag +
      ':p><' +
      tag +
      ':r><' +
      tag +
      ':t>' +
      marker +
      '</' +
      tag +
      ':t></' +
      tag +
      ':r></' +
      tag +
      ':p></' +
      root +
      '>'
    await upload(
      'sample.' + name,
      entry
        ? Buffer.from(zipSync({ [entry]: strToU8(xml) }))
        : name === 'pdf'
          ? bytes
          : Buffer.from(marker),
    )
    await p.waitForFunction(() => document.querySelector('#notes')?.value.includes('SpecimenR19'))
    await button('Clear')
  }
  const list = readFileSync('tests/fixtures/control.txt', 'utf8').trim()
  for (const offline of [false, true]) {
    if (offline) await ctx.setOffline(true)
    await notes.fill(list)
    const t = Date.now()
    await button('Create puzzle')
    if (await p.getByRole('button', { name: 'Continue', exact: true }).isVisible())
      await button('Continue')
    await p.locator('.capture').waitFor({ state: 'attached' })
    console.log(offline ? 'Warm offline' : 'Cold', Date.now() - t, 'ms')
    if (!offline) await button('Puzzle maker')
  }
  await ctx.setOffline(false)
  await p.keyboard.type('H')
  for (const action of ['Check', 'Reveal']) {
    await button(action)
    await button(action + ' letter')
  }
  await button('Review')
  await button('Close')
  await button('Editor')
  await p.fill('.nameForm input', 'SpecimenR19')
  await button('Save')
  await p.getByTitle('Puzzle options').click()
  const saved = p.waitForEvent('download')
  await button('Export puzzle')
  await saved
  await p.reload()
  await p.locator('.capture').waitFor({ state: 'attached' })
  assert.equal(
    await p.evaluate(() => JSON.parse(localStorage['crossword.2']).g.title),
    'SpecimenR19',
  )
  assert.equal(requests.filter((s) => s === '/lex/wn30.bin').length, 1)
  assert.equal(
    await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    0,
  )
  await button('Puzzle maker')
  await p.locator('footer a[href="/local-data"]:visible').click()
  await button('Erase local data')
  await button('Erase data')
  await p.waitForURL(site + '/')
  await notes.waitFor()
  await p.waitForFunction(
    () => JSON.parse(localStorage['crossword.2'] || '{}').g?.title === 'New Waves',
  )
  console.log('Resource paths', [...new Set(requests)])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

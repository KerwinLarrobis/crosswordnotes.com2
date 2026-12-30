import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
const url = process.env.PREVIEW || 'http://127.0.0.1:4326'
const list = fs.readFileSync('tests/fixtures/control.txt', 'utf8').trim()
const d = JSON.parse(gunzipSync(fs.readFileSync('public/lex/wn30.bin')))
const words = Object.keys(d).filter((w) => /^[a-z]{4,10}$/.test(w) && d[w][0].length > 15)
const vocabulary = Array.from({ length: 1000 }, (_, i) => words[(i * 1091 + 42) % words.length])
const b = await chromium.launch()
try {
  for (const mode of process.argv.length > 2
    ? process.argv.slice(2)
    : ['desktop', 'mobile', 'large']) {
    const phone = mode === 'mobile',
      p = await b.newPage({
        viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
        hasTouch: phone,
        isMobile: phone,
      })
    p.setDefaultTimeout(4500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (r.url().startsWith('http') && !r.url().startsWith(url)) errors.push(r.url())
    })
    const l = (s) => p.locator(s),
      btn = (s) => p.getByRole('button', { name: s, exact: true }),
      click = (s) => btn(s).click(),
      wait = (n) => p.waitForTimeout(n)
    const state = () => p.evaluate(() => JSON.parse(localStorage['crossword.2']))
    const snap = async (n) => {
      await wait(350)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/' + n + '.png' })
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const close = async () => {
      await click('Close')
      await l('dialog').waitFor({ state: 'detached' })
    }
    await p.goto(url + '/?motion=full')
    await wait(710)
    assert(
      !(await p.evaluate(() =>
        performance.getEntriesByType('resource').some((r) => r.name.includes('wn30')),
      )),
    )
    if (mode === 'large') {
      await click('Word list')
      await p.fill('#notes', vocabulary.join('\n'))
      await wait(180)
      console.log(await l('.detected').innerText(), await p.inputValue('#count'))
      await l('.paperFoot button').last().click()
      await l('.termRow').first().waitFor()
      assert.equal(await l('.termRow').count(), 25)
      await close()
      await l('.detected button').filter({ hasText: 'collection' }).click()
      await l('.actions .primary').filter({ hasText: 'Cancel' }).click()
      assert.equal((await state()).g.title, 'New Waves')
      await l('.detected button').filter({ hasText: 'collection' }).click()
      await btn('Continue').waitFor({ timeout: 22000 })
      console.log(await l('dialog p').innerText())
      await click('Continue')
      await l('.solver').waitFor()
      await wait(480)
      await p.keyboard.type('S')
      await l('.response button').first().click()
      await l('dialog section>button').nth(1).click()
      await wait(150)
      await p.keyboard.type('T')
      await wait(160)
      await p.reload()
      await l('.solver').waitFor()
      const saved = await state()
      assert.equal(saved.part, 1)
      assert.equal(saved.g.p.runs.length, 100)
      assert.equal(Object.values(saved.g.values)[0], 'T')
      assert.equal(Object.values(saved.parts[0].values)[0], 'S')
      await click('Zoom')
      await wait(240)
      assert.equal(await p.evaluate(() => scrollY), 0)
      console.log(
        'Restored',
        saved.parts.length,
        'parts. Save bytes',
        await p.evaluate(() => localStorage['crossword.2'].length),
      )
    } else {
      await click('Notes')
      await p.fill('#notes', list)
      await l('.detected button').first().click()
      assert.equal(await p.inputValue('#notes'), list)
      assert.equal(await p.inputValue('#count'), '15')
      if (!phone) {
        const cell = l('.preview .square').first()
        await cell.hover()
        await wait(230)
        const attr = () => l('.preview .wash').evaluate((e) => e.outerHTML)
        const selected = await attr()
        await p.mouse.move(1, 2)
        await wait(260)
        assert.equal(await attr(), selected)
      }
      await snap(mode)
      const box = () => l('.preview').boundingBox()
      const prior = await box()
      await l('.paperFoot button').last().click()
      await wait(160)
      const during = await box()
      await close()
      const after = await box()
      console.log(mode, 'preview y', prior.y, during.y, after.y)
      assert(Math.abs(prior.y - during.y) <= 1 && Math.abs(prior.y - after.y) <= 1)
      await click('Detect')
      const t = Date.now()
      await click('Create puzzle')
      await l('.solver').waitFor()
      console.log('maker ms', Date.now() - t)
      await wait(480)
      const saved = await state()
      assert.equal(saved.g.p.runs.length, 15)
      assert.deepEqual(saved.g.p.runs.map((r) => r.answer).sort(), list.split(', ').sort())
      await p.keyboard.type('Q')
      await wait(120)
      await click('Editor')
      await p.fill('.nameForm input', 'Vocabulary')
      await click('Save')
      await wait(220)
      await click('Help')
      await l('.reader footer a[href="/about"]').click()
      await l('.practiceInput').focus()
      await p.keyboard.type('K')
      await l('.practice').getByText('Reveal', { exact: true }).click()
      await snap(mode + '-about')
      await l('.reader footer a[href="/how-it-works"]').click()
      await l('#search-demo').evaluate((e) => e.scrollIntoView())
      await click('Best found')
      await wait(500)
      assert.match(await l('#search-demo').innerText(), /15 of 15/)
      if (!phone) await snap('optimization')
      await click('← Return to puzzle')
      await l('.solver').waitFor()
      assert.equal((await state()).g.title, 'Vocabulary')
      assert.equal(Object.values((await state()).g.values)[0], 'Q')
      if (!phone) {
        await p.getByTitle('Puzzle options').click()
        const download = p.waitForEvent('download')
        await click('Export puzzle')
        const file = await (await download).path()
        assert.equal(
          JSON.parse(fs.readFileSync(file, 'utf8')).dictionaryNotice,
          fs.readFileSync('public/lex/LICENSE.txt', 'utf8'),
        )
        await close()
        await click('Puzzle maker')
        await wait(360)
        await l('input[accept=".json"]').setInputFiles(file)
        await click('Continue')
        await l('.solver').waitFor()
        assert.equal((await state()).g.title, 'Vocabulary')
        await click('Puzzle maker')
        await wait(390)
        await p.fill('#notes', 'CAT\nDOG\nFLY')
        await click('Create puzzle')
        await click('Continue')
        await l('[role=alert]').first().waitFor()
        console.log(await l('[role=alert]').first().innerText())
        assert.equal((await state()).g.title, 'Vocabulary')
      }
    }
    assert.deepEqual(errors, [])
    await p.close()
  }
} finally {
  await b.close()
}

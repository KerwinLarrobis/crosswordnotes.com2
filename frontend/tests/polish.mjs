import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.PREVIEW || 'http://127.0.0.1:4326'
const browser = await chromium.launch()
const errors = []
try {
  const p = await browser.newPage({
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    viewport: { width: 1366, height: 850 },
  })
  p.setDefaultTimeout(4000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript(() =>
    requestAnimationFrame(function paint() {
      if (!document.documentElement?.dataset.theme) return requestAnimationFrame(paint)
      window.firstColor = getComputedStyle(document.documentElement).backgroundColor
    }),
  )
  await p.goto(base)
  const theme = () => p.evaluate(() => document.documentElement.dataset.theme)
  const toggle = () => p.locator('.paletteToggle:visible').click()
  const select = async (name) => {
    await toggle()
    await p.getByRole('radio', { name, exact: true }).click()
  }
  assert.equal(await theme(), 'paper')
  await p.waitForFunction(() => window.firstColor !== undefined)
  assert.equal(await p.evaluate(() => window.firstColor), 'rgb(244, 240, 231)')
  assert(await p.locator('html').evaluate((e) => e.classList.contains('reduced')))
  await select('System')
  assert.equal(await theme(), 'dark')
  await p.reload()
  assert.equal(await theme(), 'dark')
  await p.emulateMedia({ colorScheme: 'light' })
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await toggle()
  await p.waitForSelector('.appearancePanel:popover-open')
  await p.waitForFunction(() => document.activeElement.getAttribute('role') === 'radio')
  await p.keyboard.press('ArrowUp')
  await p.keyboard.press('ArrowUp')
  await p.keyboard.press('Enter')
  assert.equal(await theme(), 'paper')
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.reload()
  assert.equal(await theme(), 'paper')
  await toggle()
  await toggle()
  assert.equal(await p.locator(':popover-open').count(), 0)
  // The default should follow accessibility changes until Full is explicitly chosen.
  const settings = p.getByTitle('Settings', { exact: true })
  const motion = p.locator('dialog select').first()
  await p.getByRole('button', { name: 'Motion', exact: true }).click()
  await p.getByRole('radio', { name: /^Full/ }).check()
  await p.getByRole('button', { name: 'Done' }).click()
  await p.reload()
  assert.equal(await p.locator('html.reduced').count(), 0)
  await p.waitForSelector('h1 [data-edit]', { state: 'attached' })
  await settings.click()
  assert.equal(await motion.inputValue(), 'full')
  await motion.selectOption('reduced')
  await p.getByLabel('Close', { exact: true }).click()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.reload()
  assert.equal(await p.locator('html.reduced').count(), 1)
  await p.goto(base + '/?motion=full')
  assert.equal(await p.locator('html.reduced').count(), 0)
  assert.equal(await p.evaluate(() => localStorage.getItem('crossword.motion')), 'reduced')
  await p.goto(base)
  const cell = (key) => p.locator('.preview [data-cell="' + key + '"]')
  const active = async () => p.locator('.capture').getAttribute('aria-label')
  const back = async () => {
    await p.getByLabel('Puzzle maker').click()
    await cell('2,0').waitFor()
    await p.waitForFunction(() => !history.state?.solving)
  }
  await cell('0,3').hover()
  await cell('1,3').hover()
  await cell('1,3').click()
  assert.match(await active(), /^6 Across, row 4, column 2/)
  assert(await p.locator('.capture').evaluate((e) => e === document.activeElement))
  await p.keyboard.type('C')
  const saved = await active()
  await back()
  await cell('1,1').hover()
  await cell('1,2').hover()
  await p.mouse.move(10, 10)
  assert.equal(await p.locator('.preview .wash').getAttribute('width'), '1')
  await p.locator('.progress button').click()
  assert.equal(await active(), saved)
  await back()
  await cell('1,1').hover()
  await cell('1,2').hover()
  await cell('1,2').click()
  assert.match(await active(), /^4 Down, row 3, column 2/)
  assert.match(await p.locator('.clues .selected').innerText(), /Speed of a runner/)
  await p.getByLabel('Zoom', { exact: true }).click()
  await p.waitForTimeout(380)
  const world = () => p.locator('.field .grid>g').getAttribute('transform')
  const before = [await active(), await world(), p.url()]
  await select('Dark')
  assert.deepEqual([await active(), await world(), p.url()], before)
  assert(await p.locator('.capture').evaluate((e) => e === document.activeElement))
  await p.emulateMedia({ media: 'print' })
  assert.equal(
    await p
      .locator('.print .square')
      .first()
      .evaluate((e) => getComputedStyle(e).fill),
    'rgb(255, 255, 255)',
  )
  assert.equal(
    await p.evaluate(() => getComputedStyle(document.body).backgroundColor),
    'rgb(255, 255, 255)',
  )
  await p.emulateMedia({ media: 'screen' })
  await back()
  await p.goto(base + '/?theme=light&title=static')
  await select('Paper')
  assert.equal(await p.evaluate(() => localStorage.getItem('crossword.theme')), 'dark')
  await p.goto(base + '/how-it-works')
  assert.equal(await theme(), 'dark')
  await p.evaluate(() => window.scrollTo(0, 350))
  const scroll = await p.evaluate(() => scrollY)
  await select('Light')
  assert.equal(await p.evaluate(() => scrollY), scroll)
  const fresh = await browser.newPage({ colorScheme: 'dark' })
  await fresh.goto(base)
  await fresh.getByTitle('Settings', { exact: true }).click()
  assert.equal(await fresh.locator('dialog select').first().inputValue(), 'full')
  assert.equal(await fresh.evaluate(() => localStorage.getItem('crossword.motion')), null)
  await fresh.emulateMedia({ reducedMotion: 'reduce' })
  await fresh.waitForSelector('html.reduced')
  await fresh.close()
  const phone = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  await phone.goto(base + '/?theme=paper')
  await phone.locator('.preview [data-cell="3,1"]').tap()
  assert.match(await phone.locator('.capture').getAttribute('aria-label'), /row 2, column 4/)
  assert(await phone.locator('.capture').evaluate((e) => e === document.activeElement))
  assert.deepEqual(errors, [])
  console.log(
    'Passed appearance, keyboard, saved position, preview entry, touch, zoom, scroll and print',
  )
} finally {
  await browser.close()
}

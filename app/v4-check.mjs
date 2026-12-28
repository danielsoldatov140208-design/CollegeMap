import { v4Floors } from './data/v4-fixture.ts'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

mkdirSync('tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('requestfailed', (request) => errors.push(request.url()))
  page.setDefaultTimeout(5000)
  const click = (id) => page.click('#' + id)
  const shot = (name) => page.screenshot({ path: 'tmp/v4-' + name + '.png' })
  const progress = () => page.locator('#walk-progress').evaluate((element) => element.value)
  await page.addInitScript((floors) => {
    if (!localStorage.getItem('CollegeMap/v5-audit/project')) {
      localStorage.setItem('CollegeMap/v5-audit/project', JSON.stringify({ version: 3, demo: false, floors }))
    }
  }, v4Floors)
  await page.goto(new URL(process.argv[2] || './dist/index.html', import.meta.url).href)
  await page.waitForTimeout(720)
  await shot('viewer')
  await click('language')
  assert.equal(await page.getAttribute('html', 'lang'), 'kk')
  assert.equal(await page.locator('aside h2').textContent(), 'Бөлмелер')
  await page.reload()
  assert.equal(await page.getAttribute('html', 'lang'), 'kk')
  await page.fill('input[type=search]', 'асхана')
  await page.press('input[type=search]', 'Enter')
  assert.equal(await page.locator('#card strong').textContent(), 'Асхана')
  await page.click('#card .go')
  await click('start-walk')
  await page.waitForFunction(() => document.querySelector('#walk-progress').value > 0.01)
  await click('walk-pause')
  assert.equal(await page.locator('#walk-status').textContent(), '1-қабат')
  const paused = await progress()
  await page.waitForTimeout(300)
  assert.equal(await progress(), paused)
  assert.equal(await page.locator('#walk-pause').textContent(), 'Жалғастыру')
  await shot('walk-kk')
  await page.selectOption('#walk-speed', '4')
  await click('walk-pause')
  await page.waitForFunction((value) => document.querySelector('#walk-progress').value > value, paused)
  await page.keyboard.press('Escape')
  assert(await page.locator('#walk-bar').isHidden())
  assert(await page.locator('#start-walk').isVisible())
  await click('edit')
  assert.equal(await page.locator('#panel h2').textContent(), 'Қасиеттер')
  await shot('editor-kk')
  await page.selectOption('#items', 'rooms 0')
  assert.equal(await page.inputValue('#ekind'), 'Холлы')
  await click('language')
  const download = page.waitForEvent('download')
  await click('backup')
  assert.match((await download).suggestedFilename(), /^CollegeMap-backup-.*\.json$/)
  await page.keyboard.press('Escape')
  const coord = (x, y) =>
    page.evaluate(
      ([u, v]) => {
        const g = document.querySelector('#paper>g').getScreenCTM()
        const scale = Number(document.querySelector('#grid').getAttribute('width'))
        return [g.e + u * scale, g.f + v * scale]
      },
      [x, y],
    )
  await page.mouse.move(...(await coord(48, 16)))
  await page.mouse.down()
  await page.mouse.move(...(await coord(49, 17)), { steps: 8 })
  await page.mouse.up()
  assert.match(await page.locator('#checks').innerText(), /Нет стены для двери/)
  await shot('editor-invalid')
  await page.keyboard.press('Control+z')
  assert.match(await page.locator('#checks').innerText(), /✓/)
  await click('example')
  await click('edit')
  await page.click('nav button:nth-of-type(2)')
  await page.locator('.row').first().click()
  await page.selectOption('#origin', '0:hall')
  await click('start-walk')
  await page.selectOption('#walk-speed', '4')
  await page.waitForFunction(
    () => document.querySelector('#walk-status').textContent === 'Переход на этаж 2',
    undefined,
    { timeout: 8000 },
  )
  await shot('transfer')
  await page.waitForFunction(
    () => document.querySelector('#walk-status').textContent === 'Маршрут завершён',
    undefined,
    { timeout: 12000 },
  )
  assert.equal(await progress(), 1)
  await click('walk-exit')
  assert.equal(await page.locator('nav button.on').textContent(), '2')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('edit')
  await click('example')
  await shot('editor-mobile')
  assert.deepEqual(errors, [])
  console.log('V4 walk, localization, backup and segment editing OK')
} finally {
  await browser.close()
}

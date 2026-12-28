import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { compile } from './plan.ts'
import { initial, journey } from './project.ts'
import { exportFloor, parseFloor, replaceFloor } from './transfer.ts'

const demo = initial(true)
demo.floors[0].layout.extraWalls.push([4, 3, 'x', 2])
const standalone = parseFloor(JSON.stringify(exportFloor(demo, 0)))
const connected = replaceFloor(demo, standalone, 0)
assert.deepEqual(connected.project, demo)
assert.equal(connected.skipped, 0)
const orphan = replaceFloor(initial(), standalone, 0)
assert.equal(orphan.skipped, 1)
assert.equal(orphan.project.floors[0].layout.stairs[0].to, null)
assert.deepEqual(orphan.project.floors.slice(1), initial().floors.slice(1))
const renumbered = replaceFloor(demo, standalone, 2)
assert.equal(renumbered.project.floors[2].level, 3)
assert.deepEqual(renumbered.project.floors[2].layout.stairs[0].to, { level: 2, room: 'stair' })
assert.throws(() => parseFloor(JSON.stringify({ ...standalone, connections: [{}] })))

mkdirSync('tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('requestfailed', (r) => errors.push(r.url()))
  page.setDefaultTimeout(5500)
  await page.goto(new URL(process.argv[2] || './dist/index.html', import.meta.url).href)
  const click = (id) => page.click('#' + id)
  const data = (key = 'project') =>
    page.evaluate((key) => JSON.parse(localStorage.getItem('CollegeMap/v5-audit/' + key)), key)
  const shot = (name) => page.screenshot({ path: 'tmp/transfer-' + name + '.png' })
  await click('edit')
  await click('example')
  await click('exchange')
  await click('promote-floor')
  assert.equal(await page.inputValue('#exchange-dest'), '4')
  await page.selectOption('#exchange-dest', '0')
  await shot('preview')
  await click('exchange-close')
  assert.equal(await data(), null)
  await click('exchange')
  await click('promote-floor')
  await page.selectOption('#exchange-dest', '0')
  await click('exchange-apply')
  const main = await data()
  assert.equal(main.floors[0].layout.rooms[0].name, 'Тестовый холл')
  assert.deepEqual(main.floors.slice(1), initial().floors.slice(1))
  assert.deepEqual(await data('project/before-replace'), initial())
  await page.reload()
  await click('edit')
  await click('exchange')
  await click('restore-recovery')
  await click('exchange-apply')
  assert.deepEqual(await data(), initial())
  await click('example')
  await click('exchange')
  await click('promote-all')
  await click('exchange-apply')
  const promoted = await data()
  assert.deepEqual(promoted, { ...initial(true), demo: false })
  assert.deepEqual(await data('project/before-replace'), initial())
  const plans = promoted.floors.map((f) => compile(f.layout))
  assert.equal(journey(plans, 0, plans[0].rooms[0], 1, plans[1].rooms[0]).length, 2)
  await click('edit')
  await page.click('nav button:nth-of-type(2)')
  await page.locator('.row').first().click()
  await page.selectOption('#origin', '0:hall')
  assert.equal(await page.locator('.legs button').count(), 2)
  await click('edit')
  await page.selectOption('#efloor', '0')
  await click('exchange')
  const pending = page.waitForEvent('download')
  await click('export-floor')
  const download = await pending
  assert.equal(download.suggestedFilename(), 'CollegeMap-floor-1.json')
  await download.saveAs('tmp/transfer-floor.json')
  const file = parseFloor(readFileSync('tmp/transfer-floor.json', 'utf8'))
  assert.deepEqual(file.floor, promoted.floors[0])
  await page.setInputFiles('#floor-json', {
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await page.waitForSelector('#exchange-error:not(:empty)')
  assert.deepEqual(await data(), promoted)
  await page.setInputFiles('#floor-json', {
    name: 'floor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(standalone)),
  })
  await page.selectOption('#exchange-dest', '0')
  await click('exchange-apply')
  assert.deepEqual((await data()).floors[0].layout, standalone.floor.layout)
  assert.deepEqual((await data()).floors[1], promoted.floors[1])
  assert.deepEqual(await data('project/before-replace'), promoted)
  const before = await data()
  await click('exchange')
  await click('restore-recovery')
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'CollegeMap/v5-audit/project') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await click('exchange-apply')
  assert.match(await page.locator('#exchange-error').textContent(), /Замена отменена/)
  assert.deepEqual(await data(), before)
  assert.deepEqual(await data('project/before-replace'), promoted)
  assert.deepEqual(errors, [])
  console.log('Floor exchange, promotion, stairs, backup and rollback OK')
} finally {
  await browser.close()
}

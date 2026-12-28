function expectedIssues(plan) {
  return plan.rooms.some(r=>r.name.startsWith('Закрытая зона')) ?
    ['Нет пути от входа · Правая лестница', ...Array(2).fill('Нет пути от входа · Закрытая зона (планировка неизвестна)')] : []
}
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { initial, journey } from './project.ts'
import { compile } from './plan.ts'

const plans = initial().floors.map((f) => compile(f.layout))
const room7 = plans[0].rooms.find((r) => r.id === 'r7')
assert.deepEqual(room7.rect, [17, 20, 27, 28])
assert(plans[0].path(room7).length)
assert(plans[0].walls.has('74,21,0'))
for (const p of plans) {
  assert.deepEqual(p.issues, expectedIssues(p))
  assert.deepEqual(p.rooms.find((r) => r.name === 'Правая лестница').rect, [102, 21, 107, 28])
}
assert(plans[0].rooms.some((r) => r.id === 'r11') && plans[0].rooms.some((r) => r.id === 'r12'))
assert(plans[0].openDoors.has('27,22,0') && plans[0].openDoors.has('27,23,0'))
assert(plans[3].openDoors.has('64,19,0'))
assert(plans[3].walls.has('64,18,0'))

const leftIds = plans.map(
  (p) => p.rooms.find((r) => r.name === 'Левая лестница' || r.name === 'Центральная лестница').id,
)
const rightIds = plans.map((p) => p.rooms.find((r) => r.name === 'Правая лестница').id)
for (const [i, p] of plans.entries()) {
  assert.deepEqual(p.rooms.find((r) => r.id === leftIds[i]).rect, [39, 15, 44, 21])
  for (const ids of [leftIds, rightIds]) {
    const landing = p.rooms.find((r) => r.id === ids[i])
    assert.equal(Boolean(p.path(landing).length),!(i===2 && ids===rightIds))
    const link = p.data.stairs.find((s) => s.room === ids[i]).to
    assert.deepEqual(link, i < 3 ? { level: i + 2, room: ids[i + 1] } : null)
  }
}
for (const ids of [leftIds, rightIds]) {
  // Prove each shaft works on its own, in both directions.
  const isolated = plans.map((p, i) => {
    const l = structuredClone(p.data)
    l.stairs.forEach((s) => {
      if (s.room !== ids[i]) s.to = null
    })
    return compile(l)
  })
  const start = isolated[0].cells.get(isolated[0].entry)
  const end = isolated[3].rooms.find((r) => r.number === '408')
  assert.deepEqual(
    journey(isolated, 0, start, 3, end, true).map((l) => l.index),
    [0, 1, 2, 3],
  )
  assert.deepEqual(
    journey(isolated, 3, end, 0, start).map((l) => l.index),
    [3, 2, 1, 0],
  )
  for (const [i, p] of isolated.entries())
    for (const room of p.rooms) assert.equal(Boolean(journey(isolated, 0, start, i, room, true).length),i!==2 || (!room.name.startsWith('Закрытая зона') && (ids===rightIds)===(room.id===rightIds[i])), room.name)
}
for (const key of ['40,21,1', '41,21,1', '44,21,0', '44,22,0', '44,23,0'])
  assert(plans[0].openDoors.has(key), key)

mkdirSync('tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(r.url()))
  await page.goto(new URL(process.argv[2] || './dist/index.html', import.meta.url).href)
  const click = (id) => page.click('#' + id)
  await click('building')
  await click('top')
  await page.waitForTimeout(750)
  assert(await page.locator('body').evaluate((b) => b.classList.contains('stack-top')))
  assert(await page.locator('#building').evaluate((b) => b.classList.contains('on')))
  assert.equal(await page.locator('#levels button:visible').count(), 4)
  await page.screenshot({ path: 'tmp/scale-stack-top.png' })
  await click('angle')
  assert(await page.locator('#building').evaluate((b) => b.classList.contains('on')))
  await page.locator('nav button').nth(3).click()
  await page.fill('input[type=search]', '408')
  await page.press('input[type=search]', 'Enter')
  await page.selectOption('#origin', '0:r9')
  const legs = page.locator('.legs button')
  assert.equal(await legs.count(), 4)
  assert.match(await page.locator('#card strong').innerText(), /Левая лестница.*408/)
  await legs.last().click()
  assert.match(await page.locator('#card p').innerText(), /От лестницы до цели/)
  await page.locator('nav button').first().click()
  await click('edit')
  await page.click('#overlay-panel summary')
  await page.selectOption('#overlay-floor', '3')
  const overlay = page.locator('#floor-overlay')
  assert.equal(await overlay.getAttribute('pointer-events'), 'none')
  assert.equal(await overlay.locator('rect').count(), 2)
  await page.locator('#overlay-opacity').press('End')
  assert.equal(await overlay.getAttribute('opacity'), '0.9')
  // The current floor is selectable even where the comparison overlaps it.
  const xy = await page.locator('#paper').evaluate((p) => {
    const g = p.querySelector(':scope > g'),
      matrix = g.getScreenCTM()
    const s = +p.querySelector('#grid').getAttribute('width')
    return [matrix.e + 23 * s, matrix.f + 24 * s]
  })
  await page.mouse.click(...xy)
  assert.equal(await page.inputValue('#ename'), 'Кабинет')
  await page.screenshot({ path: 'tmp/scale-editor-overlay.png' })
  await page.selectOption('#overlay-floor', '')
  assert.equal(await overlay.count(), 0)
  assert.equal(await page.inputValue('#ename'), 'Кабинет')
  assert(await page.evaluate(() => localStorage.getItem('CollegeMap/v5-audit/project') === null))
  assert.deepEqual(errors, [])
  console.log('Scale, both doors, aligned stairs, top stack and editor overlay OK')
} finally {
  await browser.close()
}

function expectedIssues(plan) {
  return plan.rooms.some(r=>r.name.startsWith('Закрытая зона')) ?
    ['Нет пути от входа · Правая лестница', ...Array(2).fill('Нет пути от входа · Закрытая зона (планировка неизвестна)')] : []
}
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import { initial, journey, validate } from './project.ts'
import { compile } from './plan.ts'

const project = validate(initial())
assert.equal(project.floors.length, 4)
assert.equal(project.floors[3].layout.rooms.find((r) => r.name === 'Кабинет дронов').number, '401')
assert.equal(
  project.floors[1].layout.rooms.some((r) => r.name === 'Проходной кабинет'),
  true,
)
const models = project.floors.map((f) => compile(f.layout))
const start = models[0].cells.get(models[0].entry)
assert(start)
let routes = 0
for (const [i, p] of models.entries()) {
  assert.deepEqual(p.issues, expectedIssues(p))
  for (const r of p.rooms) {
    if (i===2 && r.name.startsWith('Закрытая зона')) {
      assert.equal(journey(models,0,start,i,r).length,0)
      continue
    }
    assert(journey(models, 0, start, i, r).length, `Unreachable: ${i + 1} ${r.name}`)
    routes++
  }
}
const entry = models[0].data.entrance
const fromEntry = (plans) => journey(plans, 0, start, 3, models[3].rooms[0], true)
assert.deepEqual(fromEntry(models)[0].points[0], [entry.x + 0.5, entry.stairs[3]])
const blocked = structuredClone(models[0].data)
blocked.doors = blocked.doors.filter((s) => s[1] !== entry.stairs[1])
assert.deepEqual(fromEntry([compile(blocked), ...models.slice(1)]), [])
for (const [i, plan] of models.entries()) {
  for (const stair of plan.data.stairs) {
    if (!stair.to) continue
    const a = plan.rooms.find((r) => r.id === stair.room).rect
    const b = models[stair.to.level - 1].rooms.find((r) => r.id === stair.to.room).rect
    assert(
      Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]),
      'Landing alignment ' + i,
    )
  }
}
console.log(routes, 'reachable destinations across the full building')
fs.mkdirSync('tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const prior = initial()
  prior.floors[0].layout.rooms[0].name = 'Сохранённый до аудита холл'
  await page.addInitScript((p) => {
    if (!localStorage.getItem('CollegeMap/v5/project'))
      localStorage.setItem('CollegeMap/v5/project', JSON.stringify(p))
  }, prior)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('requestfailed', (r) => errors.push(r.url()))
  const url = new URL(process.argv[2] || './dist/index.html', import.meta.url).href
  await page.goto(url)
  await page.waitForSelector('.row')
  const click = (id) => page.click('#' + id)
  const shot = async (name) => {
    await page.waitForTimeout(550)
    await page.screenshot({ path: 'tmp/v5-' + name + '.png' })
  }
  const floors = page.locator('nav button')
  await shot('first')
  assert.equal(await page.locator('.row').count(), 28)
  assert(await page.locator('.row').filter({ hasText: 'Столовая' }).count())

  for (let i = 0; i < 4; i++) {
    await floors.nth(i).click()
    assert((await page.locator('.row').count()) > 0)
    assert.equal(await floors.nth(i).getAttribute('class'), 'on')
  }
  await shot('fourth')
  await page.fill('input[type=search]', '401')
  await page.press('input[type=search]', 'Enter')
  assert.match(await page.locator('#card strong').innerText(), /401 · Кабинет дронов/)
  await page.selectOption('#origin', '@entrance')
  assert.equal(await page.locator('.legs button').count(), 4)
  await page.locator('.legs button').last().click()
  await shot('route')
  await click('start-walk')
  await page.selectOption('#walk-speed', '4')
  await page.waitForFunction(() => document.querySelector('#walk-progress').value > 0.76)
  await click('walk-pause')
  await shot('walk')
  await click('walk-exit')
  await click('building')
  await shot('stack')
  await page.locator('#spacing input').press('End')
  await shot('stack-spaced')
  await floors.nth(3).click()
  await click('angle')
  await page.waitForTimeout(850)
  const label = page.locator('.tag[title*="401"]')
  const center = async () => {
    const rect = await label.boundingBox()
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  }
  const before = await center()
  await page.mouse.move(918, 199)
  await page.mouse.down()
  await page.mouse.move(1013, 199, { steps: 10 })
  await page.mouse.up()
  await shot('orbit')
  assert((await center())[0] > before[0] + 5, 'Near side of plan should follow rightwards drag')
  await click('top')
  await click('edit')
  await shot('editor')
  assert.match(await page.locator('#checks').innerText(), /✓/)
  await page.evaluate(
    (draft) => localStorage.setItem('CollegeMap/v3/project', JSON.stringify(draft)),
    initial(),
  )
  await click('exchange')
  assert(await page.locator('#legacy-export').isVisible())
  assert(await page.locator('#v5-export').isVisible())
  const event = page.waitForEvent('download')
  await click('legacy-export')
  // Old main profile held a Project with demo=false. Export is read-only.
  assert.match((await event).suggestedFilename(), /draft-v4/)
  await click('exchange-close')
  assert(await page.evaluate(() => !!localStorage.getItem('CollegeMap/v3/project')))
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage.getItem('CollegeMap/v5/project'))),
    prior,
  )
  assert.deepEqual(errors, [])
  const phone = await browser.newPage({
    offline: true,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  })
  await phone.goto(url)
  await phone.locator('nav button').nth(3).tap()
  await phone.waitForTimeout(700)
  await phone.locator('nav button').first().tap()
  await phone.waitForTimeout(650)
  const touchLabel = phone.locator('.tag[title="Главный вход"]')
  const point = async () => {
    const b = await touchLabel.boundingBox()
    return b && [b.x + b.width / 2, b.y + b.height / 2]
  }
  const old = await point()
  assert(old)
  const cdp = await phone.context().newCDPSession(phone)
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', [{ id: 1, x: 110, y: 210 }])
  await send('touchMove', [{ id: 1, x: 150, y: 230 }])
  await send('touchEnd', [])
  await phone.waitForTimeout(800)
  assert((await point())[0] > old[0] + 15)
  const positions = () =>
    phone
      .locator('.tag')
      .evaluateAll((tags) =>
        Object.fromEntries(
          tags.filter((n) => n.getClientRects().length).map((n) => [n.title, [n.offsetLeft, n.offsetTop]]),
        ),
      )
  const panned = await positions()
  await phone.screenshot({ path: 'tmp/v5-phone-panned.png' })
  await send('touchStart', [
    { id: 1, x: 135, y: 230 },
    { id: 2, x: 235, y: 240 },
  ])
  await send('touchMove', [
    { id: 1, x: 112, y: 225 },
    { id: 2, x: 260, y: 245 },
  ])
  await send('touchEnd', [])
  await phone.waitForTimeout(850)
  const zoomed = await positions()
  assert(
    Object.keys(zoomed).some(
      (key) =>
        panned[key] && Math.hypot(zoomed[key][0] - panned[key][0], zoomed[key][1] - panned[key][1]) > 6,
    ),
  )
  await phone.screenshot({ path: 'tmp/v5-phone.png' })
  assert(!await phone.locator('#card').isVisible())
  const angle = async () => {
    const pairs = await positions()
    const a = pairs['Главный вход'], b = pairs['Левая лестница']
    return Math.atan2(a[1]-b[1],a[0]-b[0])
  }
  const initialAngle = await angle()
  await send('touchStart',[{id:1,x:130,y:230},{id:2,x:250,y:230}])
  await send('touchMove',[{id:1,x:138,y:200},{id:2,x:242,y:260}])
  await send('touchEnd',[])
  await phone.waitForTimeout(850)
  assert(await angle() > initialAngle + 0.12)
  const [x,y]=await point()
  await send('touchStart',[{id:1,x,y}])
  await send('touchMove',[{id:1,x:x+28,y}])
  await send('touchEnd',[])
  await phone.waitForTimeout(750)
  assert(!await phone.locator('#card').isVisible())
  assert((await point())[0]>x+12)
  await touchLabel.tap()
  await phone.waitForSelector('#card strong',{timeout:3000})
  await phone.click('#dismiss')
  for(const width of [320,360,390,768,1366,1920]){
    await phone.setViewportSize({width,height:844})
    const controls=await phone.evaluate(()=>['nav','#view','#tools'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()))
    assert(controls.every(box=>box.left>=0 && box.right<=width),String(width))
    assert(controls[0].right<=controls[1].left,String(width))
  }
  await phone.setViewportSize({width:390,height:844})
  await phone.locator('nav button').nth(3).tap()
  await phone.locator('input[type=search]').fill('401')
  await phone.locator('input[type=search]').press('Enter')
  assert.match(await phone.locator('#card strong').innerText(), /Кабинет дронов/)
  console.log('V5 offline floors, routes, walk, camera, touch and editor OK')
} finally {
  await browser.close()
}

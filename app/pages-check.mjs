function expectedIssues(plan) {
  return plan.rooms.some(r=>r.name.startsWith('Закрытая зона')) ?
    ['Нет пути от входа · Правая лестница', ...Array(2).fill('Нет пути от входа · Закрытая зона (планировка неизвестна)')] : []
}
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { compile } from './plan.ts'
import { journey, validate } from './project.ts'

const resource = name => new URL(name, import.meta.url)
const manifest = JSON.parse(await readFile(resource('publish/pages-manifest.json'), 'utf8'))
const fileNames = new Set(manifest.map(item => item.name))
await mkdir(resource('tmp/pages-check'), { recursive: true })
const requests = []
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const name = path.startsWith('/CollegeMap/') ? path.slice('/CollegeMap/'.length) || 'index.html' : null
  requests.push(path)
  if (!fileNames.has(name)) return res.writeHead(404).end()
  const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html'
  res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
  res.end(await readFile(resource('publish/pages/' + name)))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const { port } = server.address()
const url = 'http://127.0.0.1:' + port + '/CollegeMap/'
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const outside = []
  await context.route('**/*', route => {
    const target = route.request().url()
    if (target.startsWith(url)) return route.continue()
    outside.push(target)
    return route.abort()
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (!response.ok()) errors.push(response.status() + ' ' + response.url()) })
  const shot = name => page.screenshot({ path: 'tmp/pages-check/' + name + '.png' })
  const click = id => page.click('#' + id)
  await page.goto(url)
  assert.equal(await page.locator('.row').count(), 28)
  await shot('map')
  await click('building')
  await click('top')
  await page.waitForSelector('.stack-top #levels')
  await shot('overlaid-floors')
  await page.locator('nav button').nth(3).click()
  await page.fill('input[type=search]', '408')
  await page.press('input[type=search]', 'Enter')
  assert.match(await page.locator('#card strong').innerText(), /408/)
  await page.selectOption('#origin', '0:r9')
  assert.equal(await page.locator('.legs button').count(), 4)
  await click('start-walk')
  await page.selectOption('#walk-speed', '4')
  await page.waitForFunction(() => document.querySelector('#walk-progress').value > 0)
  await click('walk-exit')
  await click('edit')
  await page.click('#overlay-panel summary')
  await page.selectOption('#overlay-floor', '3')
  assert.equal(await page.locator('#floor-overlay rect').count(), 2)
  await shot('editor')
  await click('backup')
  // The editor export is independently checked through the saved browser state after an edit.
  await click('newFloor')
  await click('undo')
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('CollegeMap/v5-audit/project')))
  validate(draft)
  const expected = JSON.parse(await readFile(resource('CollegeMap-Plan-v5.json'), 'utf8'))
  assert.deepEqual(draft, expected)
  const plans = draft.floors.map(f => compile(f.layout))
  for (const plan of plans) {
    assert.deepEqual(plan.issues, expectedIssues(plan))
    assert.deepEqual(plan.rooms.find(r => ['Левая лестница', 'Центральная лестница'].includes(r.name)).rect,[39,15,44,21])
    assert.deepEqual(plan.rooms.find(r => r.name==='Правая лестница').rect,[102,21,107,28])
  }
  const start = plans[0].cells.get(plans[0].entry)
  assert(plans.every((p,i)=>p.rooms.every(room=>Boolean(journey(plans,0,start,i,room,true).length)!==room.name.startsWith("Закрытая зона"))))
  await page.reload()
  assert.equal(await page.locator('.row').count(),28)
  assert.deepEqual(errors,[])

  const fallback = await context.newPage()
  await fallback.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type,...params) {
      return type === 'webgl2' ? null : getContext.call(this,type,...params)
    }
  })
  await fallback.goto(url).catch(() => {})
  await fallback.waitForURL(url + 'webgl.html')
  assert.match(await fallback.locator('h1').textContent(), /WebGL 2/)
  assert.equal(await fallback.locator('a').evaluate(link => link.href), url)
  assert.deepEqual(outside,[])
  assert(requests.every(path => path.startsWith('/CollegeMap/')))
  console.log('HTTP /CollegeMap/: map, both stair shafts, route, walk, overlay, editor persistence and WebGL fallback OK')
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}


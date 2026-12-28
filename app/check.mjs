import { v4Floors } from './data/v4-fixture.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, existsSync, copyFileSync, unlinkSync } from 'node:fs'
mkdirSync('tmp', { recursive: true })
const mockScan = !existsSync('dist/second.png')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  // A public checkout tests image loading without shipping an archived floor drawing.
  if (mockScan) copyFileSync('ekeb.png','dist/second.png')
  const p = await browser.newPage({ offline: true, viewport: { width: 1366, height: 768 } })
  const errors = []
  p.on('pageerror', (err) => {
    errors.push(err)
    console.error(err)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 220))
  })
  p.on('requestfailed', (r) => errors.push(r.url()))
  p.setDefaultTimeout(6000)
  await p.addInitScript(() => {
    window.framesLogged = []
    const real = WebGL2RenderingContext.prototype.clear
    WebGL2RenderingContext.prototype.clear = function (...args) {
      if (args[0] & this.COLOR_BUFFER_BIT) window.framesLogged.push(performance.now())
      return real.apply(this, args)
    }
  })
  await p.addInitScript((floors) => {
    if (!localStorage.getItem('CollegeMap/v5-audit/project')) {
      localStorage.setItem('CollegeMap/v5-audit/project', JSON.stringify({ version: 3, demo: false, floors }))
    }
  }, v4Floors)
  await p.goto(new URL(process.argv[2] || './dist/index.html', import.meta.url).href)
  const shot = async (n, wait = 850) => {
    await p.waitForTimeout(wait)
    await p.screenshot({ path: 'tmp/' + n + '.png' })
  }
  await shot('home')
  console.log(p.url(), await p.locator('.row').count())
  assert.equal(await p.locator('.row').count(), 18)
  assert(await p.evaluate(() => !!document.querySelector('canvas').getContext('webgl2')))
  const tag = p.locator('.tag[title="Главный холл"]')
  const pos = async () => {
    const r = await tag.boundingBox()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  const original = await pos()
  await p.click('#labels')
  await p.waitForTimeout(200)
  await p.mouse.move(...original)
  await p.waitForTimeout(180)
  assert.equal(await p.locator('canvas').evaluate((c) => c.style.cursor), 'pointer')
  await p.mouse.click(...original)
  assert.equal(await p.textContent('#card strong'), 'Главный холл')
  await p.click('#reset')
  await p.waitForTimeout(1100)
  await p.evaluate(() => (window.framesLogged = []))
  await p.mouse.move(640, 205)
  await p.mouse.down()
  await p.mouse.move(803, 132, { steps: 15 })
  await p.mouse.up()
  await shot('rotate', 950)
  console.log(
    'rotation',
    await p.evaluate(() => {
      const a = window.framesLogged
      return [a.length, Math.round((1000 * (a.length - 1)) / (a.at(-1) - a[0]))]
    }),
  )
  assert(Math.abs((await pos())[0] - original[0]) > 1)
  await p.click('#top')
  await shot('overhead')
  const top = await pos()
  await p.mouse.move(640, 205)
  await p.mouse.down({ button: 'right' })
  await p.mouse.move(723, 260)
  await p.mouse.up({ button: 'right' })
  await p.waitForTimeout(950)
  assert(Math.abs((await pos())[0] - top[0]) > 50)
  const beforeZoom = await pos()
  await p.click('#plus')
  await p.waitForTimeout(950)
  assert(Math.abs((await pos())[0] - beforeZoom[0]) > 5)
  await p.click('#reset')
  await p.waitForTimeout(1100)
  assert(Math.abs((await pos())[0] - original[0]) < 1)
  await p.locator('.tag[title="Учительская"]').click()
  assert.equal(await p.textContent('#card strong'), 'Учительская')
  await p.keyboard.press('Escape')
  await p.fill('input[type=search]', 'нет совпадений')
  assert.equal(await p.locator('.row').count(), 0)
  await p.fill('input[type=search]', 'стол')
  await p.press('input[type=search]', 'Enter')
  await shot('select')
  assert.equal(await p.textContent('#card strong'), 'Столовая')
  await p.click('.go')
  await shot('path', 1500)
  await p.selectOption('#origin', 'r10')
  await shot('custom', 1500)
  await p.click('#reset')
  await p.click('#building')
  await shot('stack')
  await p.locator('#spacing input').press('End')
  await shot('spaced')
  assert.equal(await p.locator('#levels button:visible').count(), 4)
  await p.click('nav button:nth-of-type(2)')
  await shot('scan')
  assert(await p.locator('#archive').evaluate((i) => i.naturalWidth > 0))
  await p.click('nav button:first-of-type')
  await p.click('#collapse')
  assert(await p.locator('aside').isHidden())
  await p.click('#collapse')
  await p.click('#full')
  console.log('fullscreen', await p.evaluate(() => !!document.fullscreenElement))
  await p.click('#full')
  for (const [width, height] of [
    [1920, 1080],
    [820, 560],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    await shot('view' + width)
    assert(await p.locator('.row').first().isVisible())
    if (width === 820 || width === 1920) {
      await p.locator('.row').filter({ hasText: 'Главный холл' }).click()
      await p.click('.go')
      await shot('route' + width, 1450)
      await p.click('#reset')
    }
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.waitForTimeout(1100)
  const idle = await p.evaluate(() => window.framesLogged.length)
  await p.waitForTimeout(380)
  assert.equal(idle, await p.evaluate(() => window.framesLogged.length))
  const backup = await browser.newPage({ offline: true })
  await backup.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (name, ...args) {
      return name === 'webgl2' ? null : real.call(this, name, ...args)
    }
  })
  await backup.goto(p.url()).catch(() => {})
  await backup.waitForURL('**/classic/index.html', { timeout: 4000 })
  await backup.waitForSelector(existsSync('public/classic/index.html') ? '.row' : 'h1')
  console.log('fallback OK')

  await p.setViewportSize({ width: 1366, height: 820 })
  await p.click('#help')
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, -1], max: [1, 0, 1] },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
  })
  const bytes = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const words = (a) => Buffer.from(new Uint32Array(a).buffer)
  const buffer = Buffer.concat([
    words([0x46546c67, 2, 64 + bytes.length, bytes.length, 0x4e4f534a]),
    bytes,
    words([36, 0x004e4942]),
    Buffer.from(new Float32Array([-1, 0, 1, 1, 0, 1, 0, 0, -1]).buffer),
  ])
  await p.setInputFiles('#file', { name: 'test.glb', mimeType: 'model/gltf-binary', buffer })
  await p.waitForTimeout(750)
  await shot('glb')
  assert.equal(await p.locator('#preview canvas').count(), 1)

  await p.click('#close')
  assert.deepEqual(errors, [])
  console.log('OK')
} finally {
  if (mockScan && existsSync('dist/second.png')) unlinkSync('dist/second.png')
  await browser.close()
}

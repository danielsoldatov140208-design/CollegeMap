import { build } from 'vite'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const url = name => new URL(name, import.meta.url)
const input = JSON.parse(await readFile(url('CollegeMap-Plan-v5.json'), 'utf8'))
const draft = structuredClone(input)
assert.equal(draft.floors.length, 4)
for (const floor of draft.floors) {
  // A drawing or reference image may appear in a future draft. Do not embed it in public output.
  delete floor.scan
  delete floor.image

}

await build({
  root,
  base: './',
  mode: 'pages',
  publicDir: false,
  build: { outDir: 'publish/pages', assetsDir: 'assets', sourcemap: false, modulePreload: false },
  plugins: [{
    name: 'college-map-public-content',
    enforce: 'pre',
    transform(_, id) {
      if (id.endsWith('/CollegeMap-Plan-v5.json')) return JSON.stringify(draft)
    },
    transformIndexHtml(html) {
      return html.replace(
        '<a href="./classic/index.html">Открыть резервную версию</a>',
        '<a href="./webgl.html">WebGL 2</a>',
      )
    },
  }],
})

const folder = name => url('publish/pages/' + name)
await writeFile(folder('.nojekyll'), '')
await writeFile(folder('LICENSES.txt'),await readFile(url('LICENSES.txt')))
await writeFile(folder('webgl.html'), await readFile(url('webgl.html')))

const rootNames = (await readdir(folder(''))).sort()
assert.deepEqual(rootNames, ['.nojekyll', 'LICENSES.txt', 'assets', 'index.html', 'webgl.html'])
const assets = await readdir(folder('assets'))
assert.equal(assets.length, 2)
assert.equal(assets.filter(f => /^index-[\w-]+\.js$/.test(f)).length, 1)
assert.equal(assets.filter(f => /^index-[\w-]+\.css$/.test(f)).length, 1)
const list = ['.nojekyll', 'index.html', ...assets.map(s => 'assets/'+s).sort(), 'webgl.html', 'LICENSES.txt']
const logo = 'data:image/png;base64,' + (await readFile(url('ekeb.png'))).toString('base64')
const rows = []
for (const name of list) {
  const content = await readFile(folder(name))
  assert(!/sourceMappingURL|file:\/\/|C:[\\/](?:Users|Projects)|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]{40,}/iu.test(content.toString('utf8').replaceAll(logo,'')), name)
  rows.push({ name, bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') })
}
await writeFile(url('publish/pages-manifest.json'), JSON.stringify(rows, null, 2) + '\n')
console.table(rows.map(({name,bytes})=>({name,bytes})))


import { build } from 'vite'
import fs from 'node:fs'
await build({ base: './', build: { assetsDir: 'assets', modulePreload: false } })
const html = fs
  .readFileSync('dist/index.html', 'utf8')
  .replace(
    /<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/,
    (_, src) =>
      '<script type="module">' +
      fs.readFileSync('dist/' + src, 'utf8').replaceAll('</script', '<\\/script') +
      '</script>',
  )
  .replaceAll(' crossorigin', '')
fs.writeFileSync('dist/index.html', html)

// The optional historical Canvas package is not distributed with the public sources.
if (!fs.existsSync('dist/classic/index.html')) {
  fs.mkdirSync('dist/classic', { recursive: true })
  fs.writeFileSync('dist/classic/index.html', fs.readFileSync('webgl.html','utf8').replace('href="./"', 'href="../"'))
}

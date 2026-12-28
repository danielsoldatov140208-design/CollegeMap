import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const url='https://danielsoldatov140208-design.github.io/CollegeMap/'
const manifest=JSON.parse(await readFile(new URL('publish/pages-manifest.json',import.meta.url),'utf8'))
for(const item of manifest.filter(item=>item.name!=='.nojekyll')){
  const response=await fetch(new URL(item.name==='index.html'?'./':item.name,url))
  assert.equal(response.status,200,item.name)
  const hash=createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex')
  assert.equal(hash,item.sha256,item.name)
}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 const errors=[], network=new Set()
 page.on('pageerror',e=>errors.push(e.message))
 page.on('requestfailed',r=>errors.push(r.url()))
 page.on('request',r=>network.add(r.url()))
 await page.goto(url)
 assert.equal(page.url(),url)
 assert.equal(await page.locator('.row').count(),28)
 await page.click('#building')
 await page.click('#top')
 await page.waitForSelector('.stack-top #levels')
 assert.equal(await page.locator('#levels button').count(),4)
 await page.locator('nav button').nth(3).click()
 await page.fill('input[type=search]','408')
 await page.press('input[type=search]','Enter')
 assert.match(await page.locator('#card strong').innerText(),/408/)
 await page.selectOption('#origin','0:r9')
 assert.equal(await page.locator('.legs button').count(),4)
 await page.click('#start-walk')
 await page.waitForFunction(()=>document.querySelector('#walk-progress').value>0)
 await page.click('#walk-exit')
 await page.click('#edit')
 await page.click('#overlay-panel summary')
 await page.selectOption('#overlay-floor','3')
 assert.equal(await page.locator('#floor-overlay rect').count(),2)
 await page.click('#newFloor')
 await page.click('#undo')
 const count=await page.evaluate(()=>JSON.parse(localStorage.getItem('CollegeMap/v5-audit/project')).floors.length)
 assert.equal(count,4)
 assert.deepEqual(errors,[])
 assert([...network].every(target=>target.startsWith(url)))
 console.log('Public HTTPS, deployment file hashes, map, four floors, left stairs, walk and editor verified')
}finally{await browser.close()}


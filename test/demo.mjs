// Run against a fresh "npm run demo". Only the fictional local installation is accepted.
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {guides} from '../scripts/demo.mjs'

const baseURL = 'http://127.0.0.1:8787'
const catalog = await (await fetch(baseURL+'/api/public',{redirect:'error'})).json()
assert.equal(catalog.site.name,'Cove Ferry')
assert.deepEqual(catalog.articles.map(a=>a.slug).sort(),guides.map(a=>a.slug).sort())
const browser = await chromium.launch()
const desktop = {width:1280,height:800}
const mobile = {width:390,height:844}
const dir = 'test-results/story'
await mkdir(dir,{recursive:true})
const shot = (page,name) => page.screenshot({path:dir+'/'+name+'.jpg',type:'jpeg',quality:90})
try {
  const reader = await browser.newPage({baseURL,viewport:desktop})
  const editor = await browser.newPage({baseURL,viewport:desktop})
  await reader.goto('/')
  await reader.locator('search').waitFor()
  await shot(reader,'desktop-home')
  await reader.locator('#query').fill('sailng')
  await reader.locator('#results a').first().click()
  assert.equal(reader.url(),baseURL+'/a/change-sailing')
  const answer = reader.locator('.prose')
  assert.match(await answer.innerText(),/30 minutes/)
  await editor.goto('/studio')
  await editor.locator('#key').fill('cove-ferry-demo-only-never-use-live')
  await editor.locator('#login button[data-t=enter]').click()
  await editor.locator('#articles button').filter({hasText:guides[0].title}).press('Enter')
  await editor.locator('#title:focus').waitFor()
  const body = editor.locator('#body')
  await body.fill((await body.inputValue()).replace('30 minutes','45 minutes'))
  await editor.locator('#save').click()
  await editor.locator('#save:disabled').waitFor()
  await reader.reload()
  assert.match(await answer.innerText(),/30 minutes/)
  await editor.locator('#preview').click()
  await editor.locator('#reviewBody').getByText(/45 minutes/).first().waitFor()
  await shot(editor,'desktop-preview')
  await editor.locator('#publish').click()
  await editor.locator('#copy:enabled').waitFor()
  assert.equal(await editor.locator('#live').getAttribute('href'),'/a/change-sailing')
  await reader.setViewportSize(mobile)
  await reader.reload()
  await reader.locator('.vote').waitFor()
  assert.match(await answer.innerText(),/45 minutes/)
  await shot(reader,'mobile-answer')
  const plain = await browser.newPage({baseURL,javaScriptEnabled:false,viewport:mobile})
  await plain.goto('/a/change-sailing#section-1')
  assert.equal(await plain.locator('#section-1').innerText(),'Choose a new time')
  assert.match(await plain.locator('.prose').innerText(),/45 minutes/)
  console.log('Same link, 30 before publication and 45 after, with and without JavaScript.')
} finally {
  await browser.close()
}

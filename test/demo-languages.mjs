// Run against a fresh "npm run demo -- --languages", as CI does: Cove Ferry in English with some guides in Spanish and German.
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {guides, translations, welcomes, revision, keys} from '../scripts/demo.mjs'
import {devices, capture, ready} from './ferry.mjs'

const baseURL = 'http://127.0.0.1:8787'
const catalog = async lang => (await fetch(baseURL+'/api/public?lang='+lang,{redirect:'error'})).json()
const english = await catalog('en')
assert.deepEqual(english.articles.map(a => a.slug).sort(), guides.map(a => a.slug).sort())
assert(english.articles.find(a => a.slug === revision.slug).body.endsWith(revision.to))
for (const [lang,texts] of Object.entries(translations)) {
  const {site,articles} = await catalog(lang)
  assert.deepEqual([site.locale,site.description,site.untranslated], [lang,welcomes[lang],guides.length-Object.keys(texts).length])
  assert.deepEqual(articles.map(a => a.slug).sort(), Object.values(texts).map(a => a.slug).sort())
}
// An agent is told which translations to write: the dog guide is behind in Spanish and missing in German.
const {result} = await (await fetch(baseURL+'/mcp', {method:'POST', redirect:'error',
  headers:{Authorization:'Bearer '+keys.agent,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_behind',arguments:{}}})})).json()
const tasks = JSON.parse(result.content[0].text)
assert.equal(tasks.length, 13)
assert.deepEqual(tasks.filter(task => task.original.url === baseURL+'/a/'+revision.slug).map(task => [task.lang,!!task.translation,task.fields]),
  [['es',true,['opening']],['de',false,undefined]])
assert.equal(tasks.filter(task => task.translation).length, 1)

await mkdir('test-results',{recursive:true})
const browser = await chromium.launch()
try {
  for (const [device,width,height] of devices) {
    const page = await browser.newPage({baseURL,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile'})
    page.setDefaultTimeout(12000)
    await page.goto('/de/')
    await ready(page)
    assert.equal(await page.locator('html').getAttribute('lang'), 'de')
    assert.equal(await page.locator('#description').innerText(), welcomes.de)
    assert.deepEqual(await page.locator('.languages > *').allInnerTexts(), ['English','Español','Deutsch'])
    assert.equal(await page.locator('.elsewhere').innerText(), '7 weitere Anleitungen auf Englisch.')
    assert.deepEqual((await page.locator('.group .entry').allInnerTexts()).sort(), Object.values(translations.de).map(a => a.title).sort())
    await capture(page, device+'-demo-home-de')
    await page.goto('/es/')
    await ready(page)
    assert.equal(await page.locator('.elsewhere').innerText(), '5 guías más en inglés.')
    // Studio shows where each language of a guide stands, a waiting draft of an original included.
    await page.goto('/studio')
    await page.locator('#key').fill(keys.editor)
    await page.locator('#login button[data-t=enter]').click()
    await page.locator('#workspace').waitFor()
    if (!await page.locator('#new').isVisible()) await page.locator('#library summary').click()
    const chips = slug => page.locator('#articles button').filter({hasText:guides.find(a => a.slug === slug).title}).locator('.chip').allInnerTexts()
    assert.deepEqual(await chips(revision.slug), ['EN · Published','ES · Behind','DE · Missing'])
    assert.deepEqual(await chips('bikes'), ['EN · Draft · previous version live','ES · Published','DE · Published'])
    await capture(page, device+'-demo-studio-languages')
    await page.close()
    console.log(device+' three-language demo walkthrough passed')
  }
} finally {
  await browser.close()
}

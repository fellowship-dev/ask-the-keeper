// Run against a fresh "npm run demo", as CI does. Only the fictional local installation is accepted.
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {agent, agentDraft, guides, keys} from '../scripts/demo.mjs'
import {capture} from '../scripts/capture.mjs'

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
// A long Spanish guide served to one page only. The demo keeps its nine guides.
const spanish = {id:'es',slug:'cambiar-zarpe',keywords:'',updated:Date.UTC(2026,11,23),
  category:'Pasajes, cambios y devoluciones durante la temporada alta',
  title:'¿Cómo cambio la fecha y la hora de mi zarpe si viajo con bicicleta, mascota y un pasaje de ida y vuelta en temporada alta?',
  body:'Puedes mover tu pasaje a otro zarpe hasta **30 minutos antes de la salida**.\n\n## Elige una nueva fecha y hora de zarpe\n- Abre **Mis viajes** y selecciona tu pasaje.\n- Elige **Cambiar zarpe** y escoge un horario.\n- Revisa la diferencia de precio y confirma.\n\n!flow Cambiar un zarpe | Abre Mis viajes | Elige una nueva salida | Descarga tu nuevo pase\n\n## Descarga tu nuevo pase de abordaje antes de viajar\nTu nuevo pase reemplaza al original. Si lo guardaste en tu teléfono, descarga el nuevo antes de viajar.'}
const acts = '.crumbs a,article h1,article summary,article details a,.tools button,.prose h2,.vote button'
const fits = (page,width) => page.evaluate(([acts,width]) => [...document.querySelectorAll(acts)].every(el => {
  const box = el.getBoundingClientRect()
  return box.left >= 0 && box.right <= width
}),[acts,width])
const lines = el => {
  const range = document.createRange()
  range.selectNodeContents(el)
  return range.getClientRects().length
}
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
  await editor.locator('#login',{hasText:'Studio does not store this key.'}).waitFor()
  await editor.locator('#key').fill(keys.editor)
  await editor.locator('#login button[data-t=enter]').click()
  // Studio opens on the guide the agent revised last.
  await editor.locator('#lastChange',{hasText:'Draft saved by the agent key'}).waitFor()
  const change = await editor.locator('#lastChange').innerText()
  for (const text of [agentDraft.reason,...agentDraft.sources]) assert(change.includes(text))
  assert.match(await editor.locator('#body').inputValue(),/eight bikes/)
  assert.match(catalog.articles.find(a=>a.slug===agentDraft.slug).body,/six bikes/)
  await editor.locator('#past summary').click()
  await editor.locator('#changes li',{hasText:'Published by the editor key'}).waitFor()
  assert.equal(await editor.locator('#changes>li').count(),3)
  await editor.locator('#lastChange').waitFor({state:'hidden'})
  await editor.locator('#past').scrollIntoViewIfNeeded()
  await shot(editor,'desktop-agent-draft')
  await editor.locator('#preview').click()
  await editor.locator('#reviewChanges>li',{hasText:agentDraft.reason}).waitFor()
  await editor.locator('#reviewChanges').scrollIntoViewIfNeeded()
  await shot(editor,'desktop-agent-review')
  await editor.locator('#back').click()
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
  const visitor = await browser.newPage({baseURL,permissions:['clipboard-read','clipboard-write']})
  await visitor.route('**/api/public',route=>route.fulfill({json:{...catalog,site:{...catalog.site,locale:'es'},articles:[spanish,...catalog.articles]}}))
  await visitor.route('**/api/events',route=>route.fulfill({status:204}))
  for (const size of [{...mobile,width:320},mobile,desktop]) {
    const {width} = size
    await visitor.setViewportSize(size)
    await visitor.goto('/a/'+spanish.slug)
    const copy = visitor.locator('.tools button')
    await copy.waitFor()
    await capture(visitor,'test-results/es-'+width+'.jpg')
    assert.equal(await visitor.locator('article h1').innerText(),spanish.title)
    assert(await fits(visitor,width),'A control leaves the screen at '+width)
    if (size === desktop) continue
    const topic = visitor.locator('.crumbs a').last()
    assert.equal(await topic.innerText(),spanish.category)
    assert(await topic.evaluate(lines) > 1 && await visitor.locator('article h1').evaluate(lines) > 1)
    assert(await topic.evaluate(el => el.previousElementSibling.getBoundingClientRect().bottom > el.getBoundingClientRect().top),'The separator is left behind at '+width)
    await visitor.locator('article summary').click()
    await visitor.locator('article details a',{hasText:'Elige una nueva fecha y hora de zarpe'}).click()
    await visitor.waitForURL('**#section-1')
    await capture(visitor,'test-results/es-'+width+'-section.jpg')
    assert(await fits(visitor,width),'A section link leaves the screen at '+width)
    await visitor.bringToFront()
    await copy.click()
    await visitor.waitForFunction(() => navigator.clipboard.readText().then(text => text === location.href))
    await visitor.locator('article').evaluate(el => { el.style.width = '480px' })
    assert.equal(await fits(visitor,width),false,'An oversized article passed at '+width)
  }
  console.log('A long Spanish guide fits 320, 390 and 1280 pixels, and an oversized article is caught.')
  // The demo's check interval is one minute. Reload in Studio keeps the key.
  const parking = guides.find(a=>a.slug==='parking')
  const {articles} = await (await fetch(baseURL+'/api/manage',{headers:{Authorization:'Bearer '+keys.editor}})).json()
  await delay(Math.max(0,articles.find(a=>a.slug===parking.slug).published+61000-Date.now()))
  await editor.locator('#reload').click()
  const entry = editor.locator('#articles button').filter({hasText:parking.title})
  await entry.locator('strong',{hasText:'Check due'}).waitFor()
  // One press shows only the guides that need a check. A second shows them all again.
  const total = await editor.locator('#articles button').count()
  const drafts = editor.locator('#waiting [data-need=draft]'), dues = editor.locator('#waiting [data-need=due]')
  await drafts.click()
  assert.equal(await editor.locator('#articles button').count(),Number((await drafts.innerText()).split(' · ')[1]))
  assert(await editor.locator('#articles button').count() < total)
  await dues.press('Enter')
  assert.equal(await dues.getAttribute('aria-pressed'),'true')
  assert(await dues.evaluate(el => el === document.activeElement))
  assert.equal(await editor.locator('#articles button').count(),await editor.locator('#articles strong').count())
  await shot(editor,'desktop-waiting')
  await dues.click()
  assert.equal(await editor.locator('#articles button').count(),total)
  // A guide saved for the first time is in the list, whatever was selected before.
  await dues.click()
  await editor.locator('#new').click()
  for (const [field,text] of [['title','Is there a lost and found?'],['body','Ask at the ticket counter.'],['category','At the pier']]) await editor.locator('#'+field).fill(text)
  await editor.locator('#save').click()
  await editor.locator('#articles button',{hasText:'Is there a lost and found?'}).waitFor()
  assert.equal(await editor.locator('#articles button').count(),total+1)
  await entry.click()
  await editor.locator('#due').waitFor()
  assert.equal(await editor.locator('#title').getAttribute('aria-describedby'),'state due')
  await shot(editor,'desktop-due')
  await editor.locator('#correct').click()
  await editor.locator('#correctReason').fill('Compared with the signs at the market car park')
  await editor.locator('#correctSources').fill('Harbour notice 12')
  await editor.locator('#correctForm button').click()
  await editor.locator('#message',{hasText:'Check recorded'}).waitFor()
  assert(await editor.locator('#due').isHidden())
  await editor.locator('#lastChange',{hasText:'Checked by the editor key'}).waitFor()
  await editor.locator('#trail').scrollIntoViewIfNeeded()
  await shot(editor,'desktop-checked')
  // An agent names what the guide rests on. When that changes, Studio says what and why.
  const tool = agent(new URL(baseURL),keys.agent)
  const source = 'ferry:docs/harbour-notice.md'
  const {id} = articles.find(a=>a.slug===parking.slug)
  await tool('record_check',{id,reason:'Compared with the harbour notice',relies:[{source,revision:'12'}]})
  const recorded = await tool('record_source',{source,revision:'13',reason:'The market car park closes on Sundays'})
  assert.deepEqual(recorded.guides.map(a=>a.slug),[parking.slug])
  await editor.locator('#reload').click()
  await entry.locator('strong',{hasText:'Check due'}).waitFor()
  await entry.click()
  await editor.locator('#sourceChanges').waitFor()
  assert.equal(await editor.locator('#sourceChanges').innerText(),
    'Changed since this guide was last confirmed: ferry:docs/harbour-notice.md (The market car park closes on Sundays)')
  await shot(editor,'desktop-source-changed')
  await editor.locator('#correct').click()
  await editor.locator('#correctReason').fill('Read notice 13. The guide says nothing about Sundays')
  await editor.locator('#correctForm button').click()
  await editor.locator('#message',{hasText:'Check recorded'}).waitFor()
  assert(await editor.locator('#sourceChanges').isHidden())
  await tool('record_source',{source,revision:'14',reason:'The market car park closes on Mondays'})
  await editor.locator('#reload').click()
  await entry.click()
  await editor.locator('#sourceChanges',{hasText:'Mondays'}).waitFor()
  await editor.setViewportSize({width:390,height:844})
  assert(await editor.evaluate(() => document.documentElement.scrollWidth <= innerWidth),'A changed source leaves the screen at 390')
  await shot(editor,'mobile-source-changed')
  await editor.setViewportSize(desktop)
  console.log('An agent draft with its reason, a guide that came due and its recorded check.')
} finally {
  await browser.close()
}

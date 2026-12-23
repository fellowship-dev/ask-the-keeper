import {originals, translated, german} from './ferry.mjs'
import {guides} from '../scripts/demo.mjs'
import {capture as screenshot} from '../scripts/capture.mjs'
import {strings} from '../public/strings.js'
// Cove Ferry in Spanish, with two guides also in English and in German, and a description of its own in each.
// Run against its own isolated Wrangler local database started with LANGUAGES "es,en,de".
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8789')
assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
const token = process.env.EDITOR_TOKEN
assert(token, 'EDITOR_TOKEN is required')
await mkdir('test-results', {recursive:true})

const descriptions = {es:'Pasajes, embarque y viajes entre las islas.', en:'Tickets, boarding and travel around the islands.',
  de:'Fahrkarten, Einstieg und Reisen zwischen den Inseln.'}
const [salida] = originals
const abfahrt = german[salida.slug]
const sailing = guides.find(guide => guide.slug === translated[salida.slug])

async function manage(data) {
  const response = await fetch(new URL('/api/manage',base), {
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
    method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
  })
  assert(response.ok, 'Fixture request failed ('+response.status+')')
  return response.json()
}
const publish = async data => {
  const {id,version} = (await manage({action:'save',article:data})).article
  return (await manage({action:'publish',id,version})).article
}
const catalog = async lang => (await fetch(new URL('/api/public?lang='+lang,base))).json()
if (!(await catalog('es')).articles.length) {
  for (const guide of originals.toReversed()) {
    const {id:translates,publishedVersion:basis} = await publish(guide)
    const english = guides.find(item => item.slug === translated[guide.slug])
    if (english) await publish({...english,translates,lang:'en',basis})
    if (german[guide.slug]) await publish({...german[guide.slug],translates,lang:'de',basis})
  }
  const {site} = await manage()
  await manage({action:'branding',site:{...site,support:'https://example.org/contact',
    i18n:{en:{description:descriptions.en},de:{description:descriptions.de}}}})
}
for (const lang of ['en','de']) assert.equal((await catalog(lang)).site.untranslated, originals.length-2)

const capture = (page,name) => screenshot(page,'test-results/'+name+'.jpg')
// Count replacements of the reader's content after the Worker's HTML arrived.
const watch = page => page.addInitScript(() => {
  window.rerenders = 0
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(changes => { window.rerenders += changes.length })
    .observe(document.getElementById('content'), {childList:true}))
})
const ready = page => page.locator('search:not([hidden])').waitFor()
const other = (page,lang) => page.locator('.languages a[lang='+lang+']')
const counted = (page,event) => page.waitForRequest(request => request.url().endsWith('/api/events') && request.postDataJSON().event === event)

// Nothing on a German page is left in another language, and no value is missing.
const foreign = ['en','es'].flatMap(lang => Object.entries(strings[lang]))
  .filter(([key,value]) => key !== 'language' && value.trim().length > 3).map(([,value]) => value.trim())
async function allGerman(page) {
  const text = await page.locator('body').innerText()
  assert.doesNotMatch(text, /undefined|\bnull\b|NaN/)
  for (const value of foreign) assert(!text.includes(value), 'A German page says “'+value+'”')
  assert.equal(await page.locator('html').getAttribute('lang'), 'de')
}
const fits = (page,selector) => page.locator(selector).evaluateAll(nodes => nodes.every(node => {
  const {left,right} = node.getBoundingClientRect()
  return left >= 0 && right <= innerWidth
}))

async function walk(page, plain, device) {
  // The German home is the Worker's HTML, with German words, its own description and the guides it lacks counted.
  await plain.goto('/de/')
  const served = await plain.locator('#content').innerHTML()
  assert.equal(await plain.locator('.group .entry').count(), 2)
  assert.equal(await plain.locator('noscript').innerText(), strings.de.noScript)
  await page.goto('/de/')
  await ready(page)
  assert.equal(await page.locator('#content').innerHTML(), served)
  assert.equal(await page.evaluate(() => window.rerenders), 0)
  assert.equal(await page.locator('#question').innerText(), 'Wie können wir Ihnen helfen?')
  assert.equal(await page.locator('#description').innerText(), descriptions.de)
  assert.deepEqual(await page.locator('.languages > *').allInnerTexts(), ['Español','English','Deutsch'])
  assert.equal(await page.locator('.languages [aria-current]').innerText(), 'Deutsch')
  assert.equal(await page.locator('.elsewhere').innerText(), '2 weitere Anleitungen auf Español.')
  assert.equal(await page.locator('.elsewhere a').getAttribute('href'), '/')
  assert.equal(await page.locator('.contact').innerText(), 'Support kontaktieren ↗')
  assert.equal(await page.locator('footer').innerText(), 'Erstellt mit Ask the Keeper')
  assert.equal(await page.title(), 'Hilfecenter · Cove Ferry')
  await allGerman(page)
  assert(await fits(page,'nav > *, .languages > *, #hero h1, #description, .entry, .group h2'), 'The German home stays inside the screen')
  await capture(page, device+'-home-de')

  // Search follows the German rules: the word inside a compound finds the guide, and the count names the language.
  const input = page.locator('#query')
  assert.equal(await input.getAttribute('placeholder'), 'Anleitungen durchsuchen')
  await input.fill('salida')
  await page.locator('#results button').waitFor()
  assert.equal(await page.locator('#status').innerText(), 'Keine Treffer. Versuchen Sie es mit weniger Wörtern.')
  assert.equal(await page.locator('#results button').innerText(), 'Suche löschen')
  const search = counted(page,'search')
  for (const query of ['Fahrplanaenderung','Änderung']) {
    await input.fill(query)
    await page.locator('#results a').first().waitFor()
    assert.equal(await page.locator('#results a').count(), 1, query)
    assert.equal(await page.locator('#status').innerText(), '1 Treffer')
  }
  const first = page.locator('#results a').first()
  assert.equal(await first.getAttribute('href'), '/de/a/'+abfahrt.slug)
  await allGerman(page)
  await capture(page, device+'-search-de')
  await first.click()
  assert.deepEqual((await search).postDataJSON(), {event:'search',topic:'other',lang:'de'})
  await page.waitForURL('**/de/a/'+abfahrt.slug)
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('article h1').innerText(), abfahrt.title)
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), base.origin+'/de/a/'+abfahrt.slug)
  assert.equal(await other(page,'es').getAttribute('href'), '/a/'+salida.slug)
  assert.equal(await other(page,'en').getAttribute('href'), '/en/a/'+sailing.slug)
  assert.equal(await page.locator('.crumbs .back').getAttribute('href'), '/de/')
  assert.equal(await page.locator('.vote p').innerText(), 'War diese Anleitung hilfreich?')
  assert.deepEqual(await page.locator('.vote button').allInnerTexts(), ['Ja','Nein'])
  assert.equal(await page.locator('.tools button').innerText(), 'Link kopieren')
  assert.match(await page.locator('.tools small').innerText(), /^Aktualisiert am \d\d\.\d\d\.\d{4}$/)

  // The same guide opened directly is the Worker's HTML too, and its long words stay inside the screen.
  await plain.goto('/de/a/'+abfahrt.slug)
  const prose = await plain.locator('.prose').innerHTML()
  for (const [code,path] of [['de','/de/a/'+abfahrt.slug],['es','/a/'+salida.slug],['en','/en/a/'+sailing.slug],['x-default','/a/'+salida.slug]]) {
    assert.equal(await plain.locator('link[hreflang='+code+']').getAttribute('href'), base.origin+path)
  }
  await page.goto('/de/a/'+abfahrt.slug)
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('.prose').innerHTML(), prose)
  assert.equal(await page.evaluate(() => window.rerenders), 0)
  await allGerman(page)
  assert(await fits(page,'nav > *, .crumbs a, article h1, .prose h2, .prose li, .prose p, .tools > *, .vote > *'), 'The German guide stays inside the screen')
  await capture(page, device+'-article-de')
  await page.locator('.prose h2').last().evaluate(heading => heading.scrollIntoView())
  await capture(page, device+'-article-de-words')
  await page.locator('.vote button').first().click()
  await page.locator('.vote p',{hasText:'Vielen Dank für Ihre Rückmeldung!'}).waitFor()

  // The switcher names three languages and lands on the same guide in each.
  await other(page,'en').click()
  await page.waitForURL('**/en/a/'+sailing.slug)
  await other(page,'de').click()
  await page.waitForURL('**/de/a/'+abfahrt.slug)
  await other(page,'es').click()
  await page.waitForURL(base.origin+'/a/'+salida.slug)
  await page.locator('.vote').waitFor()
  assert.deepEqual(await page.locator('.languages > *').allInnerTexts(), ['Español','English','Deutsch'])
  assert.equal(await page.locator('.languages [aria-current]').innerText(), 'Español')
  assert.equal(await other(page,'de').getAttribute('href'), '/de/a/'+abfahrt.slug)
  await capture(page, device+'-switcher-three')

  // A guide with no German translation offers the German home. Each home has its own description.
  await page.goto('/a/mascotas')
  await page.locator('.vote').waitFor()
  await other(page,'de').click()
  await page.waitForURL(base.origin+'/de/')
  await other(page,'en').click()
  await page.waitForURL(base.origin+'/en/')
  await ready(page)
  assert.equal(await page.locator('#description').innerText(), descriptions.en)
  assert.equal(await page.locator('.elsewhere').innerText(), '2 more guides in Español.')
  await other(page,'es').click()
  await page.waitForURL(base.origin+'/')
  await ready(page)
  assert.equal(await page.locator('#description').innerText(), descriptions.es)
  assert.equal(await page.locator('.elsewhere').count(), 0)
  // A search in the default language names no language.
  const unnamed = counted(page,'search')
  await page.locator('#query').fill('bicicleta')
  await page.locator('#results a').first().waitFor()
  await page.locator('#query').press('Enter')
  assert.deepEqual((await unnamed).postDataJSON(), {event:'search',topic:'other'})
  assert.deepEqual(await page.context().cookies(), [])

  // Without JavaScript the three links still switch.
  await plain.goto('/de/a/'+german.bicicletas.slug)
  assert.equal(await plain.locator('article h1').innerText(), german.bicicletas.title)
  await other(plain,'en').click()
  await plain.waitForURL('**/en/a/bikes')
  await other(plain,'de').click()
  await plain.waitForURL('**/de/a/'+german.bicicletas.slug)
  await plain.locator('.crumbs .back').click()
  await plain.waitForURL(base.origin+'/de/')
  assert.equal(await plain.locator('#description').innerText(), descriptions.de)
  await other(plain,'es').click()
  await plain.waitForURL(base.origin+'/')
  assert.equal(await plain.locator('.group .entry').count(), originals.length)
}

const browser = await chromium.launch()
try {
  for (const [device,width,height] of [['desktop',1280,800],['mobile',390,844]]) {
    const options = {baseURL:base.origin,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile'}
    const errors = []
    const page = await browser.newPage(options)
    page.setDefaultTimeout(12000)
    page.on('pageerror',error => errors.push(error.message))
    await watch(page)
    const plain = await browser.newPage({...options,javaScriptEnabled:false})
    plain.setDefaultTimeout(12000)
    await walk(page,plain,device)
    assert.deepEqual(errors,[])
    await plain.close()
    await page.close()
    console.log(device+' three-language walkthrough passed')
  }
} finally {
  await browser.close()
}

import {originals, translated, german, ferry, devices, capture, ready, other, readers} from './ferry.mjs'
import {guides} from '../scripts/demo.mjs'
import {strings, shipped} from '../public/strings.js'
import {copy} from '../public/copy.js'
// Cove Ferry in Spanish, with two guides also in English and in German, and a description of its own in each.
// Run against its own isolated Wrangler local database started with LANGUAGES "es,en,de".
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const {base, token, manage, save, publish, catalog} = await ferry(8789)

const descriptions = {es:'Pasajes, embarque y viajes entre las islas.', en:'Tickets, boarding and travel around the islands.',
  de:'Fahrkarten, Boarding und Reisen zwischen den Inseln.'}
const [salida] = originals
const abfahrt = german[salida.slug]
const sailing = guides.find(guide => guide.slug === translated[salida.slug])

if (!(await catalog('es')).articles.length) {
  for (const guide of originals.toReversed()) {
    const {id:translates,publishedVersion:basis} = await publish(await save(guide))
    const english = guides.find(item => item.slug === translated[guide.slug])
    if (english) await publish(await save({...english,translates,lang:'en',basis}))
    if (german[guide.slug]) await publish(await save({...german[guide.slug],translates,lang:'de',basis}))
  }
  const {site} = await manage()
  await manage({action:'branding',site:{...site,support:'https://example.org/contact',
    i18n:{en:{description:descriptions.en},de:{description:descriptions.de}}}})
}
for (const lang of ['en','de']) assert.equal((await catalog(lang)).site.untranslated, originals.length-2)

const counted = (page,event) => page.waitForRequest(request => request.url().endsWith('/api/events') && request.postDataJSON().event === event)

// Nothing on a German page is left in another language, and no value is missing.
const foreign = ['en','es'].flatMap(lang => Object.entries(strings[lang]))
  .filter(([key,value]) => !['language',...shipped].includes(key) && value.trim().length > 3).map(([,value]) => value.trim())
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
  assert.equal(await page.locator('.elsewhere').innerText(), '2 weitere Anleitungen auf Spanisch.')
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
  assert.equal(await page.locator('#status').innerText(), 'Keine Anleitung gefunden. Suchen Sie nach dem Namen des gesuchten Elements oder nach der gewünschten Aktion.')
  assert.equal(await page.locator('#results button').innerText(), 'Suche löschen')
  // Without a full match the support link stands last, within reach of the arrow keys. Following it counts the search at once.
  const support = page.locator('#results .contact')
  assert.equal(await support.getAttribute('href'), 'https://example.org/contact')
  assert.equal(await support.innerText(), 'Support kontaktieren ↗')
  assert(await fits(page,'#results > *'), 'The support link stays inside the screen')
  await capture(page, device+'-no-match-de')
  await input.press('ArrowUp')
  assert(await support.evaluate(el => el === document.activeElement))
  await page.keyboard.press('Escape')
  assert.equal(await support.count(), 0)
  await page.route('https://example.org/**', route => route.fulfill({status:204}))
  await input.fill('Museum Fahrplan')
  await page.locator('#results .entry').waitFor()
  assert.equal(await page.locator('#results > :last-child').getAttribute('class'), 'contact')
  await Promise.all([page.waitForRequest(request => request.url().endsWith('/api/events') && request.postDataJSON().event === 'miss',{timeout:1200}), support.click()])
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
  assert.equal(await page.locator('.elsewhere').innerText(), '2 more guides in Spanish.')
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

// Studio in German for a person whose browser asks for German, on a site whose default is Spanish: the library and a guide,
// a translation that fell behind, the interface language chosen in Settings and a name for each language.
async function studio(page, device) {
  const t = key => copy[key][2]
  const message = key => page.locator('#message',{hasText:t(key)}).waitFor()
  const library = async () => { if (!await page.locator('#new').isVisible()) await page.locator('#library summary').click() }
  const chips = () => page.locator('#articles button').filter({hasText:salida.title}).locator('.chip')
  const signIn = async () => {
    await page.goto('/studio')
    await page.locator('#key').fill(token)
    await page.locator('#login button[data-t=enter]').click()
    await page.locator('#workspace').waitFor()
    await page.locator('main:not([inert])').waitFor()
  }
  // Every fixed label is the German one, no value is missing and nothing leaves the screen.
  const allGerman = async () => {
    assert.equal(await page.locator('html').getAttribute('lang'), 'de')
    const labels = await page.locator('[data-t]:visible:not(#preview)').evaluateAll(nodes => nodes.map(node => [node.dataset.t,node.textContent]))
    assert(labels.length > 10)
    for (const [key,text] of labels) assert.equal(text, t(key), key)
    assert.doesNotMatch(await page.locator('body').innerText(), /undefined|\bnull\b|NaN/)
    assert(await fits(page,'header > *, #settings, #settings > *, #tabs button, .chip, #state, #due, #behind, #waiting button, #original, .tools button, .actions button, #onward button, #sharing .row > *, dialog[open] button, dialog[open] label'), 'German Studio stays inside the screen')
  }
  await signIn()
  await library()
  await page.locator('#articles button').filter({hasText:salida.title}).click()
  await page.locator('#title:focus').waitFor()
  assert.equal(await page.locator('#state').innerText(), t('published'))
  assert.equal(await page.locator('#preview').innerText(), t('preview'))
  // With the languages above the editor it is taller than the screen, and its actions are still in sight.
  assert.deepEqual(await page.locator('#preview').evaluate(el => [scrollY,el.getBoundingClientRect().bottom <= innerHeight]), [0,true])
  assert.deepEqual(await page.locator('#tabs button').evaluateAll(tabs => tabs.map(tab => tab.firstChild.textContent)), ['Español','English','Deutsch'])
  await library()
  assert.equal(await page.locator('#filter').getAttribute('placeholder'), t('filter'))
  await allGerman()
  await capture(page, device+'-studio-de', true)

  // A saved draft of a published original shows on its chip. Publishing it leaves both translations behind, and the review says so.
  await page.locator('#body').fill(await page.locator('#body').inputValue()+'\n\nRevisado en '+device+'.')
  assert.equal(await page.locator('#preview').innerText(), t('reviewPublish'))
  await page.locator('#save').click()
  await message('saved')
  await library()
  assert.equal(await chips().first().innerText(), 'ES · '+t('revision'))
  assert.equal(await chips().first().getAttribute('aria-label'), 'Spanisch · '+t('revision'))
  await page.locator('#preview').click()
  await page.locator('#publicNote',{hasText:t('behindNote')+'Englisch, Deutsch.'}).waitFor()
  assert.equal(await page.locator('#review .primary:visible').count(), 1)
  await allGerman()
  // Another guide waits, so the reviewer is offered it, in words that fit.
  const extra = await save({title:'¿Hay cafetería a bordo?',body:'Sí, en la cubierta principal.',category:salida.category})
  await page.locator('#publish').click()
  await message('published')
  await page.locator('#next:focus').waitFor()
  assert.equal(await page.locator('#next').innerText(), t('nextDraft').replace('{count}','1'))
  await allGerman()
  await capture(page, device+'-studio-de-next')
  await manage({action:'delete',id:extra.id,version:extra.version})
  await library()
  assert.deepEqual(await chips().allInnerTexts(), ['ES · '+t('published'),'EN · '+t('behind'),'DE · '+t('behind')])
  // On the original, one line names the translations that are behind and opens each.
  assert.equal(await page.locator('#behindTabs').innerText(), t('behindTabs')+'Englisch, Deutsch')
  await page.locator('#behindTabs a',{hasText:'Deutsch'}).click()
  await page.locator('#match').waitFor()
  assert.equal(await page.locator('#tabs button[aria-current]').evaluate(tab => tab.firstChild.textContent), 'Deutsch')
  assert.equal(await page.locator('#title').inputValue(), abfahrt.title)
  assert.equal(await page.locator('#behind').innerText(), t('behindOriginal'))
  assert.equal(await page.locator('#originalLabel').innerText(), t('original')+' · Español')
  assert.equal(await page.locator('#originalNote').innerText(), t('behindHelp'))
  await page.locator('#originalChanges',{hasText:t('changedIn')}).waitFor()
  assert.equal(await page.locator('#originalChanges').innerText(), t('changedIn')+'Elige un nuevo horario')
  assert.equal((await page.locator('#followsLabel').innerText()).trim(), t('follows'))
  assert.equal(await page.locator('#behindTabs:visible').count(), 0)
  await library()
  await allGerman()
  await capture(page, device+'-studio-de-translation', true)
  // Published without the confirmation it stays behind, and the review says so before anyone publishes.
  const terms = await page.locator('#keywords').inputValue()
  await page.locator('#keywords').fill(terms+', Fähre')
  await page.locator('#preview').click()
  await page.locator('#publicNote',{hasText:t('staysBehind')}).waitFor()
  await capture(page, device+'-studio-de-stays-behind')
  await page.locator('#back').click()
  await page.locator('#follows').check()
  await page.locator('#preview').click()
  assert.equal(await page.locator('#publicNote').innerText(), t('publicNote'))
  await page.locator('#back').click()
  await page.locator('#follows').uncheck()
  await page.locator('#keywords').fill(terms)
  await page.locator('#match').click()
  assert.equal(await page.locator('#correctTitle').innerText(), t('matches'))
  assert.equal(await page.locator('#correctSubmit').innerText(), t('confirmMatch'))
  await page.locator('#correctReason').fill('Nur ein Hinweis kam im Original dazu')
  await allGerman()
  await page.locator('#correctSubmit').click()
  await message('matchSaved')
  await library()
  assert.equal(await chips().last().innerText(), 'DE · '+t('published'))

  // A waiting draft of the translation goes back with a reason. Its original keeps its own standing.
  const {id:translation} = (await manage()).articles.find(a => a.slug === abfahrt.slug)
  const latest = async () => (await manage()).articles.find(a => a.id === translation)
  const live = await latest()
  await manage({action:'save',article:{id:live.id,version:live.version,lang:'de',title:live.title,body:live.body+'\n\nBringen Sie Ihren Ausweis mit.',category:live.category,product:live.product,keywords:live.keywords}})
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await page.locator('#preview').click()
  await page.locator('#publish:enabled').waitFor()
  await allGerman()
  await page.locator('#sendBack').click()
  assert.equal(await page.locator('#correctTitle').innerText(), t('sendBack'))
  assert.equal(await page.locator('#correctHelp').innerText(), t('sendBackHelp'))
  await page.locator('#correctReason').fill('Einen Ausweis verlangt am Steg niemand')
  await allGerman()
  await capture(page, device+'-studio-send-back-de')
  await page.locator('#correctSubmit').click()
  await message('sentBackDone')
  await allGerman()
  assert.equal(await page.locator('#state').innerText(), t('sentBackLive'))
  await library()
  assert.equal(await chips().last().innerText(), 'DE · '+t('sentBack'))
  assert.equal(await chips().first().innerText(), 'ES · '+t('published'))
  await capture(page, device+'-studio-sent-back-de')
  const answered = await latest()
  assert.equal(answered.sentBack.reason, 'Einen Ausweis verlangt am Steg niemand')
  await manage({action:'save',article:{id:live.id,version:answered.version,lang:'de',title:live.title,body:live.body,category:live.category,product:live.product,keywords:live.keywords}})
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await library()
  assert.equal(await chips().last().innerText(), 'DE · '+t('published'))

  // Settings offers the interface language. It is kept on this device and does not follow the language being edited.
  await page.locator('#options').click()
  assert.equal(await page.locator('#language label').innerText(), t('interface'))
  assert.deepEqual(await page.locator('#interface option').allInnerTexts(), shipped.map(code => strings[code].language))
  assert.equal(await page.locator('#interface').inputValue(), 'de')
  await allGerman()
  await capture(page, device+'-studio-settings-languages')
  await page.locator('#interface').selectOption('es')
  await page.locator('html[lang=es]').waitFor()
  await page.locator('main:not([inert])').waitFor()
  assert.equal(await page.locator('#options').innerText(), copy.options[1])
  assert.equal(await page.locator('#tabs button[aria-current]').evaluate(tab => tab.firstChild.textContent), 'Deutsch')
  assert.equal(await page.evaluate(() => localStorage.getItem('studioLanguage')), 'es')
  await signIn()
  assert.equal(await page.locator('html').getAttribute('lang'), 'es')
  await page.locator('#options').click()
  await page.locator('#interface').selectOption('de')
  await page.locator('html[lang=de]').waitFor()
  await page.locator('main:not([inert])').waitFor()

  // A reviewer gives each other language its own name and welcome message. An emptied one goes back to the shared text.
  const brand = async fill => {
    await page.locator('#options').click()
    await page.locator('#appearance').click()
    await page.locator('#brandName-de').scrollIntoViewIfNeeded()
    await fill()
    await page.locator('#applyBrand').click()
    // The message of an earlier save can still be there. The dialog closes when this one is done.
    await page.locator('#branding').waitFor({state:'hidden'})
    await message('brandSaved')
    return Promise.all(['es','en','de'].map(async lang => { const {name,description} = (await catalog(lang)).site; return [name,description] }))
  }
  assert.deepEqual(await brand(async () => {
    assert.deepEqual(await page.locator('#brandLanguages label').allInnerTexts(),
      [t('brandName')+' · English',t('description')+' · English',t('brandName')+' · Deutsch',t('description')+' · Deutsch'])
    assert.deepEqual(await Promise.all(['brandName-en','description-en','brandName-de','description-de'].map(id => page.locator('#'+id).inputValue())),
      ['',descriptions.en,'',descriptions.de])
    assert.equal(await page.locator('#brandLanguages .hint').innerText(), t('sharedHint'))
    await page.locator('#brandName-de').fill('Cove-Fähre')
    assert.equal(await page.locator('#branding .primary:visible').count(), 1)
    await allGerman()
    await capture(page, device+'-studio-settings-languages-form')
  }), [['Cove Ferry',descriptions.es],['Cove Ferry',descriptions.en],['Cove-Fähre',descriptions.de]])
  assert.deepEqual(await brand(() => page.locator('#brandName-de').fill('')),
    [['Cove Ferry',descriptions.es],['Cove Ferry',descriptions.en],['Cove Ferry',descriptions.de]])
}

const browser = await chromium.launch()
try {
  await readers(browser,base,walk,'three-language')
  for (const [device,width,height] of devices) {
    const errors = []
    const page = await browser.newPage({baseURL:base.origin,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile',locale:'de-DE'})
    page.setDefaultTimeout(12000)
    page.on('pageerror',error => errors.push(error.message))
    await studio(page,device)
    assert.deepEqual(errors,[])
    await page.close()
    console.log(device+' German Studio walkthrough passed')
  }
} finally {
  await browser.close()
}

import {originals, translated, ferry, devices, capture, ready, other, readers} from './ferry.mjs'
import {guides} from '../scripts/demo.mjs'
// Cove Ferry in Spanish, with two guides also in English. Run against its own isolated Wrangler
// local database started with LANGUAGES "es,en". The reader comes first. Studio then changes a guide.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const {base, token, manage, save, publish, catalog} = await ferry(8788)

const sailing = guides.find(guide => guide.slug === 'change-sailing')

if (!(await catalog('es')).articles.length) {
  for (const guide of originals.toReversed()) {
    const original = await publish(await save(guide))
    const english = guides.find(item => item.slug === translated[guide.slug])
    if (english) await publish(await save({...english,translates:original.id,lang:'en',basis:original.publishedVersion}))
  }
}
assert.deepEqual((await catalog('es')).articles.map(a => a.slug).sort(), originals.map(a => a.slug).sort())
assert.deepEqual((await catalog('en')).articles.map(a => a.slug).sort(), Object.values(translated).sort())


async function walk(page, plain, device) {
  for (const [path,to] of [['/en','/en/'],['/es/a/cambiar-salida','/a/cambiar-salida'],['/a/change-sailing','/en/a/change-sailing']]) {
    const response = await page.request.get(path, {maxRedirects:0})
    assert.equal(response.status(), 301, path)
    assert.equal(response.headers().location, base.origin+to, path)
  }
  // The English home is the Worker's HTML. The browser adds search and changes nothing.
  await plain.goto('/en/')
  const served = await plain.locator('#content').innerHTML()
  assert.equal(await plain.locator('.group .entry').count(), 2)
  await page.goto('/en/')
  await ready(page)
  assert.equal(await page.locator('#content').innerHTML(), served)
  assert.equal(await page.evaluate(() => window.rerenders), 0)
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  assert.equal(await page.locator('#question').innerText(), 'How can we help?')
  assert.equal(await page.locator('.languages [aria-current]').innerText(), 'English')
  assert.equal(await other(page,'es').getAttribute('href'), '/')
  assert.equal(await page.locator('.elsewhere a').getAttribute('href'), '/')
  assert.deepEqual(await page.locator('.group .entry').evaluateAll(links => links.map(a => a.getAttribute('href')).sort()),
    ['/en/a/bikes','/en/a/change-sailing'])
  await capture(page, device+'-home-en')

  // Search stays in English and opens the guide under its prefix without a reload.
  const input = page.locator('#query')
  assert.equal(await input.getAttribute('placeholder'), 'Search the guides')
  await input.fill('salida')
  await page.locator('#results button').waitFor()
  await input.fill('sailng')
  const first = page.locator('#results a').first()
  await first.waitFor()
  assert.equal(await first.getAttribute('href'), '/en/a/change-sailing')
  assert.equal(await page.locator('#results a').count(), 1)
  await first.click()
  await page.waitForURL('**/en/a/change-sailing')
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('article h1').innerText(), sailing.title)
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), base.origin+'/en/a/change-sailing')
  assert.equal(await other(page,'es').getAttribute('href'), '/a/cambiar-salida')
  assert.equal(await page.locator('.crumbs .back').getAttribute('href'), '/en/')
  assert.equal(await page.locator('.vote p').innerText(), 'Was this helpful?')

  // The same guide opened directly is the Worker's HTML too.
  await plain.goto('/en/a/change-sailing')
  const prose = await plain.locator('.prose').innerHTML()
  assert.equal(await plain.locator('link[hreflang=es]').getAttribute('href'), base.origin+'/a/cambiar-salida')
  assert.equal(await plain.locator('link[hreflang=x-default]').getAttribute('href'), base.origin+'/a/cambiar-salida')
  await page.goto('/en/a/change-sailing')
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('.prose').innerHTML(), prose)
  assert.equal(await page.evaluate(() => window.rerenders), 0)
  await capture(page, device+'-article-en')

  // Switching language lands on the same guide, in both directions.
  await other(page,'es').click()
  await page.waitForURL(base.origin+'/a/cambiar-salida')
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('article h1').innerText(), originals[0].title)
  assert.equal(await page.locator('html').getAttribute('lang'), 'es')
  assert.equal(await page.locator('.languages [aria-current]').innerText(), 'Español')
  await capture(page, device+'-article-es-switcher')
  await other(page,'en').click()
  await page.waitForURL('**/en/a/change-sailing')
  assert.equal(await page.locator('article h1').innerText(), sailing.title)

  // A guide with no translation offers the other language's home.
  await page.goto('/a/mascotas')
  await page.locator('.vote').waitFor()
  assert.equal(await page.locator('link[hreflang]').count(), 0)
  await other(page,'en').click()
  await page.waitForURL(base.origin+'/en/')
  await page.locator('.group').first().waitFor()
  await page.locator('.topics a').nth(1).click()
  await page.locator('.group:only-child').waitFor()
  assert.match(page.url(), /\/en\/#topic-/)
  assert.deepEqual(await page.context().cookies(), [])

  // Without JavaScript the links still switch.
  await plain.goto('/a/bicicletas')
  await other(plain,'en').click()
  await plain.waitForURL('**/en/a/bikes')
  assert.equal(await plain.locator('article h1').innerText(), guides.find(guide => guide.slug === 'bikes').title)
  await plain.locator('.crumbs .back').click()
  await plain.waitForURL(base.origin+'/en/')
  await other(plain,'es').click()
  await plain.waitForURL(base.origin+'/')
  assert.equal(await plain.locator('.group .entry').count(), originals.length)
}

// Studio's words in the interface language of the pass: English, then Spanish. The browser's language chooses it.
const words = {
  published:['Published','Publicado'], next:['Next draft · 1 left','Siguiente borrador · 1 por revisar'], behind:['Behind','Atrasado'], draft:['Draft','Borrador'], missing:['Missing','Falta'],
  fresh:['New translation','Nueva traducción'], saved:['Draft saved','Borrador guardado'],
  behindOriginal:['Behind the original','Atrasado respecto al original'],
  note:['After you publish, these translations are behind until someone updates them: English.',
    'Al publicar, estas traducciones quedan atrasadas hasta que alguien las actualice: inglés.'],
  waiting:['Update waiting','Actualización pendiente'],
  late:['Behind this original: English','Atrasados respecto a este original: inglés'],
  stays:['It will still be marked behind after publishing: the box that says it now follows the original is not ticked.',
    'Seguirá marcada como atrasada después de publicar: la casilla que indica que ya sigue al original no está marcada.'],
  changed:['Changed in the original: Elige un nuevo horario','Cambió en el original: Elige un nuevo horario'],
  matches:['Matches the original','Coincide con el original'],
  matched:['Translation published as matching','Traducción publicada como coincidente'],
  closed:['Readers cannot open these linked guides: “{1}”, “{2}”.','Los lectores no pueden abrir estas guías enlazadas: «{1}», «{2}».'],
  withheld:['Not public','No público'],
  sources:['Give at most 10 sources, one per line, each up to 300 characters.','Pon como máximo 10 fuentes, una por línea, de hasta 300 caracteres cada una.'],
  failed:['The help center could not do this right now. Try again.','El centro de ayuda no pudo hacer esto ahora. Intenta de nuevo.'],
  hidden:['The original is not published, so readers cannot see this translation.','El original no está publicado, así que los lectores no ven esta traducción.'],
  first:['Publish the original first. A translation goes public only after its original.','Publica primero el original. Una traducción solo se hace pública después de su original.']
}
const listed = async () => (await manage()).articles
const pets = guides.find(guide => guide.slug === 'pets')
let passes = 0

// One guide through its languages: the library, the tabs, a translation beside its original, a publish that leaves
// the translation behind, the reviewer's confirmation that it still matches, and a translation that waits for its original.
async function studio(page, device, ui) {
  const pass = passes++
  const t = key => words[key][ui === 'en' ? 0 : 1]
  // The whole page on a wide screen. On a narrow one the screen as a person sees it, from the language tabs down.
  const shot = async (name,from) => {
    if (from) await page.locator(device === 'mobile' ? from : 'header').evaluate(el => el.scrollIntoView())
    await capture(page,device+'-studio-'+name+'-'+ui,!!from && device === 'desktop')
  }
  const [sailingGuide,,dogs] = originals
  const library = async () => { if (!await page.locator('#new').isVisible()) await page.locator('#library summary').click() }
  const entry = guide => page.locator('#articles button').filter({hasText:guide.title})
  const chips = guide => entry(guide).locator('.chip').allInnerTexts()
  const tab = code => page.locator('#tabs button').nth(code === 'es' ? 0 : 1)
  const open = async (guide,code) => {
    await library()
    await entry(guide).click()
    await page.locator('#title:focus').waitFor()
    if (code === 'en') await tab('en').click()
  }
  const message = text => page.locator('#message',{hasText:text}).waitFor()
  await page.goto('/studio')
  await page.locator('#key').fill(token)
  await page.locator('#login button[data-t=enter]').click()
  await page.locator('#workspace').waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), ui)

  // One entry per guide, with a chip for each language of the site.
  await library()
  assert.equal(await page.locator('#articles button').count(), originals.length)
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('published')])
  assert.deepEqual(await chips(dogs), ['ES · '+t('published'),'EN · '+t(pass ? 'draft' : 'missing')])
  await open(sailingGuide)
  assert.deepEqual(await page.locator('#tabs button').allInnerTexts(), ['Español\n'+t('published'),'English\n'+t('published')])
  assert.equal(await tab('es').getAttribute('aria-current'), 'true')
  assert.equal(await page.locator('#original:visible,#behind:visible,#match:visible').count(), 0)
  await library()
  await shot('translations','header')

  // The translation is the same editor, beside the live text of the original.
  await tab('en').click()
  await page.locator('#originalTitle',{hasText:sailingGuide.title}).waitFor()
  assert.equal(await page.locator('#title').inputValue(), sailing.title)
  assert.equal(await page.locator('#originalBody li').count(), 3)
  assert.equal(await tab('en').getAttribute('aria-current'), 'true')
  assert.equal(await page.locator('#behind:visible,#match:visible').count(), 0)
  const [source,form] = await Promise.all(['#original','#edit'].map(id => page.locator(id).boundingBox()))
  assert(device === 'desktop' ? source.x+source.width <= form.x && Math.abs(source.y-form.y) < 40 : source.y+source.height <= form.y, 'The original sits beside the editor, or above it on a narrow screen')
  assert(await page.locator('#original').evaluate(el => el.scrollWidth <= el.clientWidth))
  await shot('side-by-side','#tabs')

  // Publishing the original is never blocked. The review says which translations it leaves behind.
  await tab('es').click()
  await page.locator('#original').waitFor({state:'hidden'})
  const body = sailingGuide.body.replace('escoge un horario','escoge el horario '+(pass+1))
  await page.locator('#body').fill(body)
  await page.locator('#preview').click()
  await page.locator('#publicNote',{hasText:t('note')}).waitFor()
  assert.equal(await page.locator('#review .primary:visible').count(), 1)
  await shot('publish-note')
  await page.locator('#publish').click()
  await message(t('published'))
  // The first pass leaves a translation that waits.
  if (pass) {
    await page.locator('#next:focus',{hasText:t('next')}).waitFor()
    await shot('next-draft')
  }
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('behind')])
  await page.locator('#waiting [data-need=behind]').click()
  assert.deepEqual([await page.locator('#articles button').count(),await entry(sailingGuide).count()], [1,1])
  await page.locator('#waiting [data-need=behind]').click()
  assert.deepEqual(await page.locator('#tabs button').allInnerTexts(), ['Español\n'+t('published'),'English\n'+t('behind')])

  // The behind translation is one step from the original. It shows the new original and offers the reviewer one way to say nothing needs to change.
  assert.equal(await page.locator('#behindTabs').innerText(), t('late'))
  await page.locator('#behindTabs a').click()
  await page.locator('#originalBody',{hasText:'escoge el horario '+(pass+1)}).waitFor()
  assert.equal(await page.locator('#behind').innerText(), t('behindOriginal'))
  await page.locator('#match').waitFor()
  assert((await page.locator('#originalNote').innerText()).includes(t('matches')))
  await page.locator('#originalChanges',{hasText:t('changed')}).waitFor()
  assert.equal(await page.locator('#originalChanges').innerText(), t('changed'))
  // An ordinary edit, saved and published, leaves it behind: nobody said it now follows the original.
  assert.equal(await page.locator('#follows').isChecked(), false)
  await page.locator('#keywords').fill('reschedule, rebook, pass '+pass)
  await page.locator('#preview').click()
  await page.locator('#publicNote',{hasText:t('stays')}).waitFor()
  await page.locator('#publish').click()
  await message(t('published'))
  await page.locator('#match').waitFor()
  assert.equal(await page.locator('#behind').innerText(), t('behindOriginal'))
  assert.equal(await page.locator('#follows').isChecked(), false)
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('behind')])
  // An earlier text of the translation comes without the tick that says it follows the original of today.
  await page.locator('#follows').check()
  await page.locator('#past summary').click()
  page.once('dialog',dialog => dialog.accept())
  await page.locator('#changes button').first().click()
  await page.waitForFunction(() => !document.getElementById('follows').checked)
  await page.locator('main:not([inert])').waitFor()
  assert.notEqual(await page.locator('#keywords').inputValue(), 'reschedule, rebook, pass '+pass)
  page.once('dialog',dialog => dialog.accept())
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await open(sailingGuide,'en')
  await page.locator('#originalChanges',{hasText:t('changed')}).waitFor()
  await shot('behind','#tabs')
  // On a narrow screen the confirmation sits further down, above the actions.
  if (device === 'mobile') await shot('follows','#body')
  // What the server refuses reads in the interface language.
  await page.locator('#match').click()
  // A reason that is too long is named in the form and stays whole.
  await page.locator('#correctReason').fill('r'.repeat(301))
  await page.locator('#correctSubmit').click()
  await page.locator('#correctNote',{hasText:/301.*300/}).waitFor()
  assert.equal((await page.locator('#correctReason').inputValue()).length,301)
  await page.locator('#correctReason').fill('Too many sources')
  await page.locator('#correctSources').fill(Array.from({length:11},(_,i) => 'Harbour notice '+i).join('\n'))
  await page.locator('#correctSubmit').click()
  // The form stays open with the answer and what was typed.
  await page.locator('#correctNote',{hasText:t('sources')}).waitFor()
  assert.equal(await page.locator('#correctReason').inputValue(),'Too many sources')
  await page.locator('#correctSources').fill('')
  // A server that fails was reached, whatever page answers for it.
  await page.route('**/api/manage',route => route.fulfill({status:503,contentType:'text/html',body:'<h1>Unavailable</h1>'}))
  await page.locator('#correctReason').fill('The server fails')
  await page.locator('#correctSubmit').click()
  await page.locator('#correctNote',{hasText:t('failed')}).waitFor()
  await page.unroute('**/api/manage')
  assert.equal(await page.locator('#correctTitle').innerText(), t('matches'))
  await page.locator('#correctReason').fill('Only the cutoff example changed in the original')
  assert.equal(await page.locator('#correctDialog .primary:visible').count(), 1)
  await shot('matches')
  await page.locator('#correctSubmit').click()
  await message(t('matched'))
  assert.equal(await page.locator('#behind:visible,#match:visible').count(), 0)
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('published')])
  const all = await listed()
  const original = all.find(a => a.slug === sailingGuide.slug)
  const english = all.find(a => a.slug === sailing.slug)
  assert.deepEqual([english.behind,english.basis,english.body,english.version,english.change.reason],
    [false,original.publishedVersion,sailing.body,english.publishedVersion,'Only the cutoff example changed in the original'])
  assert.equal(original.body, body)

  // The original is published once more. This time the editor confirms the translation follows it.
  await publish(await save({id:original.id,version:original.version,lang:'es',
    title:original.title,body,category:original.category,keywords:original.keywords}))
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await open(sailingGuide,'en')
  await page.locator('#follows').check()
  await page.locator('#save').click()
  await message(t('saved'))
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('waiting')])
  assert.equal(await page.locator('#followsLabel:visible,#match:visible').count(), 0)
  await page.locator('#preview').click()
  await page.locator('#publish').click()
  await message(t('published'))
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('published'),'EN · '+t('published')])
  const followed = (await listed()).find(a => a.slug === sailing.slug)
  assert.deepEqual([followed.behind,followed.basis-original.publishedVersion,followed.body], [false,2,sailing.body])

  // A missing language starts a translation beside its original. Saving creates the draft.
  if (!pass) {
    await open(dogs,'en')
    await page.locator('#originalTitle',{hasText:dogs.title}).waitFor()
    assert.equal(await page.locator('#state').innerText(), t('fresh'))
    assert.equal(await page.locator('#sharing:visible').count(), 0)
    await page.locator('#title').fill(pets.title)
    await page.locator('#body').fill(pets.body)
    await page.locator('#category').fill(pets.category)
    await page.locator('#save').click()
    await message(t('saved'))
    await library()
    assert.deepEqual(await chips(dogs), ['ES · '+t('published'),'EN · '+t('draft')])
  }
  // While its original is unpublished it cannot go public, and Studio says so in the interface language.
  const spanish = (await listed()).find(a => a.slug === dogs.slug)
  const {article:withdrawn} = await manage({action:'unpublish',id:spanish.id,version:spanish.version})
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await open(dogs,'en')
  await page.locator('#originalNote',{hasText:t('hidden')}).waitFor()
  await page.locator('#preview').click()
  await page.locator('#publish').click()
  await page.locator('#message.error',{hasText:t('first')}).waitFor()
  assert.equal(await page.locator('#state').innerText(), t('draft'))
  await publish(withdrawn)
  // A translation that was published is not public either while its original is unpublished, and does not say that it is.
  const live = (await listed()).find(a => a.slug === sailingGuide.slug)
  const {article:offline} = await manage({action:'unpublish',id:live.id,version:live.version})
  await page.locator('#reload').click()
  await page.locator('main:not([inert])').waitFor()
  await library()
  assert.deepEqual(await chips(sailingGuide), ['ES · '+t('draft'),'EN · '+t('withheld')])
  await open(sailingGuide,'en')
  await page.locator('#check',{hasText:t('hidden')}).waitFor()
  assert.equal(await page.locator('#state').innerText(), t('withheld'))
  assert.equal(await page.locator('#live:visible').count(), 0)
  // A guide that links to both texts names them, and not the one readers can open. Nothing is saved here.
  await open(dogs)
  await page.locator('#body').fill(dogs.body+' Mira [salidas](/a/'+sailingGuide.slug+'#section-1), [sailings](/en/a/'+sailing.slug+') y [bicicletas](/a/'+originals[1].slug+').')
  await page.locator('#preview').click()
  await page.locator('#publish:enabled').waitFor()
  assert.equal(await page.locator('#publicNote strong').innerText(), t('closed').replace('{1}',sailingGuide.title).replace('{2}',sailing.title))
  await capture(page,device+'-studio-closed-links-'+ui)
  await page.locator('#back').click()
  await page.locator('#body').fill(dogs.body)
  await publish(offline)
  // Publishing it again is a new version, so its translation follows that one before the next pass.
  const {id,version,lang} = (await listed()).find(a => a.slug === sailing.slug)
  await manage({action:'match',id,version,lang,reason:'The original is back with the same text'})
  assert.deepEqual((await catalog('en')).articles.map(a => a.slug).sort(), Object.values(translated).sort())
}

const browser = await chromium.launch()
try {
  await readers(browser,base,walk,'two-language')
  for (const [device,width,height] of devices) {
    for (const ui of ['en','es']) {
      const errors = []
      const page = await browser.newPage({baseURL:base.origin,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile',locale:ui})
      page.setDefaultTimeout(12000)
      page.on('pageerror',error => errors.push(error.message))
      await studio(page,device,ui)
      assert.deepEqual(errors,[])
      await page.close()
      console.log(device+' Studio languages walkthrough passed in '+ui)
    }
  }
} finally {
  await browser.close()
}

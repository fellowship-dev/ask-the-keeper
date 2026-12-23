import {guides} from '../scripts/demo.mjs'
import {capture as screenshot} from '../scripts/capture.mjs'
// Cove Ferry in Spanish, with two guides also in English. Run against its own isolated Wrangler
// local database started with LANGUAGES "es,en".
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8788')
assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
const token = process.env.EDITOR_TOKEN
assert(token, 'EDITOR_TOKEN is required')
await mkdir('test-results', {recursive:true})

const originals = [
  ['cambiar-salida','Pasajes y cambios','¿Cómo cambio mi salida?',
    'Puedes mover tu pasaje a otra salida hasta **30 minutos antes de zarpar**.\n\n## Elige un nuevo horario\n- Abre **Mis viajes** y selecciona tu pasaje.\n- Elige **Cambiar salida** y escoge un horario.\n- Revisa la diferencia de precio y confirma.\n\nTu nuevo pase de abordaje reemplaza al original. Si lo guardaste en tu teléfono, descarga el nuevo pase antes de viajar.', 'reprogramar, cambiar'],
  ['bicicletas','A bordo','¿Puedo llevar una bicicleta?', 'Elige **Agregar bicicleta** al reservar. Hay espacio para seis bicicletas por cruce.'],
  ['mascotas','A bordo','¿Puede viajar mi perro conmigo?', 'Los perros viajan gratis en la cubierta abierta. Lleva a tu perro con correa corta.'],
  ['llegada','En el muelle','¿Con cuánta anticipación debo llegar?', 'Llega a la puerta 15 minutos antes de zarpar. El embarque cierra cinco minutos antes de la salida.']
].map(([slug,category,title,body,keywords = '']) => ({slug,category,title,body,keywords}))
const translated = {'cambiar-salida':'change-sailing', bicicletas:'bikes'}
const sailing = guides.find(guide => guide.slug === 'change-sailing')

async function api(data) {
  const response = await fetch(new URL('/api/manage',base), {
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
    method:'POST', body:JSON.stringify(data), redirect:'error'
  })
  assert(response.ok, 'Fixture request failed ('+response.status+')')
  return (await response.json()).article
}
const publish = ({id,version}) => api({action:'publish',id,version})
const catalog = async lang => (await fetch(new URL('/api/public?lang='+lang,base))).json()
if (!(await catalog('es')).articles.length) {
  for (const guide of originals.toReversed()) {
    const original = await publish(await api({action:'save',article:guide}))
    const english = guides.find(item => item.slug === translated[guide.slug])
    if (english) await publish(await api({action:'save',article:{...english,translates:original.id,lang:'en',basis:original.publishedVersion}}))
  }
}
assert.deepEqual((await catalog('es')).articles.map(a => a.slug).sort(), originals.map(a => a.slug).sort())
assert.deepEqual((await catalog('en')).articles.map(a => a.slug).sort(), Object.values(translated).sort())

const capture = (page,name) => screenshot(page,'test-results/'+name+'.jpg')
// Count replacements of the reader's content after the Worker's HTML arrived.
const watch = page => page.addInitScript(() => {
  window.rerenders = 0
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(changes => { window.rerenders += changes.length })
    .observe(document.getElementById('content'), {childList:true}))
})
const ready = page => page.locator('search:not([hidden])').waitFor()
const other = (page,lang) => page.locator('.languages a[lang='+lang+']')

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
    console.log(device+' two-language walkthrough passed')
  }
} finally {
  await browser.close()
}

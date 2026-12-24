import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {capture as screenshot} from '../scripts/capture.mjs'
import {translations} from '../scripts/demo.mjs'

// The Spanish guides of the language walks, where Spanish is the default, and which of them the demo's English guides translate.
export const originals = Object.values(translations.es)
export const translated = {'cambiar-salida':'change-sailing', bicicletas:'bikes'}
// The same two guides in German, by the address of the Spanish guide each translates.
export const german = {'cambiar-salida':translations.de['change-sailing'], bicicletas:translations.de.bikes}

// One local Cove Ferry for a language walk: its address, the editor key's requests and the public catalog of a language.
export async function ferry(port) {
  const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:'+port)
  assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
  const token = process.env.EDITOR_TOKEN
  assert(token, 'EDITOR_TOKEN is required')
  await mkdir('test-results', {recursive:true})
  async function manage(data) {
    const response = await fetch(new URL('/api/manage',base), {
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
      method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
    })
    assert(response.ok, 'Fixture request failed ('+response.status+')')
    return response.json()
  }
  const save = async article => (await manage({action:'save',article})).article
  const publish = async ({id,version}) => (await manage({action:'publish',id,version})).article
  const catalog = async lang => (await fetch(new URL('/api/public?lang='+lang,base))).json()
  return {base,token,manage,save,publish,catalog}
}

// In the review, a text such as the agent's reason is in sight at the top while Publish or its note is, without scrolling.
export const inSight = async found => assert(await found.evaluate(el => {
  const {top,bottom} = el.getBoundingClientRect(), review = document.getElementById('review')
  const [row,confirm] = ['.row','.confirm'].map(name => review.querySelector(name).getBoundingClientRect())
  const article = review.querySelector('article').getBoundingClientRect()
  return review.scrollTop === 0 && top >= row.bottom && bottom <= Math.min(confirm.top,article.top)
}),'The reason is out of sight')

export const devices = [['desktop',1280,800],['mobile',390,844]]
export const capture = (page,name,fullPage) => screenshot(page,'test-results/'+name+'.jpg',fullPage)
// Count replacements of the reader's content after the Worker's HTML arrived.
export const watch = page => page.addInitScript(() => {
  window.rerenders = 0
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(changes => { window.rerenders += changes.length })
    .observe(document.getElementById('content'), {childList:true}))
})
export const ready = page => page.locator('search:not([hidden])').waitFor()
export const other = (page,lang) => page.locator('.languages a[lang='+lang+']')

// On each screen size, a reader with JavaScript and one without. A page error fails the walk.
export async function readers(browser, base, walk, name) {
  for (const [device,width,height] of devices) {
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
    console.log(device+' '+name+' walkthrough passed')
  }
}

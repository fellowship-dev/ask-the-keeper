// Run against a fresh "npm run demo -- --languages", as CI does: Cove Ferry in English with some guides in Spanish and German.
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {guides, translations, welcomes, revision, keys, agent, editor} from '../scripts/demo.mjs'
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
const tasks = await agent(new URL(baseURL), keys.agent)('list_behind')
assert.equal(tasks.length, 13)
assert.deepEqual(tasks.filter(task => task.original.url === baseURL+'/a/'+revision.slug).map(task => [task.lang,!!task.translation,task.fields]),
  [['es',true,['opening']],['de',false,undefined]])
assert.equal(tasks.filter(task => task.translation).length, 1)

await mkdir('test-results',{recursive:true})
const browser = await chromium.launch()
const manage = editor(new URL(baseURL),keys.editor)
const setSupport = async support => {
  const {site} = await manage()
  await manage({action:'branding',site:{...site,support}})
}
const missCopy = {
  en:'No guide matched. Try the name of the item or action you need.',
  es:'Ninguna guía coincide. Prueba con el nombre de lo que buscas o la acción que quieres realizar.',
  de:'Keine Anleitung gefunden. Suchen Sie nach dem Namen des gesuchten Elements oder nach der gewünschten Aktion.'
}
const support = 'https://example.org/ferry-support'
const misses = []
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
    for (const [lang,prefix] of [['en','/'],['es','/es/'],['de','/de/']]) {
      const article = (await catalog(lang)).articles[0]
      for (const hasSupport of [false,true]) {
        await setSupport(hasSupport ? support : '')
        await page.goto(prefix+'a/'+article.slug)
        await ready(page)
        await page.locator('#query').fill('zeppelin')
        const result = page.locator('#results')
        const contact = result.locator('a[href="'+support+'"]')
        assert.equal(await contact.count(),Number(hasSupport))
        if (hasSupport) assert(await contact.isVisible())
        else {
          const browse = result.locator('a[href="'+prefix+'"]')
          await capture(page,device+'-demo-miss-'+lang)
          misses.push({name:device+' '+lang, copy:await page.locator('#status').innerText(),
            expected:missCopy[lang], browse:await browse.isVisible()})
          assert.equal(await result.locator('a').count(),await browse.count())
          if (await browse.isVisible()) {
            await browse.click()
            await page.locator('#content .group').first().waitFor()
            assert.equal(new URL(page.url()).pathname,prefix)
          }
        }
        if (hasSupport) await capture(page,device+'-demo-miss-support-'+lang)
      }
    }
    await setSupport('')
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
    console.log(device+' three-language demo walk captured')
  }
} finally {
  await browser.close()
}
for (const {name,copy,expected,browse} of misses) {
  assert.equal(copy,expected,name)
  assert(browse,name+' can browse the guides in the same language')
}
console.log('No-result actions passed for all three languages at both widths')

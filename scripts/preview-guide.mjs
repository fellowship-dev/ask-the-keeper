// Render an unpublished guide with the real reader. No server or keys.
import {chromium} from 'playwright'
import {readFile, mkdir, lstat} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import assert from 'node:assert/strict'
import {page} from '../src/pages.js'
import {brandCSS} from '../src/branding.js'
import {text} from '../public/strings.js'
import {articleLinks} from './review-guides.mjs'
import {capture} from './capture.mjs'

const [, , file, output] = process.argv
assert(file && output, 'Usage: node scripts/preview-guide.mjs guide.json NEW_PRIVATE_DIRECTORY')
const {article,site:custom={},links=[]} = JSON.parse(await readFile(file,'utf8'))
assert(article.title?.trim() && article.body?.trim(), 'Missing guide title or body')
const site = {name:'Help',locale:'en',description:'',accent:'#00685e',...custom}
const draft = {slug:'preview',category:text(site.locale).general,...article,id:'preview',updated:Date.now()}
assert(/^[a-z0-9-]+$/.test(draft.slug))
const catalog = {site,articles:[draft],signals:{}}
const target = new URL('/a/'+draft.slug,'https://preview.invalid')
const assets = {fetch:async()=>new Response(await readFile('public/index.html'))}
const html = await (await page(assets,target,site,[draft])).text()
const staticFiles = new Set(['article.js','mark.svg','system.css','reader.js','reader.css','media.css','topics.js','format.js','search.js','strings.js'])
const errors = []
const browser = await chromium.launch()
try {
  await mkdir(output,{mode:0o700})
  for (const width of [390,1280]) {
    const tab = await browser.newPage({viewport:{width,height:844},isMobile:width===390,serviceWorkers:'block'})
    tab.setDefaultTimeout(10000)
    tab.on('pageerror',e=>errors.push(e.message))
    await tab.route('**/*',async route=>{
      const url = new URL(route.request().url())
      const path = url.pathname
      try {
        assert.equal(url.origin,target.origin)
        if (path===target.pathname) return await route.fulfill({contentType:'text/html; charset=utf-8',body:html})
        if (path==='/api/events') return await route.fulfill({status:204})
        if (path==='/api/public') return await route.fulfill({json:catalog})
        if (path==='/brand.css') return await route.fulfill({contentType:'text/css',body:await brandCSS(site).text()})
        if (staticFiles.has(path.slice(1))) return await route.fulfill({path:'public'+path})
        assert(/^\/media\/[\w.-]+\.(png|jpe?g|gif|avif|webp|mp4|webm)$/i.test(path),'Unexpected resource')
        const dir = join(dirname(file),'media')
        const asset = join(dir,path.slice(7))
        assert((await lstat(dir)).isDirectory() && (await lstat(asset)).isFile())
        await route.fulfill({path:asset})
      } catch {
        errors.push('Unavailable preview asset '+path)
        await route.abort()
      }
    })
    await tab.goto(target.href)
    await tab.locator('article .vote').waitFor({state:'attached'})
    assert.equal(await tab.locator('article h1').textContent(),draft.title)
    const prose = tab.locator('article .prose')
    assert.equal(await prose.locator('img,video').count(),(draft.body.match(/!\[/g)||[]).length,'Unsupported media markup')
    for (const media of await prose.locator('img,video').all()) {
      await media.scrollIntoViewIfNeeded()
      await media.evaluate(async el=>{
        if (el.tagName==='IMG') {
          if (!el.alt.trim()) throw Error('Missing image description')
          await el.decode()
        } else {
          el.muted=true
          await el.play()
          el.pause()
        }
      },undefined,{timeout:10000})
    }
    for (const path of articleLinks(draft.body)) {
      assert(links.includes(path),'Unknown article link '+path)
    }
    assert.deepEqual(errors,[])
    await capture(tab,join(output,width+'.jpg'))
    await tab.close()
  }
} finally {
  await browser.close()
}

import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {page} from '../../src/pages.js'
import {brandCSS} from '../../src/branding.js'

const read = name=>readFile(name,'utf8')
const catalog = await (await fetch('http://127.0.0.1:8787/api/public')).json()
assert.deepEqual(catalog.articles.map(a=>a.slug).sort(),
  ['accessible','arrival','bikes','change-sailing','find-ticket','parking','pets','refund','weather'])
for (const guide of catalog.articles) guide.product = 'Ferry'
catalog.site = {name:'Cove Ferry',description:'Tickets, boarding and travel around the islands.',
  locale:'en',accent:'#00685e',logo:'',favicon:'',support:'',attribution:true}
const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><circle cx="22" cy="22" r="22" fill="#58439b"/><path fill="white" d="M8 29L22 7v22zm17 0V15l11 14zM8 31h28l-6 5H14z"/></svg>'
const alternate = {...catalog.site,name:'North Bay Ferry',description:'Your crossing to North Bay.',
  accent:'#58439b',attribution:false,logo:'data:image/svg+xml;base64,'+Buffer.from(logo).toString('base64')}
const bundle = await build({
  entryPoints:['.flowchad/mock/entry.js'],bundle:true,write:false,format:'iife',
  define:{location:'window.route',history:'window.stack'}
})
const assets = {fetch:async()=>new Response(await read('public/index.html'))}
async function shell(site) {
  const html = await (await page(assets,new URL('https://cove.invalid/'),site,catalog.articles)).text()
  const styles = await Promise.all([read('public/system.css'),read('public/reader.css'),brandCSS(site).text(),read('public/media.css')])
  const icon = Buffer.from(await read('public/mark.svg')).toString('base64')
  return html.replace('/mark.svg','data:image/svg+xml;base64,'+icon).replace(/<link rel="stylesheet"[^>]*>/g,'').replace(/<script[^>]*src="\/reader.js"><\/script>/,'')
    .replace('</head>',()=>'<base href="https://cove.invalid/"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:"><style>'+styles.join('\n')+'</style></head>')
    .replace('</body>',()=>'<script>/*fixture*/'+bundle.outputFiles[0].text+'</script></body>')
}
const sources = await Promise.all([shell(catalog.site),shell(alternate)])
const payload = JSON.stringify({catalog,sources,alternate}).replaceAll('<','\\u003c')
const license = await read('.flowchad/flowchad/LICENSE')
const file = 'test-results/help-preview.html'
await writeFile(file,(await read('.flowchad/mock/gallery.html')).replace('PAYLOAD',()=>payload)+'\n<!--'+license+'-->')

const browser = await chromium.launch()
try {
  for (const width of [390,1200]) {
    const tab = await browser.newPage({viewport:{width,height:850}})
    const errors = []
    tab.on('pageerror',e=>errors.push(e.message))
    tab.on('request',r=>{if(r.url().startsWith('http')) errors.push(r.url())})
    tab.setDefaultTimeout(5500)
    await tab.goto(pathToFileURL(file).href)
    const app = tab.frameLocator('iframe')
    await app.locator('search:visible').waitFor()
    await tab.locator('[data-query="zeppelin"]').click()
    await app.locator('#results button').first().click()
    await app.locator('.topics a').nth(1).click()
    await app.locator('.group:only-child').waitFor()
    await tab.locator('[data-query="sailng"]').click()
    await app.locator('#results a').first().click()
    await app.locator('article h1').filter({hasText:'change my sailing'}).waitFor()
    await tab.locator('#theme').click()
    await app.locator('#name').filter({hasText:'North Bay'}).waitFor()
    await tab.locator('[data-path="/a/change-sailing"]').click()
    await app.locator('article h1').waitFor()
    await tab.screenshot({path:'test-results/preview-'+width+'.jpg'})
    assert.deepEqual(errors,[])
    await tab.close()
  }
} finally { await browser.close() }

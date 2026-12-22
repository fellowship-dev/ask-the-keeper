import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {page,discovery} from '../src/pages.js'
import {markup} from '../public/format.js'

const assets = {fetch:async()=>new Response(await readFile('public/index.html'),{headers:{'X-Robots-Tag':'noindex'}})}
const origin = 'https://guides.example'
const site = {name:'Prueba & aliados',locale:'es',description:'Busca una guía'}
const articles = [{slug:'una',title:'¿Cómo firmo?',category:'Inicio',body:'Con **firma**.\n\n## Pasos\n- Uno\n- Dos',updated:1000}]

test('anonymous HTML has useful content and canonical URLs before JavaScript',async()=>{
  const home = await page(assets,new URL(origin),site,articles)
  assert.match(await home.text(), /href="\/a\/una"/)
  const response = await page(assets,new URL(origin+'/a/una'),site,articles)
  assert.equal(response.headers.has('x-robots-tag'),false)
  const body = await response.text()
  for (const part of ['lang="es"','<h1>¿Cómo firmo?</h1>','<strong>firma</strong>','<li>Dos</li>','rel="canonical" href="https://guides.example/a/una"','Prueba &amp; aliados']) assert.ok(body.includes(part),part)
  const gone = await page(assets,new URL(origin+'/a/una'),site,[])
  assert.equal(gone.status,404)
  assert.doesNotMatch(await gone.text(), /Cómo firmo/)
  const sitemap = await discovery('/sitemap.xml',origin,articles).text()
  assert.match(sitemap, /\/a\/una<\/loc>/)
  assert.doesNotMatch(sitemap, /studio|api|mcp/)
})

test('guide markup escapes text and restricts embedded media to local paths',()=>{
  const html=markup('<b>test</b> ![A "quote"](/media/demo.png) ![Video](/media/demo.webm) ![Remote](https://example.org/image.png)')
  assert.match(html,/&lt;b&gt;/)
  assert.match(html,/alt="A &quot;quote&quot;"/)
  assert.match(html,/<video controls/)
  assert.equal(html.match(/<img /g).length,1)
})

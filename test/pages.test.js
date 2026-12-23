import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {page,discovery,agentText} from '../src/pages.js'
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

test('agents get each published guide as Markdown and an index of them',async()=>{
  const guides = [...articles,{slug:'dos',title:'Abordar',product:'Ferry',category:'Viaje',updated:2000,
    body:'Mira ![el muelle](/media/muelle.png) y [la guía](/a/una).\n\n!flow Embarque | Llega | Muestra el pase\n\n!flow Solo | uno\n\n[Fuera](https://example.org/x) [No](//example.org/y)'},
    {slug:'tres',title:'Sin\ntema',updated:3000,body:'Texto.'}]
  const index = await agentText('/llms.txt',origin,site,guides).text()
  assert.ok(index.startsWith('# Prueba & aliados\n\n> Busca una guía\n'))
  assert.match(index,/## Inicio\n\n- \[¿Cómo firmo\?\]\(https:\/\/guides\.example\/a\/una\.md\)/)
  assert.match(index,/## Ferry · Viaje\n\n- \[Abordar\]\(https:\/\/guides\.example\/a\/dos\.md\)/)
  const copy = agentText('/a/dos.md',origin,site,guides)
  assert.equal(copy.headers.get('content-type'),'text/markdown; charset=utf-8')
  assert.equal(copy.headers.get('link'),'<https://guides.example/a/dos>; rel="canonical"')
  assert.equal(await copy.text(),'# Abordar\n\nMira ![el muelle](https://guides.example/media/muelle.png) y [la guía](https://guides.example/a/una).\n\n'+
    'Embarque\n\n1. Llega\n2. Muestra el pase\n\n!flow Solo | uno\n\n[Fuera](https://example.org/x) [No](//example.org/y)\n')
  assert.match(index,/## General\n\n- \[Sin tema\]\(https:\/\/guides\.example\/a\/tres\.md\)/)
  assert.match(markup('!flow Solo | uno'),/^<p>!flow Solo \| uno<\/p>$/)
  assert.equal(agentText('/a/nada.md',origin,site,guides).status,404)
  const html = await (await page(assets,new URL(origin+'/a/una'),site,articles)).text()
  assert.ok(html.includes('<link rel="alternate" type="text/markdown" href="https://guides.example/a/una.md">'))
})

test('guide markup escapes text and restricts embedded media to local paths',()=>{
  const html=markup('<b>test</b> ![A "quote"](/media/demo.png) ![Video](/media/demo.webm) ![Remote](https://example.org/image.png)')
  assert.match(html,/&lt;b&gt;/)
  assert.match(html,/alt="A &quot;quote&quot;"/)
  assert.match(html,/<video controls/)
  assert.equal(html.match(/<img /g).length,1)
})

test('customer branding replaces default art and respects credit preference without JS',async()=>{
  const branded = {...site,logo:'/brand/logo.png?v=2',favicon:'/brand/favicon.png?v=2',
    support:'https://example.com/support',attribution:false}
  const html = await (await page(assets,new URL(origin),branded,articles)).text()
  for (const value of [branded.logo,branded.favicon,branded.support,'Contactar a soporte']) assert.ok(html.includes(value))
  assert.doesNotMatch(html,/class="coast"|Ask the Keeper|href="\/studio"/)
})

test('flow diagrams stay readable as text and escape each step',()=>{
  const html=markup('!flow Fare | <ticket> | 2 & 3\n\nNext')
  assert.equal(html,'<figure><figcaption>Fare</figcaption><ol><li>&lt;ticket&gt;</li><li>2 &amp; 3</li></ol></figure><p>Next</p>')
})

test('a single product keeps topics visible and old topic links useful',async()=>{
  const {directory,topicPath}=await import('../public/format.js')
  const guides=[...articles,{...articles[0],slug:'dos',category:'Pago'}].map(a=>({...a,product:'A & B'}))
  const all=directory(guides,true)
  assert.match(all,/A &amp; B/)
  assert.match(all,/2 guías/)
  assert.doesNotMatch(all,/Todos los productos/)
  for (const hash of ['#topic-Inicio',topicPath('Inicio','A & B')]) {
    const one=directory(guides,true,hash)
    assert.match(one,/a\/una/)
    assert.doesNotMatch(one,/a\/dos/)
  }
})

test('legacy topic links exclude unrelated products and unassigned topics keep their own scope',async()=>{
  const {directory}=await import('../public/format.js')
  const items=[
    {product:'A',category:'Start',slug:'one'},
    {product:'B',category:'Pay',slug:'two'},
    {category:'Start',slug:'three'},
    {category:'Pay',slug:'four'}
  ].map(a=>({...a,title:a.slug}))
  const old=directory(items,false,'#topic-Start')
  assert.match(old,/a\/one/)
  assert.match(old,/a\/three/)
  assert.doesNotMatch(old,/a\/(two|four)/)
  const unassigned=directory(items,false,'#product-/topic-Start')
  assert.match(unassigned,/href="\/#product-"/)
  assert.match(unassigned,/href="\/#product-\/topic-Pay"/)
  assert.match(unassigned,/a\/three/)
  assert.doesNotMatch(unassigned,/a\/(one|two|four)/)
})

test('a logo and the lighthouse can coexist without changing the document structure',async () => {
  const brand = {...site,name:'{{content}} & Cove',logo:'/brand/logo.png',coast:true}
  const html = await (await page(assets,new URL(origin),brand,articles)).text()
  assert.match(html,/class="logo"/)
  assert.match(html,/class="coast"/)
  assert.match(html,/{{content}} &amp; Cove/)
  const plain = await (await page(assets,new URL(origin),{...site,coast:false},articles)).text()
  assert.doesNotMatch(plain,/class="coast"/)
})

test('the documented browser walks are the commands CI runs, in its order',async()=>{
  const workflow = await readFile('.github/workflows/check.yml','utf8')
  const blocks = (await readFile('CONTRIBUTING.md','utf8')).match(/(?<=```sh\n)[^]*?(?=\n```)/g)
  let from = 0
  for (const command of blocks.flatMap(block=>block.split('\n'))) {
    from = workflow.indexOf(command,from)
    assert.notEqual(from,-1,command)
    from += command.length
  }
  assert.match(blocks.at(-1),/test\/walk\.mjs/)
})

test('all app surfaces import the system and use its palette and typefaces',async()=>{
  for (const file of ['public/index.html','public/studio.html','src/worker.js']) {
    const source = await readFile(file,'utf8')
    assert.match(source,/href="\/system.css"/,file)
  }
  for (const name of ['reader','studio','media']) {
    const css = await readFile('public/'+name+'.css','utf8')
    assert.doesNotMatch(css,/#[a-f0-9]{3,8}(?=[; }])|\b(?:white(?!-)|black|Georgia|system-ui)\b|(?:rgb|hsl)a?\(/i,name)
  }
})

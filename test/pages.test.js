import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {page,discovery,agentText} from '../src/pages.js'
import {blockEnd, excerpt, markup} from '../public/format.js'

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
    body:'Mira ![el muelle](/media/muelle.png) y [la guía](/a/una).\n\n!flow Embarque | Llega | Muestra el pase\n\n!flow Solo | uno\n\n[Fuera](https://example.org/x) [No](//example.org/y) `![Muelle](/media/muelle.mp4)`'},
    {slug:'tres',title:'Sin\ntema',updated:3000,body:'Texto.'}]
  const index = await agentText('/llms.txt',origin,site,guides).text()
  assert.ok(index.startsWith('# Prueba & aliados\n\n> Busca una guía\n'))
  assert.match(index,/## Inicio\n\n- \[¿Cómo firmo\?\]\(https:\/\/guides\.example\/a\/una\.md\)/)
  assert.match(index,/## Ferry · Viaje\n\n- \[Abordar\]\(https:\/\/guides\.example\/a\/dos\.md\)/)
  const copy = agentText('/a/dos.md',origin,site,guides)
  assert.equal(copy.headers.get('content-type'),'text/markdown; charset=utf-8')
  assert.equal(copy.headers.get('link'),'<https://guides.example/a/dos>; rel="canonical"')
  assert.equal(await copy.text(),'# Abordar\n\nMira ![el muelle](https://guides.example/media/muelle.png) y [la guía](https://guides.example/a/una).\n\n'+
    'Embarque\n\n1. Llega\n2. Muestra el pase\n\n!flow Solo | uno\n\n[Fuera](https://example.org/x) [No](//example.org/y) `![Muelle](/media/muelle.mp4)`\n')
  assert.match(index,/## General\n\n- \[Sin tema\]\(https:\/\/guides\.example\/a\/tres\.md\)/)
  assert.match(markup('!flow Solo | uno'),/^<p>!flow Solo \| uno<\/p>$/)
  assert.equal(agentText('/a/nada.md',origin,site,guides).status,404)
  const html = await (await page(assets,new URL(origin+'/a/una'),site,articles)).text()
  assert.ok(html.includes('<link rel="alternate" type="text/markdown" href="https://guides.example/a/una.md">'))
})

test('a description is the first paragraph in plain words, cut at a word',async()=>{
  assert.equal(excerpt('\n**Abre** [la guía](/a/una)\ny `firma`.\n\nOtro.',150),'Abre la guía y firma.')
  assert.equal(excerpt('![El muelle](/media/muelle.png) Abre Ajustes > Equipo y copia API_KEY.',150),'El muelle Abre Ajustes > Equipo y copia API_KEY.')
  assert.equal(excerpt('## Antes\n- Elige **uno**\n- Paga 2 * 3',150),'Antes Elige uno Paga 2 * 3')
  assert.equal(excerpt('!flow Cambio | Abre | Guarda\n\nOtro.',150),'Cambio: Abre, Guarda')
  assert.equal(excerpt('uno dos tres',12),'uno dos tres')
  assert.equal(excerpt('uno dos tres',11),'uno dos…')
  const long = [{...articles[0],body:'Lee [la guía](/a/una). '+'palabra '.repeat(40)}]
  const html = await (await page(assets,new URL(origin+'/a/una'),site,long)).text()
  const [,description] = html.match(/<meta name="description" content="([^"]*)">/)
  assert.ok(description.startsWith('Lee la guía. palabra') && description.endsWith(' palabra…') && description.length<=160,description)
})

test('a link in a translation opens the guide in the same language where it is published',async()=>{
  const german = {...site,locale:'de',base:'/de',default:'es',languages:['es','de']}
  const body = '[Preis](/a/precio#section-3) [Hund](/a/perro) [Original](/a/cambio) [Bild](/media/a.png) [Fern](https://x.example/a/precio) [Voll]('+origin+'/a/precio#section-3) `[So](/a/precio)` **[Fett](/a/precio)**'
  const guides = [{slug:'aenderung',title:'Ändern',body,updated:1000,alternates:{es:'/a/cambio'}},
    {slug:'preis',title:'Preis',body:'5',updated:1000,alternates:{es:'/a/precio'}}]
  const html = await (await page(assets,new URL(origin+'/de/a/aenderung'),german,guides)).text()
  for (const href of ['/de/a/preis"','/a/perro"','/a/cambio" rel="noreferrer">Original<','/media/a.png"','https://x.example/a/precio"']) assert.ok(html.includes('<a href="'+href),href)
  assert.ok(!html.includes('"/a/precio'))
  assert.ok(html.includes('<code>[So](/a/precio)</code>') && html.includes('<strong>[Fett](/a/precio)</strong>'))
  assert.match(html,/<a href="\/de\/a\/preis" rel="noreferrer">Voll<\/a>/)
  assert.match(await agentText('/de/a/aenderung.md',origin,german,guides).text(),/\[Preis\]\(https:\/\/guides\.example\/de\/a\/preis\) \[Hund\]\(https:\/\/guides\.example\/a\/perro\).* \[Voll\]\(https:\/\/guides\.example\/de\/a\/preis\)/)
  // The original keeps every link it was written with, one to a translation included.
  const spanish = {...german,locale:'es',base:''}
  const original = [{slug:'cambio',title:'Cambio',body:'[Deutsch](/de/a/preis) [Precio](/a/precio#section-3)',updated:1000,alternates:{de:'/de/a/aenderung'}},
    {slug:'precio',title:'Precio',body:'5',updated:1000,alternates:{de:'/de/a/preis'}}]
  const plain = await (await page(assets,new URL(origin+'/a/cambio'),spanish,original)).text()
  assert.ok(plain.includes('<a href="/de/a/preis"') && plain.includes('<a href="/a/precio#section-3"'))
})

test('no file for readers looks behind in a pattern, which stops Safari before 16.4', async () => {
  for (const file of await readdir('public')) assert.doesNotMatch(await readFile('public/'+file,'utf8'), /\(\?<[=!]/, file)
})

test('a bracket before a link is text', () => {
  assert.equal(markup('![Step [1](/media/x.png)'),'<p><img loading="lazy" src="/media/x.png" alt="Step [1"></p>')
  assert.equal(excerpt('![Step [1](/media/x.png) and [[prices](https://example.org/p)]',100),'Step [1 and [prices]')
  assert.equal(markup('[See [prices](https://example.org/p)]'),'<p>[See <a href="https://example.org/p" rel="noreferrer">prices</a>]</p>')
  assert.equal(markup('Press [ to open the [menu](/a/menu).'),'<p>Press [ to open the <a href="/a/menu" rel="noreferrer">menu</a>.</p>')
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

const fares = '| Route | Adult | Child |\n|:---|:-:|---:|\n| North Cove | 12 | 6 |\n| South Cove | 9 | 4 |'
const cellsOf = html => Array.from(html.matchAll(/<tr>(.*?)<\/tr>/g),([,row]) => Array.from(row.matchAll(/<(t[hd])[^>]*>(.*?)<\/\1>/g),([,,cell]) => cell))

test('a table keeps every value under its heading and says what it is about',()=>{
  assert.equal(markup('Prices.\n'+fares+'\nPer person.'),'<p>Prices.</p>'+
    '<div class="table" role="group" tabindex="0" aria-label="Route, Adult, Child"><table><thead>'+
    '<tr><th scope="col">Route</th><th scope="col">Adult</th><th scope="col">Child</th></tr></thead><tbody>'+
    '<tr><th scope="row">North Cove</th><td>12</td><td>6</td></tr><tr><th scope="row">South Cove</th><td>9</td><td>4</td></tr></tbody></table></div><p>Per person.</p>')
  assert.deepEqual(cellsOf(markup('Route | Adult\r\n--- | ---\r\nNorth Cove | 12')),[['Route','Adult'],['North Cove','12']])
  // A heading, a list item and a flow end it and keep their own look.
  assert.match(markup(fares+'\n## Dogs | cats\n- 2 | 3\n!flow Pay | Card | Cash'),/<\/div><h2 id="section-1">Dogs \| cats<\/h2><ul><li>2 \| 3<\/li><\/ul><figure>/)
})

test('lines with pipes are ordinary text without a header and as many dashes',()=>{
  for (const lines of [['a | b','c | d'],['a | b','| --- |'],['a | b','--- | -x-'],['a','---'],['a | b','','--- | ---'],['--- | ---'],['a \\| b','--- | ---']]) {
    assert.doesNotMatch(markup(lines.join('\n')),/<table|role=/,lines.join('/'))
  }
  assert.equal(markup('a | b\nc | d'),'<p>a | b<br>c | d</p>')
  assert.equal(markup('## a | b\n--- | ---'),'<h2 id="section-1">a | b</h2><p>--- | ---</p>')
  assert.equal(markup('- a | b\n--- | ---'),'<ul><li>a | b</li></ul><p>--- | ---</p>')
  assert.equal(markup('!flow Fare | Pay | Go\n--- | --- | ---'),'<figure><figcaption>Fare</figcaption><ol><li>Pay</li><li>Go</li></ol></figure><p>--- | --- | ---</p>')
})

test('no value of a table vanishes: short and long rows, a pipe in a cell, an empty heading',()=>{
  const table = rows => markup('| Route | Adult |\n| --- | --- |\n'+rows)
  assert.match(table('| North Cove |'),/<tr><th scope="row">North Cove<\/th><td colspan="1"><\/td><\/tr>/)
  assert.match(table('| | 12 |'),/<tbody><tr><td><\/td><td>12<\/td><\/tr>/)
  const long = table('| North Cove | 12 | 6 | dogs free |')
  assert.deepEqual(cellsOf(long)[1],['North Cove','12','6','dogs free'])
  assert.match(long,/<th scope="col">Adult<\/th><td colspan="2"><\/td><\/tr><\/thead>/)
  assert.deepEqual(cellsOf(table('| A \\| B | `x \\| y` |'))[1],['A | B','<code>x | y</code>'])
  assert.match(markup('| | Adult |\n| --- | --- |\n| North Cove | 12 |'),/aria-label="Adult"><table><thead><tr><td><\/td><th scope="col">Adult</)
  assert.match(markup('| | |\n| --- | --- |\n| **North** Cove | 12 |'),/aria-label="North Cove, 12"/)
})

test('a new block goes under the line the cursor is in, and under the whole table',()=>{
  const text = 'Prices.\nPer person.\n'+fares+'\nDogs | cats\n\nEnd', after = part => text.indexOf(part)+part.length
  for (const [place,end] of [[0,'Prices.'],[7,'Prices.'],[8,'Per person.'],[text.length,'\nEnd'],[after('cats')+1,'cats\n']]) assert.equal(blockEnd(text,place),after(end))
  // From its first character to its last, the table stays whole. A line with a pipe right under it is its last row.
  for (let place = text.indexOf(fares); place <= after('cats'); place++) assert.equal(blockEnd(text,place),after('cats'),'at '+place)
  assert.equal(blockEnd('a | b\nc | d',2),5)
})

test('a cell holds bold, code, links and pictures, and escapes the rest',()=>{
  const html = markup('| "Fare" | <b>Note</b> |\n| --- | --- |\n| **12** `EUR` | [Dogs](/a/pets) ![Gate](/media/gate.png) |')
  assert.ok(html.includes('aria-label="&quot;Fare&quot;, &lt;b&gt;Note&lt;/b&gt;"'))
  assert.deepEqual(cellsOf(html),[['&quot;Fare&quot;','&lt;b&gt;Note&lt;/b&gt;'],
    ['<strong>12</strong> <code>EUR</code>','<a href="/a/pets" rel="noreferrer">Dogs</a> <img loading="lazy" src="/media/gate.png" alt="Gate">']])
})

test('a description reads a table as words and the Markdown copy keeps it as written',async()=>{
  assert.equal(excerpt(fares,150),'Route, Adult, Child; North Cove, 12, 6; South Cove, 9, 4')
  assert.equal(excerpt('Prices:\n'+fares.replace('12','**12**').replace('| 4 |','| |')+'\nPer person.\n\nMore.',150),
    'Prices: Route, Adult, Child; North Cove, 12, 6; South Cove, 9 Per person.')
  assert.equal(excerpt('a | b',150),'a | b')
  const body = fares.replace('South Cove','[South Cove](/a/una)')
  const guides = [articles[0],{slug:'fares',title:'Fares',body,updated:1000}]
  assert.equal(await agentText('/a/fares.md',origin,site,guides).text(),'# Fares\n\n'+fares.replace('South Cove','[South Cove](https://guides.example/a/una)')+'\n')
})

test('flow diagrams stay readable as text and escape each step',()=>{
  const html=markup('!flow Fare | <ticket> | 2 & 3\n\nNext')
  assert.equal(html,'<figure><figcaption>Fare</figcaption><ol><li>&lt;ticket&gt;</li><li>2 &amp; 3</li></ol></figure><p>Next</p>')
})

test('a single product keeps topics visible and old topic links useful',async()=>{
  const {directory,topicPath}=await import('../public/format.js')
  const guides=[...articles,{...articles[0],slug:'dos',category:'Pago'}].map(a=>({...a,product:'A & B'}))
  const all=directory(guides,{locale:'es'})
  assert.match(all,/A &amp; B/)
  assert.match(all,/2 guías/)
  assert.doesNotMatch(all,/Todos los productos/)
  for (const hash of ['#topic-Inicio',topicPath('Inicio','A & B')]) {
    const one=directory(guides,{locale:'es'},hash)
    assert.match(one,/a\/una/)
    assert.doesNotMatch(one,/a\/dos/)
  }
})

test('topics follow the order the owner set, and the others come after as they are',async()=>{
  const {directory,topicList}=await import('../public/format.js')
  const items=['Pay','Trips','Start','Pets'].map(category=>({title:category,slug:category.toLowerCase(),category}))
  const order=site=>[...directory(items,{locale:'en',...site}).matchAll(/<section class="group" id="topic-(\w+)"/g)].map(match=>match[1])
  assert.deepEqual(order({}),['Pay','Trips','Start','Pets'])
  assert.deepEqual(order({topics:['Start','Gone','Trips']}),['Start','Trips','Pay','Pets'])
  // The list to edit keeps stored names no guide uses at the moment and adds the rest in the order of the page.
  assert.deepEqual(topicList(items,{locale:'en',topics:['Start','Gone']}),['Start','Gone','Pay','Trips','Pets'])
  assert.deepEqual(topicList([...items,{title:'x'}],{locale:'en'}),['Pay','Trips','Start','Pets','General'])
  assert.equal(topicList(Array.from({length:120},(_,i)=>({category:'T'+i})),{locale:'en'}).length,100)
  assert.match(directory(items,{locale:'en',topics:['Start']}),/All guides<\/a><a href="\/#topic-Start"/)
})

test('the guides the owner lists come first in their topic, and the others follow as they are',async()=>{
  const {directory}=await import('../public/format.js')
  const items=['upgrade','fares','install','demo'].map(slug=>({title:slug,slug,category:slug==='fares' ? 'Pay' : 'Start'}))
  const order=site=>[...directory(items,{locale:'en',...site}).matchAll(/class="entry" href="\/a\/(\w+)"/g)].map(match=>match[1])
  assert.deepEqual(order({}),['upgrade','install','demo','fares'])
  assert.deepEqual(order({guides:['install','gone','demo']}),['install','demo','upgrade','fares'])
})

test('a pasted address names one published original, or nothing',async()=>{
  const {slugAt}=await import('../public/format.js')
  const items=[{slug:'install',alternates:{es:'/es/a/instalar'}},{slug:'fares'}]
  for (const line of ['install',' https://help.example.org/a/install ','https://old.example.org/a/install/','https://help.example.org/a/install.md',
    'https://help.example.org/a/install?x=1#step-2','/a/install?ids=1,2','/a/install#:~:text=Open,Save','/a/install','https://help.example.org/es/a/instalar']) assert.equal(slugAt(line,items),'install',line)
  for (const line of ['','https://help.example.org/','https://help.example.org/a/','https://example.org/blog/install','/a/install /a/fares',
    '/a/install, /a/fares','/a/install,/a/fares','/a/install;/a/fares',
    '/a/install#step-2 /a/fares','/a/install?x=1,/a/fares','/a/install#x|/a/fares','install,fares','install fares','/a/install#a;/a/fares#b','gone']) assert.equal(slugAt(line,items),null,line)
  assert.equal(slugAt('https://help.example.org/a/gone#x',items,['gone']),'gone')
})

test('legacy topic links exclude unrelated products and unassigned topics keep their own scope',async()=>{
  const {directory}=await import('../public/format.js')
  const items=[
    {product:'A',category:'Start',slug:'one'},
    {product:'B',category:'Pay',slug:'two'},
    {category:'Start',slug:'three'},
    {category:'Pay',slug:'four'}
  ].map(a=>({...a,title:a.slug}))
  const old=directory(items,{locale:'en'},'#topic-Start')
  assert.match(old,/a\/one/)
  assert.match(old,/a\/three/)
  assert.doesNotMatch(old,/a\/(two|four)/)
  const unassigned=directory(items,{locale:'en'},'#product-/topic-Start')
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

test('every reader string exists in each shipped language and every string a module asks for is in the table',async()=>{
  const {strings,shipped} = await import('../public/strings.js')
  const keys = new Set(shipped.flatMap(lang=>Object.keys(strings[lang])))
  assert.deepEqual(shipped,['en','es','de'])
  // The whole table, written out. A changed reader string fails here until this copy is changed on purpose.
  assert.deepEqual(strings,{
    en: {
      language:'English', en:'English', es:'Spanish', de:'German', helpCenter:'Help center', question:'How can we help?', contact:'Contact support',
      searchGuides:'Search the guides', searchIn:'Search in ', noMatches:'No guide matched. Try the name of the item or action you need.',
      closest:'No full match. Closest guides:',
      clearSearch:'Clear search', oneResult:'1 result', results:' results',
      noGuides:'No guides have been published yet.', loadFailed:'Couldn’t load the guides.', retry:'Try again',
      otherGuides:'Other guides', general:'General', allProducts:'All products', allTopics:'All guides', guide:' guide', guides:' guides',
      everyGuide:'Every guide is available in ', moreGuide:' more guide in ', moreGuides:' more guides in ',
      back:'← All guides', unavailable:'Guide unavailable', trySearch:'Try searching for the topic above.',
      onThisPage:'On this page', related:'Related guides', updated:'Updated ',
      helpful:'Was this helpful?', yes:'Yes', no:'No', thanks:'Thanks for your feedback!', voteFailed:'Vote failed. Try again.',
      copyLink:'Copy link', linkCopied:'Link copied', copyPrompt:'Copy this link',
      languages:'Other languages', credit:'Powered by ',
      noScript:'Enable JavaScript to search.'
    },
    es: {
      language:'Español', en:'inglés', es:'español', de:'alemán', helpCenter:'Centro de ayuda', question:'¿En qué te ayudamos?', contact:'Contactar a soporte',
      searchGuides:'Buscar en las guías', searchIn:'Buscar en ', noMatches:'Ninguna guía coincide. Prueba con el nombre de lo que buscas o la acción que quieres realizar.',
      closest:'Ninguna coincide del todo. Las guías más cercanas:',
      clearSearch:'Borrar búsqueda', oneResult:'1 resultado', results:' resultados',
      noGuides:'Aún no hay guías publicadas.', loadFailed:'No se pudieron cargar las guías.', retry:'Reintentar',
      otherGuides:'Otras guías', general:'General', allProducts:'Todos los productos', allTopics:'Todas las guías', guide:' guía', guides:' guías',
      everyGuide:'Todas las guías están disponibles en ', moreGuide:' guía más en ', moreGuides:' guías más en ',
      back:'← Todas las guías', unavailable:'Guía no disponible', trySearch:'Busca el tema en el buscador.',
      onThisPage:'En esta guía', related:'Guías relacionadas', updated:'Actualizado el ',
      helpful:'¿Te sirvió esta guía?', yes:'Sí', no:'No', thanks:'¡Gracias por tu opinión!', voteFailed:'No se pudo enviar. Inténtalo de nuevo.',
      copyLink:'Copiar enlace', linkCopied:'Enlace copiado', copyPrompt:'Copia este enlace',
      languages:'Otros idiomas', credit:'Creado con ',
      noScript:'Activa JavaScript para buscar.'
    },
    de: {
      language:'Deutsch', en:'Englisch', es:'Spanisch', de:'Deutsch', helpCenter:'Hilfecenter', question:'Wie können wir Ihnen helfen?', contact:'Support kontaktieren',
      searchGuides:'Anleitungen durchsuchen', searchIn:'Suche in ', noMatches:'Keine Anleitung gefunden. Suchen Sie nach dem Namen des gesuchten Elements oder nach der gewünschten Aktion.',
      closest:'Kein vollständiger Treffer. Am ehesten passen:',
      clearSearch:'Suche löschen', oneResult:'1 Treffer', results:' Treffer',
      noGuides:'Es wurden noch keine Anleitungen veröffentlicht.', loadFailed:'Die Anleitungen konnten nicht geladen werden.', retry:'Erneut versuchen',
      otherGuides:'Weitere Anleitungen', general:'Allgemein', allProducts:'Alle Produkte', allTopics:'Alle Anleitungen', guide:' Anleitung', guides:' Anleitungen',
      everyGuide:'Alle Anleitungen finden Sie auf ', moreGuide:' weitere Anleitung auf ', moreGuides:' weitere Anleitungen auf ',
      back:'← Alle Anleitungen', unavailable:'Anleitung nicht verfügbar', trySearch:'Suchen Sie oben nach dem Thema.',
      onThisPage:'Auf dieser Seite', related:'Verwandte Anleitungen', updated:'Aktualisiert am ',
      helpful:'War diese Anleitung hilfreich?', yes:'Ja', no:'Nein', thanks:'Vielen Dank für Ihre Rückmeldung!', voteFailed:'Ihre Rückmeldung konnte nicht gesendet werden. Bitte versuchen Sie es erneut.',
      copyLink:'Link kopieren', linkCopied:'Link kopiert', copyPrompt:'Kopieren Sie diesen Link',
      languages:'Weitere Sprachen', credit:'Erstellt mit ',
      noScript:'Bitte aktivieren Sie JavaScript, um die Suche zu nutzen.'
    }
  })
  for (const lang of shipped) assert.deepEqual(Object.keys(strings[lang]),Object.keys(strings.en),lang)
  // German addresses the reader formally.
  assert.doesNotMatch(Object.values(strings.de).join(' '),/\b(du|dich|dir|dein\w*|euch|euer\w*)\b/i)
  assert.match(strings.de.noMatches,/ Sie /)
  for (const lang of shipped) {
    for (const key of keys) assert.ok(typeof strings[lang][key]==='string' && strings[lang][key].trim(),lang+' lacks '+key)
  }
  for (const file of ['public/reader.js','public/article.js','public/format.js','public/header.js','src/pages.js']) {
    const source = await readFile(file,'utf8')
    const used = Array.from(source.matchAll(/\bt\.(\w+)/g),match=>match[1])
    assert.ok(used.length,file)
    for (const key of used) assert.ok(keys.has(key),file+' asks for '+key)
    assert.doesNotMatch(source,/\bes\?|\bspanish\b/,file)
  }
})

test('a page in two languages names both and a page in one names neither',async()=>{
  const both = {...site,languages:['es','en'],default:'es',base:''}
  const guides = [{...articles[0],lang:'es',alternates:{en:'/en/a/one'}},{...articles[0],slug:'dos',lang:'es',alternates:{}}]
  const html = await (await page(assets,new URL(origin+'/a/una'),both,guides)).text()
  for (const part of ['<link rel="canonical" href="https://guides.example/a/una">',
    '<link rel="alternate" hreflang="es" href="https://guides.example/a/una">',
    '<link rel="alternate" hreflang="en" href="https://guides.example/en/a/one">',
    '<link rel="alternate" hreflang="x-default" href="https://guides.example/a/una">',
    '<span lang="es" aria-current="true">Español</span><a href="/en/a/one" lang="en" hreflang="en">English</a>']) assert.ok(html.includes(part),part)
  const alone = await (await page(assets,new URL(origin+'/a/dos'),both,guides)).text()
  assert.doesNotMatch(alone,/hreflang="x-default"|rel="alternate" hreflang/)
  assert.ok(alone.includes('<a href="/en/" lang="en" hreflang="en">English</a>'))
  const english = {...both,locale:'en',base:'/en'}
  const translated = [{...articles[0],slug:'one',title:'How do I sign?',lang:'en',alternates:{es:'/a/una'}}]
  const home = await (await page(assets,new URL(origin+'/en/'),english,translated)).text()
  for (const part of ['<html lang="en">','href="/en/a/one"','<a href="/en/" id="brand"','hreflang="x-default" href="https://guides.example/"',
    'Every guide is available in <a href="/" hreflang="es">Spanish</a>.']) assert.ok(home.includes(part),part)
  assert.equal((await page(assets,new URL(origin+'/a/one'),english,translated)).status,404)
  const sitemap = await discovery('/sitemap.xml',origin,guides,both,[[english,translated]]).text()
  assert.ok(sitemap.includes('<url><loc>https://guides.example/en/a/one</loc><lastmod>1970-01-01T00:00:01.000Z</lastmod>'+
    '<xhtml:link rel="alternate" hreflang="es" href="https://guides.example/a/una"/>'+
    '<xhtml:link rel="alternate" hreflang="en" href="https://guides.example/en/a/one"/>'+
    '<xhtml:link rel="alternate" hreflang="x-default" href="https://guides.example/a/una"/></url>'))
  assert.equal(await discovery('/sitemap.xml',origin,articles).text(),'<?xml version="1.0" encoding="UTF-8"?>'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://guides.example/</loc></url>'+
    '<url><loc>https://guides.example/a/una</loc><lastmod>1970-01-01T00:00:01.000Z</lastmod></url></urlset>')
  const index = await agentText('/en/llms.txt',origin,english,translated).text()
  assert.ok(index.endsWith('- [How do I sign?](https://guides.example/en/a/one.md)\n\n## Other languages\n\n- [Español](https://guides.example/llms.txt)\n'))
  assert.equal(agentText('/en/a/one.md',origin,english,translated).headers.get('content-language'),'en')
  assert.equal(agentText('/a/one.md',origin,english,translated).status,404)
})

test('a German page is German throughout, with every language in the switcher under its own name',async()=>{
  const three = {...site,name:'Cove Ferry',languages:['es','en','de'],default:'es',base:'/de',locale:'de',
    description:'Fahrkarten, Boarding und Reisen zwischen den Inseln.',untranslated:2,support:'https://example.org/hilfe'}
  const guides = [{slug:'fahrplan',title:'Was passiert bei einer Fahrplanänderung?',category:'Fahrkarten',lang:'de',updated:Date.UTC(2026,11,23),
    body:'Wir schreiben Ihnen.\n\n## Neue Abfahrt\nSehen Sie nach.\n\n## Erstattung\nAuf Wunsch.',alternates:{es:'/a/cambio',en:'/en/a/change'}},
    {slug:'fahrrad',title:'Kann ich ein Fahrrad mitnehmen?',category:'Fahrkarten',lang:'de',updated:2000,body:'Ja.',alternates:{}}]
  const home = await (await page(assets,new URL(origin+'/de/'),three,guides)).text()
  for (const part of ['<html lang="de">','<title>Hilfecenter · Cove Ferry</title>','<h1 id="question">Wie können wir Ihnen helfen?</h1>',
    '<p id="description">Fahrkarten, Boarding und Reisen zwischen den Inseln.</p>','Support kontaktieren ↗','<span id="label">Hilfecenter</span>',
    '<span class="languages"><a href="/" lang="es" hreflang="es">Español</a><a href="/en/" lang="en" hreflang="en">English</a>'+
      '<span lang="de" aria-current="true">Deutsch</span></span>',
    '<p class="elsewhere">2 weitere Anleitungen auf <a href="/" hreflang="es">Spanisch</a>.</p>',
    '<noscript>Bitte aktivieren Sie JavaScript, um die Suche zu nutzen.</noscript>','Erstellt mit Ask the Keeper']) assert.ok(home.includes(part),part)
  const guide = await (await page(assets,new URL(origin+'/de/a/fahrplan'),three,guides)).text()
  for (const part of ['<a class="back" href="/de/">← Alle Anleitungen</a>','<summary>Auf dieser Seite</summary>','<h2>Verwandte Anleitungen</h2>',
    '<small>Aktualisiert am 23.12.2026</small>','<a href="/a/cambio" lang="es" hreflang="es">Español</a><a href="/en/a/change" lang="en" hreflang="en">English</a>',
    '<link rel="alternate" hreflang="de" href="https://guides.example/de/a/fahrplan">']) assert.ok(guide.includes(part),part)
  const gone = await (await page(assets,new URL(origin+'/de/a/nichts'),three,guides)).text()
  assert.ok(gone.includes('<h1>Anleitung nicht verfügbar</h1><p>Suchen Sie oben nach dem Thema.</p>'))
  const {language,en,es,de,...other} = (await import('../public/strings.js')).strings.en
  const english = Object.values(other).map(value=>value.trim()).filter(value=>value.length>3)
  for (const html of [home,guide,gone]) {
    assert.doesNotMatch(html,/undefined|\bnull\b/)
    for (const value of english) assert.ok(!html.includes('>'+value) && !html.includes(value+'<'),value)
  }
  const {directory} = await import('../public/format.js')
  const line = (locale,untranslated) => /<p class="elsewhere">.*<\/p>|$/.exec(directory(guides,{...three,locale,untranslated}))[0]
  assert.equal(line('de',1),'<p class="elsewhere">1 weitere Anleitung auf <a href="/" hreflang="es">Spanisch</a>.</p>')
  assert.equal(line('en',11),'<p class="elsewhere">11 more guides in <a href="/" hreflang="es">Spanish</a>.</p>')
  assert.equal(line('en',1),'<p class="elsewhere">1 more guide in <a href="/" hreflang="es">Spanish</a>.</p>')
  assert.equal(line('de',0),'')
  assert.equal(line('es',5),'')
  // A guide without a topic is filed under the page's own word for it. English and Spanish keep the word and the anchor they had.
  const loose = [{slug:'ohne',title:'Ohne Thema',body:'Text.',updated:1}]
  assert.ok(directory(loose,three).includes('<section class="group" id="topic-Allgemein"><h2>Allgemein<small>1</small></h2>'))
  for (const locale of ['en','es']) {
    assert.ok(directory(loose,{...three,locale}).includes('<section class="group" id="topic-General"><h2>General<small>1</small></h2>'),locale)
  }
  assert.match(await agentText('/de/llms.txt',origin,three,loose).text(),/## Allgemein\n\n- \[Ohne Thema\]/)
  assert.equal(line('de'),'<p class="elsewhere">Alle Anleitungen finden Sie auf <a href="/" hreflang="es">Spanisch</a>.</p>')
  assert.equal(line('en'),'<p class="elsewhere">Every guide is available in <a href="/" hreflang="es">Spanish</a>.</p>')
})

test('all app surfaces import the system and use its palette and typefaces',async()=>{
  for (const file of ['public/index.html','public/studio.html','src/consent.js']) {
    const source = await readFile(file,'utf8')
    assert.match(source,/href="\/system.css"/,file)
  }
  for (const name of ['reader','studio','media']) {
    const css = await readFile('public/'+name+'.css','utf8')
    assert.doesNotMatch(css,/#[a-f0-9]{3,8}(?=[; }])|\b(?:white(?!-)|black|Georgia|system-ui)\b|(?:rgb|hsl)a?\(/i,name)
  }
})

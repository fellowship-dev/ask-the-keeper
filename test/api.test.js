import {team,pendingInvite,membership} from '../src/team.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import worker from '../src/app.js'
import {agentOf, bilingual, english, fixture, rpc} from './fixture.js'
import {agentExample} from '../scripts/demo.mjs'
import {languages} from '../src/branding.js'
import * as frozen from './frozen/store-bfec417.js'

const guide = {title:'Cambiar correo', body:'Abre tu cuenta.', keywords:'email', category:'Perfil'}

test('first publish, private revision, stale edits, anonymous links and withdrawal', async t => {
  const {call, json, manage, save, publish, change, catalog} = fixture(t)
  assert.deepEqual((await catalog()).articles, [])
  const draft = await save(guide)
  assert.equal(draft.version, 1)
  assert.deepEqual((await json(manage())).articles, [draft])
  const path = '/a/' + draft.slug
  assert.equal((await call(path)).status, 404)
  assert.equal((await call(path+'.md')).status, 404)
  assert.doesNotMatch(await (await call('/llms.txt')).text(), /Cambiar correo/)
  assert.deepEqual((await catalog()).articles, [])
  const live = await publish(draft)
  assert.equal(live.version, live.publishedVersion)
  assert.equal(live.version, 2)
  assert.equal(await (await call(path+'.md')).text(), '# Cambiar correo\n\nAbre tu cuenta.\n')
  assert.match(await (await call('/llms.txt')).text(), new RegExp('\\]\\(https://guides\\.example'+path+'\\.md\\)'))
  const page = await call(path)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /text\/html/)
  assert.match(await page.text(), /reader\.js/)
  const before = await catalog()
  assert.equal(before.site.name, 'Guides')
  assert.equal(before.articles[0].body, guide.body)
  const revision = await save({...live, title:'Nuevo título', body:'Private draft'})
  assert.equal(revision.slug, live.slug)
  assert.equal(revision.publishedVersion, live.version)
  assert.deepEqual(await catalog(), before)
  assert.doesNotMatch(await (await call(path)).text(), /Private draft/)
  assert.doesNotMatch(await (await call(path+'.md')).text(), /Private draft|Nuevo título/)
  for (const stale of [
    {action:'save', article:live}, {action:'publish', ...live},
    {action:'unpublish', ...live}, {action:'save', article:{...guide, slug:live.slug}}
  ]) assert.equal((await manage(stale)).status, 409)
  assert.deepEqual((await json(manage())).articles, [revision])
  const updated = await publish(revision)
  assert.equal((await catalog()).articles[0].body, revision.body)
  const removed = await change({action:'unpublish', id:updated.id, version:updated.version})
  assert.equal(removed.publishedVersion, null)
  assert.equal((await call(path)).status, 404)
  assert.equal((await call(path+'.md')).status, 404)
  assert.deepEqual((await catalog()).articles, [])
  assert.deepEqual((await json(manage())).articles, [removed])
})

test('a refusal someone can cause in Studio carries a code beside its English text', async t => {
  const {env, call, manage, save, publish} = fixture(t)
  const live = await publish(await save(guide))
  const check = {action:'check', id:live.id}
  for (const [response, status, error, code] of [
    [manage({action:'save', article:{...live, body:'x'.repeat(24001)}}), 400, 'body has 24001 characters. Give 1–24000 characters.', 'badArticle'],
    [manage({action:'save', article:{...live, title:' '}}), 400, 'title is empty. Give 1–160 characters.', 'badArticle'],
    [manage({action:'save', article:{...live, keywords:'x'.repeat(301)}}), 400, 'keywords has 301 characters. Give up to 300 characters.', 'badArticle'],
    [manage({action:'save', article:{...live, category:7}}), 400, 'category is not text. Give up to 64 characters.', 'badArticle'],
    [manage({...check, reason:' '}), 400, 'Give a reason of 1–300 characters.', 'badReason'],
    [manage({...check, reason:'Compared', sources:Array(11).fill('Harbour notice 12')}), 400, 'Give up to 10 sources of 1–300 characters each.', 'badSources'],
    [manage({action:'branding', site:{name:' '}}), 400, 'Check the brand fields and HTTPS support link.', 'badBrand'],
    [call('/api/manage?history='+live.id+'&version=9', undefined, env.EDITOR_TOKEN), 404, 'That text is not available. Reload to see the current history.', 'textGone']
  ]) {
    const refused = await response
    assert.deepEqual([refused.status, await refused.json()], [status, {error, code}])
  }
})

test('votes require no browser state and the report keeps historical votes separate', async t => {
  const site = fixture(t)
  const {env,call,save,publish,catalog,json} = site
  const {read} = agentOf(site)
  const {id} = await publish(await save(guide))
  await env.DB.prepare('INSERT INTO votes VALUES (?,?,?)').bind(id,'historical',1).run()
  const vote = event=>call('/api/events',{event,id})
  for (const event of ['yes','no','no']) {
    const result = await vote(event)
    assert.equal(result.status,200)
    assert.equal(result.headers.has('set-cookie'),false)
  }
  assert.deepEqual((await catalog()).signals[id], {yes:2,no:2})
  const query = rpc('tools/call',{name:'usefulness_report'})
  assert.equal((await call('/mcp',query)).status,401)
  const report = await read('usefulness_report')
  assert.equal(report.totals.yes,1)
  assert.equal(report.totals.no,2)
  assert.equal(report.totals.helpfulRate,1/3)
  assert.equal(report.totals.readRate,null)
  // A person in Studio reads the same report.
  assert.deepEqual((await json(call('/api/manage?report=7',undefined,env.EDITOR_TOKEN))).report,report)
  assert.equal((await call('/api/manage?report=7')).status,401)
  assert.equal((await call('/api/manage?report=0',undefined,env.EDITOR_TOKEN)).status,400)
})

test('bounded topic counters reject free text and reports cover only the requested window', async t=>{
  const site = fixture(t)
  const {env,call,save,publish,change,json} = site
  const {use, read} = agentOf(site)
  const draft = await save(guide)
  const id = draft.id
  const send = data=>call('/api/events',data)
  assert.equal((await send({event:'view',id})).status,404)
  const live = await publish(draft)
  for (const body of [
    {event:'view',id,query:'private'}, {event:'search',topic:'someone@example.test'},
    {event:'miss',topic:'billing',day:'2025-12-01'}, {event:'yes',id,total:99},
    {event:'__proto__',id}, {event:'view',topic:'other'}
  ]) assert.equal((await send(body)).status,400)
  for (const event of ['view','read','copy','first_open','result_open']) await json(send({event,id}))
  for (const event of ['search','miss']) await json(send({event,topic:'billing'}))
  await env.DB.prepare("INSERT INTO activity VALUES('2001-01-01','miss','other',20)").run()
  for (const invalid of [0,91]) assert.equal((await use('usefulness_report',{days:invalid})).result.isError,true)
  const report = await read('usefulness_report',{days:7})
  assert.equal(report.totals.searches,2)
  assert.equal(report.totals.misses,1)
  assert.equal(report.totals.openRate,0.5)
  assert.equal(report.totals.resultOpens,2)
  assert.equal(report.articles[0].slug,live.slug)
  assert.equal(report.articles[0].readRate,1)
  assert.equal(report.articles[0].copy,1)
  assert.equal(report.articles[0].helpfulRate,null)
  assert.deepEqual(report.gaps,['billing'])
  assert.deepEqual(report.topics,[{topic:'billing',searches:2,misses:1,missRate:0.5}])
  await change({action:'unpublish',id,version:live.version})
  assert.equal((await send({event:'read',id})).status,404)
})


test('management and MCP require separate configured credentials', async t => {
  const {call, env} = fixture(t)
  const editor = env.EDITOR_TOKEN
  const agent = env.AGENT_TOKEN
  for (const [path, body, token] of [
    ['/api/manage'], ['/api/manage', {action:'save',article:guide}, agent],
    ['/mcp', rpc('tools/list')], ['/mcp', rpc('tools/list'), editor]
  ]) assert.ok([401,403].includes((await call(path,body,token)).status))
  env.EDITOR_TOKEN = 'e'.repeat(31)
  env.AGENT_TOKEN = 'a'.repeat(31)
  assert.equal((await call('/api/manage',undefined,env.EDITOR_TOKEN)).status, 401)
  assert.equal((await call('/mcp',rpc('tools/list'),env.AGENT_TOKEN)).status, 401)
  env.EDITOR_TOKEN = env.AGENT_TOKEN = editor
  assert.equal((await call('/mcp',rpc('tools/list'),editor)).status, 401)
  assert.equal((await call('/api/manage',undefined,editor)).status, 401)
})

test('MCP can draft for editor review and search the public version', async t => {
  const site = fixture(t)
  const {call, json, env, manage, publish, catalog} = site
  const {use, read, refused} = agentOf(site)
  const mcp = (method, params) => json(call('/mcp', rpc(method, params), env.AGENT_TOKEN))
  const init = await mcp('initialize', {protocolVersion:'2025-06-18',capabilities:{},
    clientInfo:{name:'test',version:'1'}})
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.ok(init.result.capabilities.tools)
  const ready = await call('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'},env.AGENT_TOKEN)
  assert.equal(ready.status, 202)
  const list = await mcp('tools/list')
  assert.deepEqual(list.result.tools.map(tool => tool.name).sort(), ['list_behind','list_drafts','list_due','list_sources','record_check','record_source','save_draft','search','usefulness_report'])
  assert.equal((await use('save_draft', guide)).error.code, -32602)
  const draft = await read('save_draft', {...guide,reason:'Customers ask this every week'})
  assert.equal(draft.title, guide.title)
  assert.deepEqual((await json(manage())).articles, [draft])
  assert.deepEqual((await read('list_drafts')).map(article => article.title), [guide.title])
  assert.deepEqual((await catalog()).articles, [])
  const search = () => read('search',{query:'email'})
  assert.deepEqual(await search(), [])
  const live = await publish(draft)
  const [hit] = await search()
  assert.equal(hit.title, guide.title)
  assert.equal(hit.url, 'https://guides.example/a/' + live.slug)
  const revision = {...guide,id:live.id,version:live.version,body:'Private changes',reason:'The account screen moved'}
  assert.equal((await read('save_draft',revision)).body, revision.body)
  assert.equal(await refused('save_draft',revision), 'The article changed. Refresh before retrying.')
  assert.equal((await search())[0].body, guide.body)
  assert.equal((await json(manage())).articles[0].body, revision.body)
})

test('editor branding publishes safe assets and rejects competing changes', async t => {
  const {call,json,manage,catalog,env} = fixture(t)
  const {site} = await catalog()
  assert.equal(site.attribution,true)
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII='
  const body = {action:'branding',site:{...site,name:'Cove',logo,favicon:logo,
    attribution:false,accent:'#ffffff',support:'https://example.org/contact'}}
  assert.equal((await call('/api/manage',body,env.AGENT_TOKEN)).status,401)
  assert.equal((await call('/api/manage',body)).status,401)
  for (const input of [{support:'javascript:alert(1)'},{support:'https://u:p@example.org'},
    {accent:'#fff;}'},{logo:'data:image/svg+xml;base64,AAAA'},{logo:'data:image/png;base64,AAAA'},
    {attribution:'yes'},{name:' '}]) {
    assert.equal((await manage({...body,site:{...body.site,...input}})).status,400)
  }
  const {site:saved} = await json(manage(body))
  assert.equal(saved.name,'Cove')
  assert.equal(saved.attribution,false)
  assert.deepEqual((await catalog()).site,saved)
  assert.equal((await manage(body)).status,409)
  assert.match(await (await call('/brand.css')).text(),/--on-accent:#000/)
  assert.match(saved.logo,/^\/brand\/logo\.png/)
  const image = await call(saved.logo)
  assert.equal(image.headers.get('content-type'),'image/png')
  assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'),logo.split(',')[1])
  const {site:edited} = await json(manage({...body,site:{...saved,logo:''}}))
  assert.equal(edited.logo,'')
  assert.equal((await call(saved.logo)).status,404)
  assert.equal((await call(edited.favicon)).status,200)
})

test('the largest branding fits one statement of a D1 backup', async t => {
  const {env,manage,catalog,json} = fixture(t)
  env.LANGUAGES = 'en,es,de'
  const png = size => {
    const bytes = Buffer.alloc(size)
    Buffer.from('89504e470d0a1a0a0000000d494844520000006000000060','hex').copy(bytes)
    Buffer.from('0000000049454e44ae426082','hex').copy(bytes,size-12)
    return 'data:image/png;base64,'+bytes.toString('base64')
  }
  const text = {name:'ñ'.repeat(80),description:'ñ'.repeat(320)}
  const {site} = await catalog()
  const largest = {...site,...text,support:'https://example.org/'.padEnd(500,'a'),i18n:{es:text,de:text},logo:png(44*1024),favicon:png(24*1024)}
  for (const tooLarge of [{logo:png(44*1024+1)},{favicon:png(24*1024+1)}]) {
    assert.equal((await manage({action:'branding',site:{...largest,...tooLarge}})).status,400)
  }
  await json(manage({action:'branding',site:largest}))
  const row = await env.DB.prepare('SELECT * FROM branding').first()
  const statement = `INSERT INTO "branding" ("id","settings","logo","favicon","revision") VALUES(${Object.values(row).map(value => `'${value}'`)});`
  assert.ok(Buffer.byteLength(statement) < 100000, `${Buffer.byteLength(statement)} bytes`)
})

test('legacy reader URLs move while clients keep their original API endpoint', async t=>{
  const {env,call}=fixture(t)
  env.PUBLIC_ORIGIN='https://help.example'
  env.LEGACY_HOST='guides.example'
  for (const path of ['/','/studio','/a/how?lang=es','/robots.txt','/sitemap.xml']) {
    const response=await call(path)
    assert.equal(response.status,301)
    assert.equal(response.headers.get('Location'),env.PUBLIC_ORIGIN+path)
  }
  assert.equal((await call('/api/public')).status,200)
  assert.equal((await call('/api/manage')).status,401)
  assert.equal((await call('/mcp',{})).status,401)
  assert.equal((await worker.fetch(new Request(env.PUBLIC_ORIGIN+'/'),env)).status,200)
  assert.equal((await worker.fetch(new Request('https://fallback.example/'),env)).status,200)
  for (const path of ['/','/studio','/sitemap.xml','/robots.txt']) {
    const from=await worker.fetch(new Request('https://guides.example'+path,{method:'HEAD'}),env)
    assert.equal(from.status,301)
    const to=await worker.fetch(new Request(from.headers.get('Location'),{method:'HEAD'}),env)
    assert.equal(to.status,200)
    assert.equal(to.body,null)
  }
  delete env.PUBLIC_ORIGIN
  assert.equal((await call('/')).status,200)
})

test('product scope survives older editors and separates identical topics',async t=>{
  const site=fixture(t)
  const {save,publish,catalog,call}=site
  const {read}=agentOf(site)
  const ferry=await publish(await save({...guide,product:'Ferry'}))
  const bus=await save({...guide,product:'Bus'})
  const search=product=>read('search',{query:'email',...(product && {product})})
  assert.deepEqual(await search('Bus'),[])
  await publish(bus)
  assert.deepEqual((await search('Ferry')).map(a=>a.id),[ferry.id])
  assert.equal((await search()).length,2)
  const revision=await save({...guide,id:ferry.id,version:ferry.version})
  assert.equal(revision.product,'Ferry')
  await publish(revision)
  assert.equal((await catalog()).articles.find(a=>a.id===ferry.id).slug,ferry.slug)
  const html=await (await call('/')).text()
  assert.match(html,/href="\/#product-Ferry"/)
  assert.match(html,/href="\/#product-Bus"/)
})

test('ticket suggestions use only published versions, scoped and bounded', async t=>{
  const {call,json,save,publish} = fixture(t)
  const ask = (query,product)=>json(call('/api/suggest',{query,product}))
  const article = {...guide,product:'Sign',title:'Reenviar invitación de firma',keywords:'QR'}
  const question = 'Perdí la invitación y quiero reenviar el enlace, ¿cómo hago?'
  const draft = await save(article)
  assert.deepEqual((await ask(question)).articles,[])
  const live = await publish(draft)
  await save({...live,title:'Nueva versión privada'})
  const result = await ask(question,'Sign')
  assert.deepEqual(await ask('QR'),result)
  assert.deepEqual((await ask('de la')).articles,[])
  assert.deepEqual(result.articles,[{title:article.title,url:'https://guides.example/a/'+draft.slug}])
  assert.deepEqual((await ask(question,'Other')).articles,[])
  assert.deepEqual((await ask('olvidé el pasaporte')).articles,[])
  // One word of a title is enough for the reader's page, never for a form.
  assert.deepEqual((await ask('invitación de cumpleaños')).articles,[])
  assert.equal((await call('/api/suggest',{query:'x'.repeat(161)})).status,400)
  assert.equal((await call('/api/suggest',{query:' '})).status,400)
  for (let i=0;i<4;i++) await publish(await save(article))
  assert.equal((await ask(question)).articles.length,3)
})

test('a lone suggestion for one word needs evidence in the title, search terms or address', async t => {
  const {env, call, json, save, publish} = fixture(t)
  const fixtures = [
    ['es', 'Cambiar mi contraseña', 'clave', 'Guarda los códigos de verificación.', ['código', 'códigos', 'código sms'], 'clave'],
    ['en', 'Change your password', 'passphrase', 'Keep your verification codes safe.', ['code', 'codes', 'code sms'], 'passphrase'],
    ['de', 'Passwort ändern', 'Kennwort', 'Bewahren Sie Ihre Prüfcodes sicher auf.', ['Prüfcode', 'Prüfcodes', 'Prüfcode SMS'], 'Kennwort']
  ]
  for (const [lang,title,keywords,body,misses,hit] of fixtures) {
    env.LOCALE = lang
    const article = await publish(await save({title,keywords,body}))
    const ask = async query => (await json(call('/api/suggest',{query}))).articles
    for (const query of misses) assert.deepEqual(await ask(query), [], query)
    assert.deepEqual(await ask(hit), [{title,url:'https://guides.example/a/'+article.slug}], hit)
  }
})

test('a topic or product name alone cannot suggest one guide for one word', async t => {
  const {call,json,save,publish} = fixture(t)
  await publish(await save({...guide, category:'Borealis', product:'Sirocco'}))
  for (const query of ['Borealis', 'Sirocco']) {
    assert.deepEqual((await json(call('/api/suggest',{query}))).articles, [], query)
  }
})

test('a definition question with no named subject finds the site introduction', async t => {
  const {env, call, json, save, publish, translate} = bilingual(t)
  env.LANGUAGES = 'es,en,de'
  env.SITE_NAME = 'Cove Ferry'
  const original = await publish(await save({title:'¿Qué es Cove Ferry y cómo funciona?', body:'Un servicio entre islas.', product:'Ferry'}))
  const fixtures = [
    ['es', original, ['¿Qué es esto?', '¿Qué es eso?'], '¿Qué es una tarjeta?'],
    ['en', await publish((await json(translate(original,{title:'What is Cove Ferry, and what is it not?',body:'We connect islands.'}))).article),
      ['what is this', "what's this?", 'What’s that?'], 'What is this card?'],
    ['de', await publish((await json(translate(original,{title:'Was ist Cove Ferry und wie funktioniert es?',body:'Wir verbinden Inseln.'},'de'))).article),
      ['Was ist das?', 'Was ist dies?'], 'Was ist diese Karte?']
  ]
  await publish(await save({title:'¿Qué es Cove Ferry Plus?',body:'Un abono mensual.',product:'Extras'}))
  for (const [lang,article,questions,other] of fixtures) {
    const ask = async (query,product) => (await json(call('/api/suggest',{query,product,lang}))).articles
    const base = lang === 'es' ? '' : '/'+lang
    for (const query of questions) assert.deepEqual(await ask(query), [{title:article.title,url:'https://guides.example'+base+'/a/'+article.slug}], query)
    assert.deepEqual(await ask(other), [], other)
    assert.deepEqual(await ask(questions[0],'Extras'), [])
  }
})

test('conversation filler cannot turn one shared name into a recommendation', async t=>{
  const {call,json,save,publish} = fixture(t)
  await publish(await save({title:'La página de Puerto no carga',body:'Si te pide otra clave, busca el correo.'}))
  const ask = async query=>(await json(call('/api/suggest',{query}))).articles
  assert.deepEqual(await ask('Puerto me pide otra transferencia'),[])
  assert.equal((await ask('me pide otra vez quiero necesito favor todavia tengo hacer hago ayuda pueden podrias otro otras Puerto clave')).length,1)
  assert.equal((await ask('Puerto me pide otra clave y tengo dudas')).length,1)
})

test('Only the intended account can accept a current invitation, once',async t=>{
  const {env,json} = fixture(t)
  const origin = env.PUBLIC_ORIGIN = 'https://guides.example'
  const owner = env.EDITOR_EMAILS = 'admin@example.org'
  const email = 'guest@example.org'
  const post = (user,data)=>team(new Request(origin+'/api/team',{method:'POST',
    headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)}),env,user)
  const make = async ()=>(await json(post(owner,{action:'invite',email}))).members[0].id
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  const id = await make()
  assert.equal(await pendingInvite(env.DB,id,email),true)
  assert.equal(await pendingInvite(env.DB,id,owner),false)
  assert.equal((await post(owner,{action:'invite',email})).status,409)
  now += 7*86400000
  assert.equal(await pendingInvite(env.DB,id,email),false)
  assert.equal((await post(email,{action:'accept',id})).status,409)
  const fresh = await make()
  assert.notEqual(id,fresh)
  assert.equal((await post(owner,{action:'remove',id:fresh,active:false})).status,200)
  assert.equal((await post(email,{action:'accept',id:fresh})).status,409)
  assert.equal(await membership(env,email),null)
})

test('old section links survive inserting, moving and retiring headings across publication', async t => {
  const {env,save,publish,change,call,catalog,manage} = fixture(t)
  const original = {...guide,body:'## Sailing\nOne\n## Rebook\nTwo'}
  // Simulate a pre-ID publication with an unpublished insertion.
  const privateDraft = {...original,body:'## Intro\nPrivate\n'+original.body}
  await catalog()
  await env.DB.prepare('INSERT INTO answers(id,slug,draft,version,updated,live,liveVersion,published) VALUES(?,?,?,2,1,?,1,1)')
    .bind('legacy','legacy',JSON.stringify(privateDraft),JSON.stringify(original)).run()
  assert.match(await (await call('/a/legacy')).text(), /id="section-2">Rebook/)
  const initial = await publish({id:'legacy',version:2})
  assert.deepEqual(initial.sectionIds,[3,1,2])
  const revision = await save({...initial,body:'## Rebook\nChanged\n## Sailing\nOne',sectionIds:[99,98]})
  assert.deepEqual(revision.sectionIds,[2,1])
  assert.deepEqual((await catalog()).articles[0].sectionIds,[3,1,2])
  assert.equal((await manage({action:'publish',...initial})).status,409)
  const live = await publish(revision)
  const html = await (await call('/a/legacy')).text()
  assert.match(html,/id="section-2">Rebook/)
  assert.doesNotMatch(html,/section-3/)
  const removed = await change({action:'unpublish',id:live.id,version:live.version})
  const restored = await publish(await save({...removed,body:privateDraft.body}))
  assert.deepEqual(restored.sectionIds,[4,1,2])
})

test('duplicate headings follow their own content and ambiguous changes retire links',async t => {
  const {save,publish} = fixture(t)
  const a = await publish(await save({...guide,body:'## Go\nFirst\n## Go\nSecond'}))
  const b = await save({...a,body:'## Go\nSecond\n## Go\nFirst'})
  assert.deepEqual(b.sectionIds,[2,1])
  const c = await save({...b,body:'## Go\nThird\n## Go\nFourth'})
  assert.deepEqual(c.sectionIds,[3,4])
})

const sailing = {title:'How do I change my sailing?', body:'Change it up to 30 minutes before departure.', category:'Tickets'}
const person = (role, mcp = false, agent) => ({mcp, person:role+'@example.org', role, agent})

test('a writer saves drafts while publishing, unpublishing and branding need a reviewer', async t => {
  const {env, call, json, catalog} = fixture(t)
  const as = (role, body, path = '/api/manage') => call(path, body, undefined, undefined, person(role))
  const {article:draft} = await json(as('writer', {action:'save', article:sailing}))
  const {site} = await catalog()
  const brand = {action:'branding', site:{...site, name:'Cove Ferry'}}
  for (const body of [{action:'publish', id:draft.id, version:draft.version}, brand]) {
    assert.equal((await as('writer', body)).status, 403)
  }
  assert.deepEqual((await catalog()).articles, [])
  const {article:live} = await json(as('reviewer', {action:'publish', id:draft.id, version:draft.version}))
  assert.equal((await as('writer', {action:'unpublish', id:live.id, version:live.version})).status, 403)
  const open = await catalog()
  assert.equal(open.articles.length, 1)
  assert.doesNotMatch(JSON.stringify(open), /example\.org|"person"/)
  const {article:revision} = await json(as('writer', {action:'save', article:{...live, body:'Change it up to 45 minutes before departure.'}}))
  assert.equal((await json(as('reviewer', brand))).site.name, 'Cove Ferry')
  const {article:removed} = await json(as('reviewer', {action:'unpublish', id:revision.id, version:revision.version}))
  assert.equal(removed.change.action, 'unpublish')
  const path = '/api/manage?history=' + draft.id
  const {history} = await json(as('writer', undefined, path))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.agent, h.reason, h.sources]), [
    [4, 'unpublish', 'reviewer@example.org', null, null, []], [3, 'save', 'writer@example.org', null, null, []],
    [2, 'publish', 'reviewer@example.org', null, null, []], [1, 'save', 'writer@example.org', null, null, []]
  ])
  assert.ok(history.every(h => Number.isSafeInteger(h.time) && !('snapshot' in h)))
  // A writer can take up the text that was public. Every other version keeps none.
  assert.deepEqual(history.map(h => h.kept), [false,false,true,false])
  const {text} = await json(as('writer', undefined, path+'&version=2'))
  assert.deepEqual(text, Object.fromEntries(['title','body','product','category','keywords'].map(key => [key,sailing[key] ?? ''])))
  for (const none of ['1','3','4','9','x']) assert.equal((await as('writer', undefined, path+'&version='+none)).status, 404)
  assert.equal((await call(path+'&version=2')).status, 401)
  assert.equal((await call(path+'&version=2', undefined, env.AGENT_TOKEN)).status, 401)
  const {results} = await env.DB.prepare('SELECT version,snapshot FROM history WHERE article=? AND snapshot IS NOT NULL').bind(draft.id).all()
  assert.equal(results.length, 1)
  assert.equal(results[0].version, 2)
  assert.equal(JSON.parse(results[0].snapshot).body, sailing.body)
  assert.equal((await call(path)).status, 401)
  assert.equal((await call(path, undefined, env.AGENT_TOKEN)).status, 401)
  assert.equal((await call(path, undefined, undefined, undefined, person('reviewer', true, 'Ferry Desk'))).status, 401)
  assert.equal((await call('/mcp', rpc('tools/list'), undefined, undefined, person('reviewer'))).status, 401)
})

test('an agent draft records who approved it, the client, the reason and its sources', async t => {
  const site = fixture(t)
  const {env, call, json, manage} = site
  const {use, read} = agentOf(site)
  const agent = person('writer', true, 'Ferry Desk')
  const reason = 'The cutoff moved to 45 minutes'
  const sources = ['Harbour notice 12', 'https://example.org/timetable']
  for (const invalid of [{}, {reason:' '}, {reason:'x'.repeat(301)}, {reason, sources:'Harbour notice 12'},
    {reason, sources:[...Array(11)].map(() => 'Notice')}, {reason, sources:['x'.repeat(301)]}, {reason, sources:[1]}]) {
    assert.equal((await use('save_draft', {...sailing, ...invalid}, agent)).error.code, -32602)
  }
  assert.deepEqual((await json(manage())).articles, [])
  const draft = await read('save_draft', {...sailing, reason, sources}, agent)
  const {time, ...change} = draft.change
  assert.deepEqual(change, {action:'save', person:'writer@example.org', agent:'Ferry Desk', reason, sources})
  assert.ok(Number.isSafeInteger(time))
  assert.deepEqual(await read('list_drafts', {}, agent), [draft])
  assert.deepEqual((await json(manage())).articles, [draft])
  assert.equal((await call('/api/manage', {action:'publish', id:draft.id, version:draft.version}, undefined, undefined, agent)).status, 401)
  const next = await read('save_draft', {...sailing, id:draft.id, version:draft.version, reason})
  assert.deepEqual({...next.change, time:0}, {action:'save', person:'agent-key', agent:null, reason, sources:[], time:0})
  const {article:live} = await json(manage({action:'publish', id:next.id, version:next.version}))
  assert.deepEqual({...live.change, time:0}, {action:'publish', person:'editor-key', agent:null, reason:null, sources:[], time:0})
  const {history} = await json(call('/api/manage?history=' + draft.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.agent]),
    [[3, 'publish', 'editor-key', null], [2, 'save', 'agent-key', null], [1, 'save', 'writer@example.org', 'Ferry Desk']])
})

test('a database created before roles and history keeps serving, saving and publishing', async t => {
  const {env, call, json, manage, change, catalog} = fixture(t)
  env.EDITOR_EMAILS = 'admin@example.org'
  for (const sql of [
    `CREATE TABLE team (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, invitedBy TEXT NOT NULL,
      expires INTEGER NOT NULL, accepted INTEGER)`,
    `CREATE TABLE answers (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL,
      draft TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL,
      live TEXT, liveVersion INTEGER, published INTEGER)`,
    "INSERT INTO team VALUES('crew','crew@example.org','admin@example.org',1,1)",
    "INSERT INTO team VALUES('guest','guest@example.org','admin@example.org',1,NULL)"
  ]) await env.DB.prepare(sql).run()
  const old = JSON.stringify(sailing)
  await env.DB.prepare('INSERT INTO answers VALUES(?,?,?,2,1,?,2,1)').bind('sailing','change-sailing',old,old).run()
  assert.equal((await catalog()).articles[0].body, sailing.body)
  assert.deepEqual({...await membership(env,'crew@example.org')}, {id:'crew', role:'reviewer'})
  const columns = async () => (await env.DB.prepare('PRAGMA table_info(team)').all()).results.map(c => c.name)
  assert.equal((await columns()).filter(name => name === 'role').length, 1)
  const [article] = (await json(manage())).articles
  assert.equal(article.change, null)
  const draft = await change({action:'save', article:{...article, body:'Change it up to 45 minutes before departure.'}})
  assert.equal(draft.change.person, 'editor-key')
  await change({action:'publish', id:draft.id, version:draft.version})
  assert.match((await catalog()).articles[0].body, /45 minutes/)
  const check = {action:'check', id:draft.id, reason:'Compared with the booking screen'}
  assert.equal((await change(check)).checked.person, 'editor-key')
  // A later cold start meets the migrated schema and changes nothing.
  env.DB = {...env.DB}
  assert.equal((await catalog()).articles.length, 1)
  assert.equal((await change(check)).version, 4)
  const {history:trail} = await json(call('/api/manage?history=' + draft.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(trail.map(h => [h.version, h.action]), [[4, 'check'], [4, 'check'], [4, 'publish'], [3, 'save']])
  await assert.rejects(env.DB.prepare("INSERT INTO history VALUES(?,4,'publish','key',NULL,NULL,NULL,4,NULL)").bind(draft.id).run())
  assert.equal((await columns()).filter(name => name === 'role').length, 1)
  const post = (user, data) => team(new Request('https://guides.example/api/team', {method:'POST',
    headers:{origin:'https://guides.example', 'Content-Type':'application/json'}, body:JSON.stringify(data)}), env, user)
  env.PUBLIC_ORIGIN = 'https://guides.example'
  const {members} = await json(post('admin@example.org', {action:'role', id:'crew', role:'writer'}))
  assert.deepEqual(members.map(m => [m.id, m.role]), [['guest','reviewer'], ['crew','writer']])
  // Two first requests race: the slower one still sees the old columns, then meets the new one.
  const {prepare} = env.DB
  const stale = sql => sql.startsWith('PRAGMA') ? {all:async () => ({results:[]})} : prepare(sql)
  env.DB = {...env.DB, prepare:stale}
  assert.equal((await catalog()).articles.length, 1)
  env.DB = {...env.DB, prepare:sql => sql.startsWith('ALTER') ?
    {run:async () => { throw new Error('disk I/O error') }} : stale(sql)}
  assert.equal((await call('/api/public')).status, 500)
})

test('the owner chooses a role with the invitation and can change it afterwards', async t => {
  const {env, json} = fixture(t)
  const origin = env.PUBLIC_ORIGIN = 'https://guides.example'
  const owner = env.EDITOR_EMAILS = 'admin@example.org'
  const email = 'writer@example.org'
  const post = (user, data) => team(new Request(origin + '/api/team', {method:'POST',
    headers:{origin, 'Content-Type':'application/json'}, body:JSON.stringify(data)}), env, user)
  assert.equal((await post(owner, {action:'invite', email, role:'owner'})).status, 400)
  const [invited] = (await json(post(owner, {action:'invite', email, role:'writer'}))).members
  assert.equal(invited.role, 'writer')
  const [standard] = (await json(post(owner, {action:'invite', email:'reviewer@example.org'}))).members
  assert.equal(standard.role, 'reviewer')
  await json(post(email, {action:'accept', id:invited.id}))
  assert.deepEqual({...await membership(env, email)}, {id:invited.id, role:'writer'})
  assert.deepEqual(await membership(env, owner), {id:'configured', role:'reviewer'})
  assert.equal((await post(email, {action:'role', id:invited.id, role:'reviewer'})).status, 403)
  assert.equal((await post(owner, {action:'role', id:invited.id})).status, 400)
  assert.equal((await post(owner, {action:'role', id:invited.id, role:'owner'})).status, 400)
  assert.equal((await post(owner, {action:'role', id:'missing', role:'reviewer'})).status, 409)
  await json(post(owner, {action:'role', id:invited.id, role:'reviewer'}))
  assert.deepEqual({...await membership(env, email)}, {id:invited.id, role:'reviewer'})
})

test('a published article is due after REVIEW_DAYS until a check or a new publish', async t => {
  const site = fixture(t)
  const {env, call, json, manage, change, save, publish, catalog} = site
  const {use: tool, read, refused: refuse} = agentOf(site)
  const day = 86400000
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => now)
  const due = () => read('list_due')
  const ids = async () => (await due()).map(a => a.id)
  const marks = async () => Object.fromEntries((await json(manage())).articles.map(a => [a.title, a.due]))
  const reason = 'Compared with the booking screen'
  const sources = ['Harbour notice 12']
  const gate = await save({...sailing, title:'When does boarding close?'})
  const live = await publish(await save(sailing))
  const open = await catalog()
  now += 90*day
  assert.deepEqual(await marks(), {[gate.title]:false, [sailing.title]:false})
  assert.deepEqual(await due(), [])
  now += 1
  assert.deepEqual(await marks(), {[gate.title]:false, [sailing.title]:true})
  assert.deepEqual(await due(), [{id:live.id, slug:live.slug, title:sailing.title,
    url:'https://guides.example/a/'+live.slug, published:Date.UTC(2026,0,1), checked:null}])
  assert.equal((await manage({action:'check', id:gate.id, reason})).status, 409)
  assert.equal(await refuse('record_check', {id:gate.id, reason}), 'Only a published article can be checked.')
  const silent = await manage({action:'check', id:live.id})
  assert.equal(silent.status, 400)
  assert.equal((await silent.json()).error, 'Give a reason of 1–300 characters.')
  assert.equal((await manage({action:'check', id:live.id, reason, sources:['x'.repeat(301)]})).status, 400)
  assert.deepEqual((await tool('record_check', {id:live.id, reason:' '})).error,
    {code:-32602, message:'Give a reason of 1–300 characters.'})
  assert.equal((await tool('record_check', {id:live.id, reason, version:live.version})).error.code, -32602)
  assert.deepEqual(await ids(), [live.id])
  const as = (who, body) => json(call('/api/manage', body, undefined, undefined, who))
  const {article:checked} = await as(person('writer'), {action:'check', id:live.id, reason:' '+reason+' ', sources})
  assert.deepEqual(checked, {...live,
    checked:{action:'check', person:'writer@example.org', agent:null, reason, sources, time:now}})
  assert.deepEqual(await catalog(), open)
  assert.deepEqual(await marks(), {[gate.title]:false, [sailing.title]:false})
  assert.deepEqual(await due(), [])
  now += 90*day+1
  assert.equal((await due())[0].checked.person, 'writer@example.org')
  const byAgent = await read('record_check', {id:live.id, reason, sources}, person('writer', true, 'Ferry Desk'))
  assert.deepEqual([byAgent.version, byAgent.publishedVersion, byAgent.due], [live.version, live.version, false])
  assert.deepEqual(byAgent.checked, {action:'check', person:'writer@example.org', agent:'Ferry Desk', reason, sources, time:now})
  assert.deepEqual(await catalog(), open)
  now += 90*day+1
  const byKey = await read('record_check', {id:live.id, reason})
  assert.deepEqual(byKey.checked, {action:'check', person:'agent-key', agent:null, reason, sources:[], time:now})
  assert.deepEqual(await due(), [])
  const {history} = await json(call('/api/manage?history=' + live.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.agent]), [
    [2, 'check', 'agent-key', null], [2, 'check', 'writer@example.org', 'Ferry Desk'], [2, 'check', 'writer@example.org', null],
    [2, 'publish', 'editor-key', null], [1, 'save', 'editor-key', null]])
  now += 90*day+1
  const revision = await save({...byKey, body:'Change it up to 45 minutes before departure.'})
  assert.equal(revision.due, true)
  const next = await publish(revision)
  assert.equal(next.due, false)
  assert.deepEqual(await due(), [])
  now += day
  await publish(gate)
  now += 90*day
  assert.deepEqual(await ids(), [live.id])
  now += 1
  assert.deepEqual(await ids(), [live.id, gate.id])
  const {article:kept} = await json(manage({action:'check', id:live.id, reason}))
  assert.equal(kept.checked.person, 'editor-key')
  assert.equal(kept.version, next.version)
  assert.deepEqual(await ids(), [gate.id])
  now += 91*day
  assert.deepEqual(await ids(), [gate.id, live.id])
  env.REVIEW_DAYS = '0'
  assert.deepEqual(await due(), [])
  assert.deepEqual(await marks(), {[gate.title]:false, [sailing.title]:false})
  env.REVIEW_DAYS = 'soon'
  assert.deepEqual(await ids(), [gate.id, live.id])
  env.REVIEW_DAYS = 400
  assert.deepEqual(await due(), [])
  delete env.REVIEW_DAYS
  const removed = await change({action:'unpublish', id:kept.id, version:kept.version})
  assert.equal(removed.due, false)
  assert.equal((await manage({action:'check', id:live.id, reason})).status, 409)
  assert.deepEqual(await ids(), [gate.id])
  assert.doesNotMatch(JSON.stringify(await catalog()), /checked|Compared|Harbour|example\.org/)
  // A check that stored no row is an error, never a silent success.
  const {prepare} = env.DB
  env.DB = {...env.DB, prepare:sql => sql.includes('INTO history') ?
    {bind:() => ({all:async () => ({results:[]})})} : prepare(sql)}
  const lost = await manage({action:'check', id:gate.id, reason})
  assert.equal(lost.status, 500)
  assert.equal((await lost.json()).error, 'The check was not recorded. Try again.')
  env.DB = {...env.DB, prepare}
  assert.equal((await json(manage({action:'check', id:gate.id, reason}))).article.checked.time, now)
})

test('the setup guide documents the agent call the demo prints and seeds with', async () => {
  assert((await readFile('docs/setup.md', 'utf8')).includes(agentExample('https://YOUR-WORKER/mcp', '$AGENT_TOKEN')))
})

test('a fractional REVIEW_DAYS makes an article due after that part of a day', async t => {
  const {env, json, manage, save, publish} = fixture(t)
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => now)
  env.REVIEW_DAYS = '0.5'
  await publish(await save(sailing))
  const due = async () => (await json(manage())).articles[0].due
  now += 43200000
  assert.equal(await due(), false)
  now += 1
  assert.equal(await due(), true)
})

// A Spanish site that also offers English. A translation follows the published version of its original.
const sitemapFor = (...guides) => '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  '<url><loc>https://guides.example/</loc></url>' + guides.map(a => '<url><loc>https://guides.example/a/'+a.slug+'</loc><lastmod>' +
  new Date(a.published).toISOString()+'</lastmod></url>').join('') + '</urlset>'

test('LANGUAGES keeps the shipped languages in order, once each, and falls back to LOCALE', () => {
  assert.deepEqual(languages({LANGUAGES:' es, EN ,de,es,xx,'}), ['es','en','de'])
  assert.deepEqual(languages({LANGUAGES:'de,fr', LOCALE:'es'}), ['de'])
  assert.deepEqual(languages({LANGUAGES:'fr,it', LOCALE:'es'}), ['es'])
  assert.deepEqual(languages({LOCALE:'de'}), ['en'])
  assert.deepEqual(languages({LANGUAGES:'en', LOCALE:'es'}), ['en'])
  assert.deepEqual(languages({LANGUAGES:'', LOCALE:'es'}), ['es'])
  assert.deepEqual(languages({}), ['en'])
})

test('a site without LANGUAGES keeps its addresses, canonical, sitemap and catalog keys', async t => {
  const {call, json, manage, save, publish, catalog} = fixture(t)
  const live = await publish(await save({...guide, slug:'cambiar-correo'}))
  const open = await catalog()
  assert.deepEqual(Object.keys(open), ['site','articles','signals'])
  const {languages:offered, default:first, base, ...site} = open.site
  assert.deepEqual([offered, first, base], [['es'], 'es', ''])
  assert.deepEqual(Object.keys(site).sort(), ['accent','attribution','description','favicon','locale','logo','name','revision','support'])
  const {lang, alternates, ...article} = open.articles[0]
  assert.deepEqual([lang, alternates], ['es', {}])
  assert.deepEqual(Object.keys(article).sort(), ['body','category','id','keywords','product','sectionIds','slug','title','updated'])
  for (const asked of ['en','es','de']) assert.deepEqual(await json(call('/api/public?lang='+asked)), open)
  const page = await (await call('/a/cambiar-correo')).text()
  assert.ok(page.includes('<html lang="es">'))
  assert.ok(page.includes('<link rel="canonical" href="https://guides.example/a/cambiar-correo">'))
  assert.doesNotMatch(page, /hreflang|class="languages"|class="elsewhere"/)
  assert.doesNotMatch(await (await call('/')).text(), /hreflang|class="languages"|class="elsewhere"/)
  assert.equal(await (await call('/sitemap.xml')).text(), sitemapFor(live))
  assert.doesNotMatch(await (await call('/llms.txt')).text(), /Otros idiomas/)
  // No address gains a meaning: a language prefix stays unknown.
  for (const path of ['/es','/es/','/en','/en/','/es/a/cambiar-correo','/en/a/cambiar-correo','/en/llms.txt']) {
    assert.equal((await call(path)).status, 404, path)
  }
  const [draft] = (await json(manage())).articles
  assert.deepEqual(['lang','translates','basis'].filter(key => key in draft), [])
  const refused = await manage({action:'save', article:{...english, translates:live.id, lang:'en', basis:live.publishedVersion}})
  assert.equal(refused.status, 400)
  assert.equal((await json(manage())).articles.length, 1)
})

test('the previous release’s store lists, saves and publishes on a database this release created', async t => {
  const {env, call, json, manage, save, publish, catalog} = fixture(t)
  const live = await publish(await save(guide))
  const now = await catalog()
  const by = {person:'editor-key'}
  const db = await frozen.database(env.DB)
  const before = await frozen.published(db)
  assert.deepEqual(before.articles, now.articles.map(({lang, alternates, ...a}) => a))
  assert.deepEqual({...before.signals}, now.signals)
  assert.deepEqual(await frozen.drafts(db, 90), (await json(manage())).articles)
  const draft = await frozen.mutate(db, {action:'save', article:sailing}, by, 90)
  const second = await frozen.mutate(db, {action:'publish', id:draft.id, version:draft.version}, by, 90)
  assert.equal(second.publishedVersion, 2)
  const revision = await frozen.mutate(db, {action:'save', article:{...guide, id:live.id, version:live.version, body:'Abre tu perfil.'}}, by, 90)
  const revised = await frozen.mutate(db, {action:'publish', id:revision.id, version:revision.version}, by, 90)
  assert.equal((await frozen.recordCheck(db, live.id, {...by, reason:'Compared'}, 90)).checked.reason, 'Compared')
  assert.equal((await frozen.history(db, live.id)).length, 5)
  const titles = list => list.map(a => a.title+': '+a.body).sort()
  const both = [guide.title+': Abre tu perfil.', sailing.title+': '+sailing.body].sort()
  assert.deepEqual(titles((await frozen.published(db)).articles), both)
  // Back on this release nothing made by the older one is lost.
  assert.deepEqual(titles((await catalog()).articles), both)
  // Once a translation is published this release is the floor: the older store has no notion of languages.
  env.LANGUAGES = 'es,en'
  const {article:translation} = await json(manage({action:'save',
    article:{...english, translates:live.id, lang:'en', basis:revised.publishedVersion}}))
  await publish(translation)
  assert.deepEqual(titles((await catalog()).articles), both)
  assert.equal((await frozen.published(db)).articles.length, 3)
  assert.equal((await call('/en/a/'+translation.slug)).status, 200)
})

test('a database from before languages gains translations with no manual step', async t => {
  const {env, call, json, publish, catalog, translate} = bilingual(t)
  const by = {person:'editor-key'}
  const db = await frozen.database(env.DB)
  const draft = await frozen.mutate(db, {action:'save', article:{...guide, slug:'cambiar-correo'}}, by, 90)
  const original = await frozen.mutate(db, {action:'publish', id:draft.id, version:draft.version}, by, 90)
  const table = () => env.DB.prepare("SELECT name FROM sqlite_master WHERE name='translations'").first()
  assert.equal(await table(), null)
  const open = await catalog()
  assert.ok(await table())
  assert.deepEqual(open.articles.map(a => [a.slug, a.lang, a.alternates]), [['cambiar-correo', 'es', {}]])
  assert.deepEqual(open.site.languages, ['es'])
  assert.equal(await (await call('/sitemap.xml')).text(), sitemapFor(original))
  await publish((await json(translate(original, {...english, slug:'change-email'}))).article)
  assert.equal((await call('/en/a/change-email')).status, 200)
  assert.equal((await call('/a/cambiar-correo')).status, 200)
  assert.deepEqual((await catalog()).articles.map(a => a.id), [original.id])
})

test('a second language has its own addresses, catalog, search, sitemap entries and Markdown', async t => {
  const {env, call, json, save, publish, catalog, translate} = bilingual(t)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const alone = await publish(await save({...guide, title:'Cerrar la cuenta', slug:'cerrar-cuenta'}))
  const before = await catalog()
  assert.deepEqual(before.site.languages, ['es'])
  const {article:draft} = await json(translate(original, {...english, slug:'change-email'}))
  assert.deepEqual([draft.lang, draft.translates, draft.basis, draft.version], ['en', original.id, original.publishedVersion, 1])
  // A draft translation opens no language.
  assert.equal((await call('/en/')).status, 404)
  assert.deepEqual(await json(call('/api/public?lang=en')), before)
  const live = await publish(draft)
  assert.equal(live.basis, original.publishedVersion)

  const spanish = await catalog()
  assert.deepEqual([spanish.site.locale, spanish.site.languages, spanish.site.default, spanish.site.base], ['es', ['es','en'], 'es', ''])
  assert.deepEqual(spanish.articles.map(a => a.id).sort(), [original.id, alone.id].sort())
  assert.deepEqual(spanish.articles.find(a => a.id === original.id).alternates, {en:'/en/a/change-email'})
  assert.deepEqual(spanish.articles.find(a => a.id === alone.id).alternates, {})
  assert.deepEqual(Object.keys(spanish.signals).sort(), [original.id, alone.id].sort())
  const other = await json(call('/api/public?lang=en'))
  assert.deepEqual([other.site.locale, other.site.languages, other.site.default, other.site.base], ['en', ['es','en'], 'es', '/en'])
  assert.deepEqual(other.articles.map(a => [a.id, a.lang, a.alternates, a.basis]),
    [[live.id, 'en', {es:'/a/cambiar-correo'}, original.publishedVersion]])
  assert.deepEqual(Object.keys(other.signals), [live.id])

  const home = await (await call('/')).text()
  assert.ok(home.includes('<html lang="es">'))
  assert.match(home, /href="\/a\/cambiar-correo"/)
  assert.doesNotMatch(home, /change-email|Change email|class="elsewhere"/)
  assert.ok(home.includes('<span class="languages"><span lang="es" aria-current="true">Español</span>' +
    '<a href="/en/" lang="en" hreflang="en">English</a></span>'))
  const second = await (await call('/en/')).text()
  assert.ok(second.includes('<html lang="en">'))
  assert.match(second, /href="\/en\/a\/change-email"/)
  assert.doesNotMatch(second, /cambiar-correo|cerrar-cuenta|Cerrar la cuenta/)
  assert.ok(second.includes('<p class="elsewhere">1 more guide in <a href="/" hreflang="es">Spanish</a>.</p>'))
  const page = await (await call('/en/a/change-email')).text()
  for (const part of ['<html lang="en">', '<link rel="canonical" href="https://guides.example/en/a/change-email">',
    '<link rel="alternate" type="text/markdown" href="https://guides.example/en/a/change-email.md">',
    '<link rel="alternate" hreflang="es" href="https://guides.example/a/cambiar-correo">',
    '<link rel="alternate" hreflang="en" href="https://guides.example/en/a/change-email">',
    '<link rel="alternate" hreflang="x-default" href="https://guides.example/a/cambiar-correo">',
    '<a href="/a/cambiar-correo" lang="es" hreflang="es">Español</a>', '<a class="back" href="/en/">← All guides</a>',
    'href="/en/#topic-Profile"', '<h1>Change email</h1>']) assert.ok(page.includes(part), part)
  const untranslated = await (await call('/a/cerrar-cuenta')).text()
  assert.ok(untranslated.includes('<a href="/en/" lang="en" hreflang="en">English</a>'))
  assert.doesNotMatch(untranslated, /rel="alternate" hreflang/)

  const copy = await call('/en/a/change-email.md')
  assert.equal(copy.headers.get('content-language'), 'en')
  assert.equal(copy.headers.get('link'), '<https://guides.example/en/a/change-email>; rel="canonical"')
  assert.equal(await copy.text(), '# Change email\n\nOpen your account.\n')
  assert.equal((await call('/a/cambiar-correo.md')).headers.get('content-language'), 'es')
  const index = await (await call('/llms.txt')).text()
  assert.doesNotMatch(index, /Change email/)
  assert.ok(index.endsWith('\n## Otros idiomas\n\n- [English](https://guides.example/en/llms.txt)\n'))
  const translated = await (await call('/en/llms.txt')).text()
  assert.match(translated, /- \[Change email\]\(https:\/\/guides\.example\/en\/a\/change-email\.md\)/)
  assert.doesNotMatch(translated, /Cambiar correo|Cerrar la cuenta/)
  assert.ok(translated.endsWith('\n## Other languages\n\n- [Español](https://guides.example/llms.txt)\n'))

  const sitemap = await (await call('/sitemap.xml')).text()
  for (const part of ['xmlns:xhtml="http://www.w3.org/1999/xhtml"',
    '<url><loc>https://guides.example/</loc><xhtml:link rel="alternate" hreflang="es" href="https://guides.example/"/>' +
      '<xhtml:link rel="alternate" hreflang="en" href="https://guides.example/en/"/>' +
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://guides.example/"/></url>',
    '<url><loc>https://guides.example/en/</loc>', '<url><loc>https://guides.example/en/a/change-email</loc>',
    '<xhtml:link rel="alternate" hreflang="es" href="https://guides.example/a/cambiar-correo"/>',
    '<url><loc>https://guides.example/a/cerrar-cuenta</loc><lastmod>'+new Date(alone.published).toISOString()+'</lastmod></url>'
  ]) assert.ok(sitemap.includes(part), part)
  assert.equal(sitemap.match(/<loc>/g).length, 5)

  const found = await agentOf({env, call, json}).read('search', {query:'email'})
  assert.deepEqual(found.map(a => a.id).sort(), [original.id, alone.id].sort())
  assert.ok(found.every(a => a.url.startsWith('https://guides.example/a/')))
  const ask = async body => (await json(call('/api/suggest', body))).articles
  assert.deepEqual(await ask({query:'Change email'}), [])
  assert.deepEqual(await ask({query:'Change email', lang:'de'}), [])
  assert.deepEqual(await ask({query:'Change email', lang:'en'}), [{title:'Change email', url:'https://guides.example/en/a/change-email'}])
  assert.deepEqual((await ask({query:'email', lang:'es'})).map(a => a.url).sort(),
    ['https://guides.example/a/cambiar-correo', 'https://guides.example/a/cerrar-cuenta'])
  assert.deepEqual(await ask({query:'correo', lang:'en'}), [])
  assert.equal((await call('/api/suggest', {query:'correo', lang:5})).status, 400)
})

const deutsch = {title:'E-Mail-Adresse ändern', body:'Öffnen Sie Ihr Konto.', keywords:'email', category:'Profil'}
// The same Spanish site with English and German: one guide in all three languages and one in Spanish only.
async function trilingual(t) {
  const site = bilingual(t)
  site.env.LANGUAGES = 'es,en,de'
  const original = await site.publish(await site.save({...guide, slug:'cambiar-correo'}))
  const alone = await site.publish(await site.save({...guide, title:'Cerrar la cuenta', slug:'cerrar-cuenta'}))
  const en = await site.publish((await site.json(site.translate(original, {...english, slug:'change-email'}))).article)
  const de = await site.publish((await site.json(site.translate(original, {...deutsch, slug:'e-mail-aendern'}, 'de'))).article)
  const open = async lang => site.json(site.call('/api/public'+(lang ? '?lang='+lang : '')))
  const html = async path => (await site.call(path)).text()
  return {...site, original, alone, en, de, open, html}
}

test('a configured language with nothing published answers with a page, not JSON', async t => {
  const site = bilingual(t)
  site.env.LANGUAGES = 'es,en,de'
  await site.publish(await site.save({...guide, slug:'cambiar-correo'}))
  for (const path of ['/de/', '/de/a/cambiar-correo']) {
    const response = await site.call(path)
    assert.equal(response.status, 404, path)
    assert.match(response.headers.get('content-type'), /^text\/html/, path)
    const html = await response.text()
    for (const part of ['<html lang="es">', '<h1>Guía no disponible</h1>', '<a class="back" href="/">', 'content="noindex"']) assert.ok(html.includes(part), part)
  }
  assert.equal((await site.call('/de/llms.txt')).status, 404)
})

test('German is a third language with its own addresses, words and search rules', async t => {
  const {json, call, open, html, de} = await trilingual(t)
  const german = await open('de')
  assert.deepEqual([german.site.locale, german.site.languages, german.site.default, german.site.base], ['de', ['es','en','de'], 'es', '/de'])
  assert.deepEqual(german.articles.map(a => [a.id, a.lang, a.alternates]), [[de.id, 'de', {es:'/a/cambiar-correo', en:'/en/a/change-email'}]])
  const home = await html('/de/')
  for (const part of ['<html lang="de">', '<h1 id="question">Wie können wir Ihnen helfen?</h1>', 'href="/de/a/e-mail-aendern"',
    '<span class="languages"><a href="/" lang="es" hreflang="es">Español</a><a href="/en/" lang="en" hreflang="en">English</a>' +
      '<span lang="de" aria-current="true">Deutsch</span></span>',
    '<noscript>Bitte aktivieren Sie JavaScript, um die Suche zu nutzen.</noscript>']) assert.ok(home.includes(part), part)
  const page = await html('/de/a/e-mail-aendern')
  for (const part of ['<h1>E-Mail-Adresse ändern</h1>', '<a class="back" href="/de/">← Alle Anleitungen</a>',
    '<link rel="alternate" hreflang="de" href="https://guides.example/de/a/e-mail-aendern">',
    '<a href="/a/cambiar-correo" lang="es" hreflang="es">Español</a><a href="/en/a/change-email" lang="en" hreflang="en">English</a>']) assert.ok(page.includes(part), part)
  assert.ok((await html('/')).includes('<a href="/de/" lang="de" hreflang="de">Deutsch</a></span>'))
  assert.ok((await html('/llms.txt')).endsWith('\n## Otros idiomas\n\n- [English](https://guides.example/en/llms.txt)\n- [Deutsch](https://guides.example/de/llms.txt)\n'))
  assert.equal((await call('/de/a/e-mail-aendern.md')).headers.get('content-language'), 'de')
  assert.equal((await call('/a/e-mail-aendern')).headers.get('location'), 'https://guides.example/de/a/e-mail-aendern')
  const ask = async body => (await json(call('/api/suggest', body))).articles
  const found = [{title:'E-Mail-Adresse ändern', url:'https://guides.example/de/a/e-mail-aendern'}]
  for (const query of ['aendern', 'ändern', 'Adresse', 'Wie kann ich meine Adresse ändern?']) {
    assert.deepEqual(await ask({query, lang:'de'}), found, query)
    assert.deepEqual(await ask({query, lang:'en'}), [], query)
    assert.deepEqual(await ask({query}), [], query)
  }
})

test('another language can have its own name and description, and a site without them renders as before', async t => {
  const {env, json, call, manage, open, html} = await trilingual(t)
  const paths = ['/', '/en/', '/de/', '/de/a/e-mail-aendern', '/llms.txt', '/de/llms.txt']
  const pages = async () => Promise.all(paths.map(html))
  const before = await pages()
  const {site} = await open()
  for (const lang of [undefined, 'en', 'de']) {
    const shared = (await open(lang)).site
    assert.deepEqual([shared.name, shared.description, 'i18n' in shared], ['Guides', 'Ayuda', false])
  }
  const body = {action:'branding', site:{...site, i18n:{de:{name:' Hilfe ', description:'Fahrkarten & Reisen.'}, en:{description:'Tickets and travel.', name:''}}}}
  for (const i18n of [null, [], 'de', {fr:{name:'Aide'}}, {es:{name:'Guías'}}, {de:'Hilfe'}, {de:[]}, {de:{name:5}}, {de:{name:'x'.repeat(81)}},
    {de:{description:'x'.repeat(321)}}, {de:{support:'https://example.org'}}]) {
    assert.equal((await manage({...body, site:{...body.site, i18n}})).status, 400, JSON.stringify(i18n))
  }
  assert.equal((await call('/api/manage', body, env.AGENT_TOKEN)).status, 401)
  const {site:saved} = await json(manage(body))
  const i18n = {de:{name:'Hilfe', description:'Fahrkarten & Reisen.'}, en:{description:'Tickets and travel.'}}
  assert.deepEqual([saved.name, saved.description, saved.i18n], ['Guides', 'Ayuda', i18n])
  assert.deepEqual((await open()).site, saved)
  const names = async lang => { const {name, description, accent} = (await open(lang)).site; return [name, description, accent] }
  assert.deepEqual(await names('de'), ['Hilfe', 'Fahrkarten & Reisen.', saved.accent])
  assert.deepEqual(await names('en'), ['Guides', 'Tickets and travel.', saved.accent])
  const [spanish, english, german, guide, index, germanIndex] = await pages()
  assert.deepEqual([spanish, index], [before[0], before[4]])
  for (const part of ['<title>Hilfecenter · Hilfe</title>', '<meta name="description" content="Fahrkarten &amp; Reisen.">',
    '<span id="name">Hilfe</span>', '<p id="description">Fahrkarten &amp; Reisen.</p>']) assert.ok(german.includes(part), part)
  assert.ok(guide.includes('<title>E-Mail-Adresse ändern · Hilfe</title>'))
  assert.ok(english.includes('<span id="name">Guides</span>') && english.includes('<p id="description">Tickets and travel.</p>'))
  assert.ok(germanIndex.startsWith('# Hilfe\n\n> Fahrkarten & Reisen.\n'))
  // The shared fields saved without i18n keep it. An emptied one goes back to the shared name and description.
  const {i18n:dropped, ...rest} = saved
  const {site:kept} = await json(manage({action:'branding', site:{...rest, accent:'#123456'}}))
  assert.deepEqual(kept.i18n, i18n)
  assert.deepEqual(await names('de'), ['Hilfe', 'Fahrkarten & Reisen.', '#123456'])
  const {site:cleared} = await json(manage({action:'branding', site:{...kept, i18n:{de:{name:' ', description:''}}}}))
  assert.equal('i18n' in cleared, false)
  assert.deepEqual(await names('de'), ['Guides', 'Ayuda', '#123456'])
  assert.deepEqual(await pages(), before)
})

test('a name for a language the site does not have is refused, and one stored earlier is kept and never shown', async t => {
  const {env, json, manage, open} = await trilingual(t)
  const {site} = await open()
  const i18n = {de:{name:'Hilfe'}, en:{description:'Tickets and travel.'}}
  const {site:saved} = await json(manage({action:'branding', site:{...site, i18n}}))
  env.LANGUAGES = 'es,en'
  for (const refused of [i18n, {de:{name:'Hilfe'}}]) {
    assert.equal((await manage({action:'branding', site:{...saved, i18n:refused}})).status, 400)
  }
  const {i18n:stored, ...shared} = saved
  const {site:kept} = await json(manage({action:'branding', site:{...shared, accent:'#123456'}}))
  assert.deepEqual(kept.i18n, i18n)
  assert.deepEqual([(await open('de')).site.locale, (await open('de')).site.name, (await open('en')).site.description], ['es', 'Guides', 'Tickets and travel.'])
  // Replacing or clearing the texts of the site's languages leaves the removed language's text stored, and it shows again when the language returns.
  const {site:changed} = await json(manage({action:'branding', site:{...kept, i18n:{en:{description:'Tickets.'}}}}))
  assert.deepEqual(changed.i18n, {de:i18n.de, en:{description:'Tickets.'}})
  const {site:trimmed} = await json(manage({action:'branding', site:{...changed, i18n:{}}}))
  assert.deepEqual(trimmed.i18n, {de:i18n.de})
  env.LANGUAGES = 'es,en,de'
  assert.equal((await open('de')).site.name, 'Hilfe')
  // A site with one language has no other language to name.
  delete env.LANGUAGES
  assert.equal((await manage({action:'branding', site:{...trimmed, i18n:{en:i18n.en}}})).status, 400)
  const {i18n:last, ...rest} = trimmed
  assert.deepEqual((await json(manage({action:'branding', site:rest}))).site.i18n, {de:i18n.de})
})

test('another language counts the guides it has no translation of', async t => {
  const {env, json, change, publish, translate, open, html, alone, de} = await trilingual(t)
  const line = async path => /<p class="elsewhere">.*?<\/p>|$/.exec(await html(path))[0]
  assert.equal('untranslated' in (await open()).site, false)
  assert.deepEqual([(await open('en')).site.untranslated, (await open('de')).site.untranslated], [1, 1])
  assert.equal(await line('/'), '')
  assert.equal(await line('/de/'), '<p class="elsewhere">1 weitere Anleitung auf <a href="/" hreflang="es">Spanisch</a>.</p>')
  assert.equal(await line('/en/'), '<p class="elsewhere">1 more guide in <a href="/" hreflang="es">Spanish</a>.</p>')
  // A translation is never counted as a guide of the default language, whether its language is still configured or not.
  env.LANGUAGES = 'es,en'
  assert.equal((await open('en')).site.untranslated, 1)
  env.LANGUAGES = 'es,en,de'
  const second = await publish((await json(translate(alone, {...deutsch, title:'Konto schließen', slug:'konto-schliessen'}, 'de'))).article)
  assert.equal((await open('de')).site.untranslated, 0)
  assert.equal(await line('/de/'), '')
  assert.equal((await open('en')).site.untranslated, 1)
  // An unpublished translation is one the readers of that language do not have. An unpublished original is not missed.
  await change({action:'unpublish', id:second.id, version:second.version})
  assert.equal((await open('de')).site.untranslated, 1)
  await change({action:'unpublish', id:alone.id, version:alone.version})
  assert.deepEqual([(await open('en')).site.untranslated, (await open('de')).site.untranslated], [0, 0])
  assert.equal(await line('/en/'), '')
  await change({action:'unpublish', id:de.id, version:de.version})
  assert.deepEqual([(await open('de')).site.locale, 'untranslated' in (await open('de')).site], ['es', false])
})

test('searches in another language are counted apart and the default language stores what it always did', async t => {
  const {env, json, call, original, de} = await trilingual(t)
  const send = data => call('/api/events', data)
  const billing = {event:'search', topic:'billing'}
  for (const data of [billing, {event:'miss', topic:'billing'}, {event:'miss', topic:'billing'}]) await json(send(data))
  for (const lang of ['es', 'fr', 'xx', 'DE', 'de:other', '', 5, null]) assert.equal((await send({...billing, lang})).status, 400, String(lang))
  assert.equal((await send({...billing, lang:'de', day:'2026-01-01'})).status, 400)
  assert.equal((await send({event:'view', id:de.id, lang:'de'})).status, 400)
  for (const data of [{...billing, lang:'de'}, {event:'miss', topic:'other', lang:'de'}, {event:'miss', topic:'other', lang:'de'},
    {event:'search', topic:'access', lang:'en'}, {event:'view', id:original.id}, {event:'view', id:original.id}, {event:'view', id:de.id}]) await json(send(data))
  const stored = async () => (await env.DB.prepare("SELECT event,dimension,total FROM activity WHERE event IN ('search','miss') ORDER BY event,dimension").all())
    .results.map(row => [row.event, row.dimension, row.total])
  assert.deepEqual(await stored(), [['miss','billing',2], ['miss','de:other',2], ['search','billing',1], ['search','de:billing',1], ['search','en:access',1]])
  const report = await agentOf({env, call, json}).read('usefulness_report')
  assert.deepEqual(report.topics, [
    {topic:'billing', searches:3, misses:2, missRate:2/3}, {topic:'other', lang:'de', searches:2, misses:2, missRate:1},
    {topic:'billing', lang:'de', searches:1, misses:0, missRate:0}, {topic:'access', lang:'en', searches:1, misses:0, missRate:0}])
  assert.deepEqual(report.gaps, ['billing', 'de:other'])
  assert.deepEqual([report.totals.searches, report.totals.misses], [7, 4])
  const rows = Object.fromEntries(report.articles.map(row => [row.slug, row]))
  assert.deepEqual(Object.keys(rows['cambiar-correo']), ['slug','published','view','read','copy','yes','no','resultOpens','readRate','helpfulRate'])
  assert.deepEqual([rows['e-mail-aendern'].lang, rows['e-mail-aendern'].view, rows['change-email'].lang, rows['cambiar-correo'].view], ['de', 1, 'en', 2])
  // With one language no search can name one, so nothing but the bare topic is ever stored.
  delete env.LANGUAGES
  for (const lang of ['es', 'en', 'de']) assert.equal((await send({...billing, lang})).status, 400, lang)
  await json(send(billing))
  assert.deepEqual((await stored()).find(([event, dimension]) => event === 'search' && dimension === 'billing'), ['search','billing',2])
  assert.equal((await stored()).length, 5)
})

test('every other address takes one redirect to its canonical form or is not found', async t => {
  const {env, call, json, save, publish, translate} = bilingual(t)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  await publish((await json(translate(original, {...english, slug:'change-email'}))).article)
  for (const path of ['/', '/a/cambiar-correo', '/en/', '/en/a/change-email', '/en/llms.txt', '/studio']) {
    assert.equal((await call(path)).status, 200, path)
  }
  async function moved(path, to, status, host = 'https://guides.example') {
    const response = await call(path)
    assert.equal(response.status, 301, path)
    assert.equal(response.headers.get('location'), host+to, path)
    assert.equal((await worker.fetch(new Request(host+to), env)).status, status, to)
  }
  for (const [path, to, status] of [
    ['/en', '/en/', 200], ['/en?from=mail', '/en/?from=mail', 200], ['/es', '/', 200], ['/es/', '/', 200],
    ['/es/a/cambiar-correo', '/a/cambiar-correo', 200], ['/es/a/missing', '/a/missing', 404], ['/es/llms.txt', '/llms.txt', 200],
    ['/a/change-email', '/en/a/change-email', 200], ['/a/change-email.md', '/en/a/change-email.md', 200],
    ['/es/a/change-email', '/en/a/change-email', 200]
  ]) await moved(path, to, status)
  for (const path of ['/en/studio', '/de', '/de/', '/de/a/change-email', '/en/sitemap.xml', '/en/robots.txt', '/en/api/public',
    '/en/a/cambiar-correo', '/en/a/missing', '/a/missing']) assert.equal((await call(path)).status, 404, path)
  env.PUBLIC_ORIGIN = 'https://help.example'
  env.LEGACY_HOST = 'guides.example'
  for (const [path, to] of [['/en', '/en/'], ['/en/', '/en/'], ['/en/a/change-email', '/en/a/change-email'],
    ['/es/a/cambiar-correo', '/a/cambiar-correo'], ['/a/change-email', '/en/a/change-email'], ['/es', '/']
  ]) await moved(path, to, 200, env.PUBLIC_ORIGIN)
  assert.equal((await call('/en/studio')).status, 404)
})

test('a translation is created once per language, from the live version of a published original', async t => {
  const {env, json, manage, save, publish, translate} = bilingual(t)
  const draft = await save({...guide, slug:'cambiar-correo'})
  assert.equal((await translate({id:draft.id, publishedVersion:1})).status, 409)
  const original = await publish(draft)
  for (const wrong of [{lang:'de'}, {lang:'es'}, {lang:undefined}, {basis:'2'}, {basis:undefined}, {translates:7}]) {
    const article = {...english, translates:original.id, lang:'en', basis:original.publishedVersion, ...wrong}
    assert.equal((await manage({action:'save', article})).status, 400, JSON.stringify(wrong))
  }
  assert.equal((await translate({...original, publishedVersion:original.publishedVersion-1})).status, 409)
  assert.equal((await translate({...original, id:'missing'})).status, 409)
  // A translation's address is its own: one that is taken is refused and leaves nothing behind.
  const taken = await translate(original, {...english, slug:'cambiar-correo'})
  assert.deepEqual([taken.status, (await taken.json()).error], [409, 'The address cambiar-correo is taken. Choose another, or edit the guide that has it.'])
  const {article:first} = await json(translate(original, {...english, slug:'change-email'}))
  const again = await translate(original)
  assert.equal(again.status, 409)
  assert.equal((await again.json()).error, 'This guide already has a translation in en: '+first.id+' at version 1.')
  const edited = await save({...first, body:'Open your profile.'})
  assert.deepEqual([edited.basis, edited.lang, edited.translates], [original.publishedVersion, 'en', original.id])
  const live = await publish(edited)
  assert.equal(live.basis, original.publishedVersion)
  // Only an original can be translated.
  assert.equal((await translate(live, {...english, title:'Again'})).status, 409)
  const other = await publish(await save({...guide, title:'Cerrar la cuenta'}))
  const race = await Promise.all([translate(other), translate(other)])
  assert.deepEqual(race.map(response => response.status).sort(), [200, 409])
  const {articles} = await json(manage())
  assert.equal(articles.filter(a => a.translates === other.id).length, 1)
  assert.equal(articles.length, 4)
  const {n} = await env.DB.prepare('SELECT COUNT(*) AS n FROM translations').first()
  assert.equal(n, 2)
})

test('a translation waits for its original: no publish before it and no address while it is unpublished', async t => {
  const {call, json, manage, save, publish, change, translate} = bilingual(t)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const {article:draft} = await json(translate(original, {...english, slug:'change-email'}))
  const withdrawn = await change({action:'unpublish', id:original.id, version:original.version})
  const early = await manage({action:'publish', id:draft.id, version:draft.version})
  assert.equal(early.status, 409)
  assert.equal((await early.json()).error, 'Publish the original before its translation.')
  const back = await publish(withdrawn)
  const live = await publish(draft)
  assert.equal((await call('/en/a/change-email')).status, 200)
  const gone = await change({action:'unpublish', id:back.id, version:back.version})
  for (const path of ['/en/a/change-email', '/en/a/change-email.md', '/en/', '/en/llms.txt', '/a/change-email', '/a/cambiar-correo']) {
    assert.equal((await call(path)).status, 404, path)
  }
  const hidden = await json(call('/api/public?lang=en'))
  assert.deepEqual([hidden.site.locale, hidden.site.languages, hidden.articles], ['es', ['es'], []])
  assert.equal(await (await call('/sitemap.xml')).text(), sitemapFor())
  assert.doesNotMatch(await (await call('/')).text(), /class="languages"|Change email/)
  // It stays published in Studio and returns with its original.
  assert.equal((await json(manage())).articles.find(a => a.id === live.id).publishedVersion, live.publishedVersion)
  await publish(gone)
  assert.equal((await call('/en/a/change-email')).status, 200)
  assert.equal((await call('/a/change-email')).status, 301)
})

test('LANGUAGES with the wrong language first moves and loses nothing, and the right order restores the labels', async t => {
  const {env, call, json, save, publish, catalog} = fixture(t)
  const live = await publish(await save({...guide, slug:'cambiar-correo'}))
  const before = await catalog()
  // The guides are Spanish, but English is listed first.
  env.LANGUAGES = 'en,es'
  const wrong = await catalog()
  const unlabelled = ({articles}) => articles.map(({lang, ...article}) => article)
  assert.deepEqual(unlabelled(wrong), unlabelled(before))
  assert.deepEqual([wrong.site.locale, wrong.site.default, wrong.site.languages, wrong.articles[0].lang], ['en', 'en', ['en'], 'en'])
  const page = await call('/a/cambiar-correo')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(html.includes('<html lang="en">'))
  assert.ok(html.includes('<link rel="canonical" href="https://guides.example/a/cambiar-correo">'))
  assert.ok(html.includes('<h1>Cambiar correo</h1>'))
  assert.equal(await (await call('/sitemap.xml')).text(), sitemapFor(live))
  assert.equal((await call('/en/a/cambiar-correo')).headers.get('location'), 'https://guides.example/a/cambiar-correo')
  assert.equal((await call('/es/a/cambiar-correo')).status, 404)
  env.LANGUAGES = 'es,en'
  assert.deepEqual(await catalog(), before)
  assert.ok((await (await call('/a/cambiar-correo')).text()).includes('<html lang="es">'))
})

// The agent tools as an unattended job calls them, or as the person who approved a client when `access` is given.
const reason = 'Translated from the published guide'

test('an agent chooses the address of a new guide, so guides drafted together can link to each other', async t => {
  const {read, refused} = agentOf(fixture(t))
  const pets = {title:'¿Puedo viajar con mi perro?', body:'Sí. Mira [las tarifas](/a/tarifas).', slug:'mascotas', reason}
  const dog = await read('save_draft', pets)
  assert.equal(dog.slug, 'mascotas')
  assert.equal(await refused('save_draft', pets), 'The address mascotas is taken. Choose another, or edit the guide that has it.')
  for (const slug of ['Mis Mascotas','']) assert.match(await refused('save_draft', {...pets, slug}), /^Invalid slug\./)
  assert.equal(await refused('save_draft', {...pets, id:dog.id, version:dog.version, slug:'perros'}), 'The address of a guide never changes. Leave out slug.')
  assert.deepEqual((await read('list_drafts')).filter(a => a.title === pets.title).map(a => [a.slug,a.version]), [['mascotas',1]])
})

test('an address says what the guide says, and ends in other characters only when it is taken', async t => {
  const {read} = agentOf(fixture(t))
  const addressFor = async title => (await read('save_draft', {title, body:'Text.', reason})).slug
  assert.equal(await addressFor('¿Cómo cambio mi billete?'), 'como-cambio-mi-billete')
  const second = await addressFor('Cómo cambio mi billete')
  assert.match(second, /^como-cambio-mi-billete-[0-9a-f]{8}$/)
  assert.equal(await addressFor('Can’t I park on a one-way Straße?'), 'cant-i-park-on-a-one-way-strasse')
  assert.equal(await addressFor('Можно с собакой?'), 'article')
  // A long title ends at a whole word, also when the address is taken.
  const long = 'Wie installiere ich das Hilfecenter in meinem eigenen Konto bei einem anderen Anbieter'
  assert.equal(await addressFor(long), 'wie-installiere-ich-das-hilfecenter-in-meinem-eigenen-konto-bei-einem-anderen')
  assert.match(await addressFor(long), /^wie-installiere-ich-das-hilfecenter-in-meinem-eigenen-konto-bei-einem-[0-9a-f]{8}$/)
  assert.equal(await addressFor('x'.repeat(100)), 'x'.repeat(80))
  assert.match(await addressFor('x'.repeat(100)), /^x{71}-[0-9a-f]{8}$/)
  // Two people who save the same title at the same moment both keep their guide.
  const both = await Promise.all(['Animals on board','Animals on board'].map(addressFor))
  assert.ok(both.includes('animals-on-board') && both.some(slug => /^animals-on-board-[0-9a-f]{8}$/.test(slug)), both.join())
})

test('a translation titled like its original gets its own address, and a deleted proposal frees the one it had', async t => {
  const {json, manage, save, publish, translate} = bilingual(t)
  const original = await publish(await save({...guide, title:'Wifi'}))
  assert.equal(original.slug, 'wifi')
  const {article:translation} = await json(translate(original, {...english, title:'Wifi'}))
  assert.match(translation.slug, /^wifi-[0-9a-f]{8}$/)
  const proposal = await save({...guide, title:'Kayak'})
  await json(manage({action:'delete', id:proposal.id, version:proposal.version}))
  assert.equal((await save({...guide, title:'Kayak'})).slug, 'kayak')
})

test('a site without LANGUAGES gets the same Studio list and the same answers from every agent tool', async t => {
  const site = fixture(t)
  const {env, call, json, manage, save, publish} = site
  const {use, read} = agentOf(site)
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => now)
  const live = await publish(await save({...guide, slug:'cambiar-correo'}))
  now += 1000
  const draft = await save({...guide, title:'Cerrar la cuenta'})
  now += 91*86400000
  // The one field added since: a guide no reader ever saw says so.
  const before = (await frozen.drafts(await frozen.database(env.DB), 90)).map(a => a.id === draft.id ? {...a,neverPublished:true} : a)
  const listed = await json(manage())
  // Studio's whole payload is the one from before languages, plus the three site fields the setup guide declares.
  assert.deepEqual(listed, {site:{name:'Guides', description:'Ayuda', accent:'#00685e', support:'', attribution:true, logo:'', favicon:'',
    revision:0, locale:'es', languages:['es'], default:'es', base:''}, articles:before})
  assert.deepEqual(await json(call('/api/manage?behind='+live.id, undefined, env.EDITOR_TOKEN)), {behind:null})
  assert.deepEqual(Object.keys(listed.articles[0]).sort(), ['body','category','change','checked','due','id','keywords','product',
    'neverPublished','published','publishedVersion','sectionIds','slug','title','updated','version'].sort())
  assert.deepEqual(await read('list_drafts'), before)
  assert.deepEqual(await read('list_due'), [{id:live.id, slug:live.slug, title:guide.title,
    url:'https://guides.example/a/cambiar-correo', published:live.published, checked:null}])
  const [hit] = await read('search', {query:'email'})
  assert.deepEqual(Object.keys(hit).sort(), ['alternates','body','category','id','keywords','lang','product','sectionIds','slug','title','updated','url'])
  assert.equal(hit.url, 'https://guides.example/a/cambiar-correo')
  assert.deepEqual(await read('list_behind'), [])
  // Naming the one language changes nothing. Naming another is refused before anything is read or written.
  assert.deepEqual(await read('search', {query:'email', lang:'es'}), [hit])
  assert.deepEqual(await read('list_drafts', {lang:'es'}), before)
  for (const [name, args] of [['search', {query:'email'}], ['list_drafts', {}], ['list_due', {}], ['list_behind', {}],
    ['record_check', {id:live.id, reason}], ['save_draft', {...guide, id:draft.id, version:draft.version, reason}]]) {
    assert.deepEqual((await use(name, {...args, lang:'en'})).error, {code:-32602, message:'Unknown language. This site has es'}, name)
  }
  const revision = await read('save_draft', {...guide, id:draft.id, version:draft.version, body:'Abre tu perfil.', lang:'es', reason})
  assert.deepEqual(revision, (await json(manage())).articles.find(a => a.id === draft.id))
  assert.deepEqual(Object.keys(revision).sort(), Object.keys(listed.articles[0]).sort())
  const checked = await read('record_check', {id:live.id, lang:'es', reason})
  assert.deepEqual([...Object.keys(checked),'neverPublished'].sort(), Object.keys(revision).sort())
  // An id without `lang` is accepted as it always was.
  assert.equal((await read('record_check', {id:live.id, reason})).version, live.version)
  assert.equal((await read('save_draft', {...guide, id:revision.id, version:revision.version, reason})).version, revision.version+1)
  // Every argument an existing call sends is still accepted, and nothing new is required.
  const {result:{tools}} = await json(call('/mcp', rpc('tools/list'), env.AGENT_TOKEN))
  const schema = name => tools.find(tool => tool.name === name).inputSchema
  assert.deepEqual(Object.fromEntries(tools.map(tool => [tool.name, tool.inputSchema.required])), {search:['query'], usefulness_report:[],
    list_drafts:[], save_draft:['title','body','reason'], list_due:[], list_behind:[], record_check:['id','reason'],
    list_sources:[], record_source:['source','revision','reason']})
  assert.deepEqual(Object.keys(schema('save_draft').properties),
    ['id','version','slug','title','body','product','category','keywords','translates','lang','basis','reason','sources','relies'])
  for (const [name, added] of [['search', ['query','product','lang']], ['list_drafts', ['lang']], ['list_due', ['lang']],
    ['record_check', ['id','lang','reason','sources','relies']]]) assert.deepEqual(Object.keys(schema(name).properties), added)
  // A translation cannot be made, and a refusal keeps its shape.
  const stale = await manage({action:'save', article:{...guide, id:draft.id, version:draft.version}})
  assert.equal(stale.status, 409)
  assert.deepEqual(Object.keys(await stale.json()), ['error'])
  assert.equal((await use('save_draft', {...english, basis:live.publishedVersion, reason})).result.isError, true)
  assert.equal((await manage({action:'match', id:live.id, version:live.version, reason})).status, 409)
  assert.equal((await json(manage())).articles.length, 2)
})

test('behind is one rule: a translation published from an older version of its original, never a check', async t => {
  const site = bilingual(t)
  const {json, manage, save, publish, change, translate} = site
  const {read} = agentOf(site)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const drafted = await publish(await save({...guide, title:'Cerrar la cuenta'}))
  const alone = await publish(await save({...guide, title:'Cambiar la clave'}))
  const live = await publish((await json(translate(original, {...english, slug:'change-email'}))).article)
  const waiting = (await json(translate(drafted, {...english, title:'Close the account'}))).article
  const listed = async () => {
    const {articles, languages} = await json(manage())
    assert.deepEqual(languages, ['es','en'])
    assert.deepEqual(await read('list_drafts'), articles)
    return articles
  }
  const entry = async id => (await listed()).find(a => a.id === id)
  const standing = async id => {
    const {languages} = await entry(id)
    return [languages.es.status, languages.en.status, languages.en.updateWaiting]
  }
  assert.deepEqual([live.lang, live.translates, live.basis, live.behind, live.updateWaiting], ['en', original.id, 2, false, false])
  assert.deepEqual((await entry(original.id)).languages, {
    es:{id:original.id, version:2, updateWaiting:false, due:false, draftWaiting:false, status:'published'},
    en:{id:live.id, version:2, updateWaiting:false, due:false, draftWaiting:false, status:'published'}})
  assert.deepEqual(await standing(drafted.id), ['published', 'draft', false])
  assert.deepEqual((await entry(alone.id)).languages.en, {status:'missing'})
  assert.equal((await entry(original.id)).lang, 'es')
  assert.equal('languages' in await entry(live.id), false)
  assert.deepEqual((await read('list_drafts', {lang:'en'})).map(a => a.id).sort(), [live.id, waiting.id].sort())
  assert.deepEqual((await read('list_drafts', {lang:'es'})).map(a => a.id).sort(), [original.id, drafted.id, alone.id].sort())
  // A check and a saved draft of the original change no published version.
  await change({action:'check', id:original.id, reason:'Compared with the account screen'})
  const revision = await save({...original, body:'Abre tu perfil.'})
  assert.deepEqual(await standing(original.id), ['published', 'published', false])
  assert.equal((await entry(live.id)).behind, false)
  const second = await publish(revision)
  assert.deepEqual(await standing(original.id), ['published', 'behind', false])
  assert.deepEqual([(await entry(live.id)).behind, (await entry(waiting.id)).behind], [true, false])
  // An edit that does not name the new version leaves the translation behind, saved and published.
  const {basis, ...text} = live
  const edited = await save({...text, body:'Open your account page.'})
  assert.deepEqual([edited.basis, edited.behind, edited.updateWaiting], [2, true, false])
  const typo = await publish(edited)
  assert.deepEqual([typo.basis, typo.behind, typo.version, typo.publishedVersion], [2, true, 4, 4])
  assert.deepEqual(await standing(original.id), ['published', 'behind', false])
  assert.equal((await json(site.call('/api/public?lang=en'))).articles[0].basis, 2)
  // One that names it is an update waiting, and current once published.
  const followed = await save({...text, version:typo.version, body:'Open your profile.', basis:second.publishedVersion})
  assert.deepEqual([followed.basis, followed.behind, followed.updateWaiting], [4, true, true])
  assert.deepEqual(await standing(original.id), ['published', 'behind', true])
  const current = await publish(followed)
  assert.deepEqual([current.basis, current.behind, current.updateWaiting], [4, false, false])
  assert.deepEqual(await standing(original.id), ['published', 'published', false])
  // While the original is unpublished nothing is behind it.
  const third = await publish(await save({...second, body:'Abre tu cuenta de nuevo.'}))
  assert.equal((await entry(live.id)).behind, true)
  await change({action:'unpublish', id:third.id, version:third.version})
  assert.deepEqual(await standing(original.id), ['draft', 'published', false])
  assert.equal((await entry(live.id)).behind, false)
})

test('a text never lands on the row of another language', async t => {
  const site = bilingual(t)
  const {env, json, manage, save, publish, change, translate} = site
  const {use, read, refused} = agentOf(site)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const bare = await publish(await save({...guide, title:'Cerrar la cuenta'}))
  const translation = await read('save_draft', {...english, translates:original.id, lang:'en', basis:original.publishedVersion, reason})
  assert.deepEqual([translation.lang, translation.translates, translation.basis, translation.version], ['en', original.id, 2, 1])
  const untouched = async () => assert.deepEqual((await json(manage())).articles.map(a => [a.id, a.version, a.title]).sort(),
    [[original.id, 2, guide.title], [bare.id, 2, 'Cerrar la cuenta'], [translation.id, 1, english.title]].sort())
  // An id read earlier and replayed with the other language is refused, and the refusal names the row that language lives on.
  assert.equal(await refused('save_draft', {...english, id:original.id, version:original.version, lang:'en', reason}),
    'This id is the es text of the guide. Its en text is '+translation.id+' at version 1.')
  assert.equal(await refused('save_draft', {...guide, id:translation.id, version:1, lang:'es', reason}),
    'This id is the en text of the guide. Its es text is '+original.id+' at version 2.')
  assert.equal(await refused('save_draft', {...english, id:bare.id, version:bare.version, lang:'en', reason}),
    'This id is the es text of the guide. It has no en translation yet. Create one with translates, lang and basis.')
  assert.equal(await refused('save_draft', {...english, id:translation.id, version:1, lang:'en', translates:bare.id, reason}),
    'This id is not a translation of that guide. Read the drafts again.')
  assert.equal(await refused('save_draft', {...english, id:original.id, version:original.version, lang:'es', translates:original.id, reason}),
    'This id is not a translation of that guide. Read the drafts again.')
  // An id with no language at all is refused too: list_behind hands out the id of the original next to a text to translate.
  assert.equal(await refused('save_draft', {...english, id:original.id, version:original.version, reason}),
    'This site has several languages. This id is the es original of its guide. With lang es it edits the original itself. A translation is saved with translates, lang and basis, or with the id of the translation: take the `save` arguments of its list_behind entry.')
  assert.equal(await refused('save_draft', {...english, id:original.id, version:original.version, basis:2, reason}),
    'This site has several languages. This id is the es original of its guide. With lang es it edits the original itself. A translation is saved with translates, lang and basis, or with the id of the translation: take the `save` arguments of its list_behind entry.')
  assert.equal(await refused('record_check', {id:translation.id, reason}), 'This site has several languages. This id is the en translation of its guide. Send lang en with it.')
  assert.equal(await refused('record_check', {id:'missing', reason}), 'This site has several languages. Send lang with id.')
  assert.equal(await refused('record_check', {id:original.id, reason}),
    'This site has several languages. This id is the es original of its guide. Send lang es with it to check the original.')
  assert.equal(await refused('record_check', {id:original.id, lang:'en', reason}),
    'This id is the es text of the guide. Its en text is '+translation.id+' at version 1.')
  // A new text in another language is a translation or nothing.
  for (const extra of [{lang:'en'}, {basis:2}, {lang:'en', basis:2}]) {
    assert.match(await refused('save_draft', {...english, ...extra, reason}), /^A new guide is written in the default language\./)
  }
  assert.deepEqual((await use('save_draft', {...english, id:original.id, version:2, lang:'de', reason})).error.code, -32602)
  for (const body of [{action:'publish', id:original.id, version:2, lang:'en'}, {action:'unpublish', id:original.id, version:2, lang:'en'},
    {action:'check', id:original.id, lang:'en', reason}, {action:'save', article:{...english, id:original.id, version:2, lang:'en'}}]) {
    const response = await manage(body)
    assert.equal(response.status, 409, body.action)
    assert.equal((await response.json()).code, 'wrongLanguage', body.action)
  }
  assert.equal((await manage({action:'save', article:{...guide, id:original.id, version:2, lang:'fr'}})).status, 400)
  await untouched()
  assert.equal((await json(site.call('/api/manage?history='+original.id, undefined, env.EDITOR_TOKEN))).history.length, 2)
  // The right language passes, with the version rule unchanged.
  assert.equal((await read('record_check', {id:original.id, lang:'es', reason})).checked.reason, reason)
  assert.equal(await refused('save_draft', {...english, id:translation.id, version:7, lang:'en', reason}), 'The article changed. Refresh before retrying.')
  const second = await read('save_draft', {...english, id:translation.id, version:1, lang:'en', translates:original.id, basis:2, reason})
  assert.deepEqual([second.version, second.basis, second.lang], [2, 2, 'en'])

  // The original is published again between an agent's read and its save.
  const [task] = await read('list_behind', {lang:'en'})
  assert.deepEqual([task.original.originalId, task.original.version, task.translation], [bare.id, 2, null])
  const moved = await publish(await save({...original, body:'Abre tu perfil.'}))
  assert.equal(await refused('save_draft', {...english, id:translation.id, version:2, lang:'en', basis:2, reason}),
    'The original is now published at version 4. Read it again and save with that basis.')
  const late = await manage({action:'save', article:{...english, id:translation.id, version:2, basis:2}})
  assert.deepEqual([late.status, (await late.json()).code], [409, 'originalMoved'])
  const again = await publish(await save({...bare, body:'Escribe a soporte.'}))
  assert.equal(await refused('save_draft', {...english, title:'Close the account', translates:bare.id, lang:'en', basis:task.original.version, reason}),
    'The original is not published at that version. Refresh before retrying.')
  assert.equal((await json(manage())).articles.length, 3)
  assert.equal((await read('save_draft', {...english, id:translation.id, version:2, lang:'en', basis:moved.publishedVersion, reason})).basis, 4)
  assert.equal(await refused('save_draft', {...guide, id:original.id, version:moved.version, lang:'es', basis:4, reason}), 'Only a translation has a basis.')

  // Two creations race for the same language: one row, and the loser learns its id.
  const create = () => use('save_draft', {...english, title:'Close the account', translates:bare.id, lang:'en', basis:again.publishedVersion, reason})
  const race = (await Promise.all([create(), create()])).map(({result}) => result)
  assert.deepEqual(race.map(result => result.isError).sort(), [false, true])
  const made = JSON.parse(race.find(result => !result.isError).content[0].text)
  assert.equal(race.find(result => result.isError).content[0].text, 'This guide already has a translation in en: '+made.id+' at version 1.')
  assert.equal((await json(manage())).articles.filter(a => a.translates === bare.id).length, 1)

  // The original is unpublished: its translations can be edited, but follow, appear and publish only once it is back.
  const gone = await change({action:'unpublish', id:again.id, version:again.version})
  assert.equal(await refused('save_draft', {...english, id:made.id, version:1, lang:'en', basis:again.publishedVersion, reason}),
    'The original is not published. A translation can follow only a published version.')
  const kept = await read('save_draft', {...english, title:'Close your account', id:made.id, version:1, lang:'en', reason})
  assert.deepEqual([kept.basis, kept.behind], [again.publishedVersion, false])
  const early = await manage({action:'publish', id:kept.id, version:kept.version, lang:'en'})
  assert.deepEqual([early.status, await early.json()], [409, {error:'Publish the original before its translation.', code:'originalFirst'}])
  assert.deepEqual((await read('list_behind')).map(item => item.original.originalId), [])
  await publish(gone)
  assert.equal((await publish(kept)).behind, true)
})

test('a writer or an agent drafts a translation and only a reviewer publishes it or says it still matches', async t => {
  const site = bilingual(t)
  const {env, call, json, save, publish} = site
  const {read, use} = agentOf(site)
  const as = (role, body) => call('/api/manage', body, undefined, undefined, person(role))
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const fields = {...english, translates:original.id, lang:'en', basis:original.publishedVersion}
  const draft = await read('save_draft', {...fields, reason}, person('writer', true, 'Ferry Desk'))
  assert.deepEqual([draft.change.person, draft.change.agent, draft.change.reason], ['writer@example.org', 'Ferry Desk', reason])
  assert.equal((await as('writer', {action:'publish', id:draft.id, version:1})).status, 403)
  const live = (await json(as('reviewer', {action:'publish', id:draft.id, version:1}))).article
  const why = 'Only a typo changed in the original'
  const match = {action:'match', id:live.id, version:live.version, reason:why, sources:['Harbour notice 12']}
  // Nothing to confirm while the translation follows the live original.
  assert.equal((await as('reviewer', match)).status, 409)
  const second = await publish(await save({...original, body:'Abre tu cuenta!'}))
  assert.equal((await as('writer', match)).status, 403)
  assert.equal((await call('/api/manage', match, env.AGENT_TOKEN)).status, 401)
  assert.equal((await use('match', {id:live.id, version:live.version, reason:why})).error.code, -32602)
  assert.equal((await as('reviewer', {...match, reason:' '})).status, 400)
  assert.equal((await as('reviewer', {...match, version:live.version+1})).status, 409)
  assert.equal((await as('reviewer', {...match, id:original.id, version:second.version})).status, 409)
  const {article:matched} = await json(as('reviewer', match))
  assert.deepEqual([matched.version, matched.publishedVersion, matched.basis, matched.behind, matched.updateWaiting],
    [live.version+2, live.version+2, second.publishedVersion, false, false])
  assert.deepEqual([matched.title, matched.body, matched.keywords, matched.category, matched.slug],
    [live.title, live.body, live.keywords, live.category, live.slug])
  const open = await json(call('/api/public?lang=en'))
  assert.deepEqual([open.articles[0].body, open.articles[0].basis], [live.body, second.publishedVersion])
  const {history} = await json(call('/api/manage?history='+live.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.reason, h.sources]), [
    [4, 'publish', 'reviewer@example.org', why, ['Harbour notice 12']], [3, 'save', 'reviewer@example.org', why, ['Harbour notice 12']],
    [2, 'publish', 'reviewer@example.org', null, []], [1, 'save', 'writer@example.org', reason, []]])
  assert.equal((await as('reviewer', {...match, version:matched.version})).status, 409)
  // A draft waiting on a behind translation is published or discarded by a person, never swept along.
  await publish(await save({...second, body:'Abre tu perfil.'}))
  const pending = (await json(as('writer', {action:'save', article:{...english, id:matched.id, version:matched.version, body:'Open your profile.'}}))).article
  assert.equal(pending.behind, true)
  assert.equal((await as('reviewer', {...match, version:pending.version})).status, 409)
  assert.equal((await json(call('/api/public?lang=en'))).articles[0].body, live.body)
})

test('list_behind names the sections of the original that changed since the translation followed it', async t => {
  const site = bilingual(t)
  const {env, call, json, save, publish, translate} = site
  const {read, use} = agentOf(site)
  const ferry = {title:'¿Cómo cambio mi salida?', category:'Pasajes', keywords:'reprogramar',
    body:'Puedes mover tu pasaje hasta 30 minutos antes de zarpar.\n\n## Elige un nuevo horario\nAbre Mis viajes.\n\n## Paga la diferencia\nRevisa el precio y confirma.'}
  const original = await publish(await save({...ferry, slug:'cambiar-salida'}))
  const missing = await publish(await save({...guide, slug:'cambiar-correo'}))
  const untranslated = {lang:'en', translation:null, changed:null, save:{translates:missing.id, lang:'en', basis:2}, original:{originalId:missing.id, version:2, url:'https://guides.example/a/cambiar-correo',
    title:guide.title, body:guide.body, product:'', category:guide.category, keywords:guide.keywords}}
  assert.deepEqual((await read('list_behind')).find(item => item.original.originalId === missing.id), untranslated)
  const sailing = {title:'How do I change my sailing?', category:'Tickets', keywords:'reschedule', slug:'change-sailing',
    body:'You can move your ticket up to 30 minutes before departure.\n\n## Choose a new time\nOpen My trips.\n\n## Pay the difference\nReview the price and confirm.'}
  const live = await publish((await json(translate(original, sailing))).article)
  assert.deepEqual(await read('list_behind'), [untranslated])
  // One section changes, one is added and one stays as it was.
  const body = ferry.body.replace('Revisa el precio y confirma.', 'Revisa el precio, confirma y guarda el recibo.')+'\n\n## Descarga tu pase\nEl pase nuevo reemplaza al anterior.'
  const second = await publish(await save({...original, body}))
  const behind = {lang:'en', translation:{id:live.id, version:live.version, basis:2, updateWaiting:false},
    save:{id:live.id, version:live.version, lang:'en', basis:second.publishedVersion},
    changed:['Paga la diferencia', 'Descarga tu pase'], removed:[], fields:[],
    original:{originalId:original.id, version:second.publishedVersion, url:'https://guides.example/a/cambiar-salida',
      title:ferry.title, body, product:'', category:'Pasajes', keywords:'reprogramar'}}
  const tasks = await read('list_behind')
  assert.equal(tasks.length, 2)
  assert.deepEqual(tasks.find(item => item.translation), behind)
  assert.deepEqual(tasks.find(item => !item.translation), untranslated)
  assert.deepEqual(await read('list_behind', {lang:'en'}), tasks)
  assert.deepEqual(await read('list_behind', {lang:'es'}), [])
  assert.equal((await use('list_behind', {lang:'de'})).error.code, -32602)
  // A draft that follows the live version is flagged, so a second run leaves it to the reviewer. Published, it leaves the list.
  const {slug, ...text} = sailing
  const update = await read('save_draft', {...text, id:live.id, version:live.version, lang:'en', basis:second.publishedVersion,
    body:sailing.body.replace('confirm.', 'confirm, then keep the receipt.')+'\n\n## Download your pass\nThe new pass replaces the old one.',
    reason, sources:['https://guides.example/a/cambiar-salida']})
  assert.deepEqual([update.behind, update.updateWaiting, update.change.sources], [true, true, ['https://guides.example/a/cambiar-salida']])
  assert.deepEqual((await read('list_behind')).find(item => item.translation).translation,
    {id:live.id, version:update.version, basis:2, updateWaiting:true})
  await publish(update)
  assert.deepEqual(await read('list_behind'), [untranslated])
  // The same sections in another order are a change of their own.
  const last = '## Paga la diferencia\nRevisa el precio, confirma y guarda el recibo.\n\n## Descarga tu pase\nEl pase nuevo reemplaza al anterior.'
  const swapped = body.replace(last, last.split('\n\n').reverse().join('\n\n'))
  assert.notEqual(swapped, body)
  const reordered = await publish(await save({...second, body:swapped}))
  const moved = (await read('list_behind')).find(item => item.translation)
  assert.deepEqual([moved.changed, moved.removed, moved.fields], [[], [], ['order']])
  // Studio asks for the same entry by the id of the translation.
  const {behind:shown} = await json(call('/api/manage?behind='+live.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual([shown.changed, shown.removed, shown.fields, shown.translation], [[], [], ['order'], moved.translation])
  assert.deepEqual(await json(call('/api/manage?behind='+original.id, undefined, env.EDITOR_TOKEN)), {behind:null})
  // A removed section, the title and the text before the first heading are named too.
  await publish(await save({...reordered, title:'¿Cómo cambio de salida?',
    body:swapped.replace('30 minutos', '45 minutos').replace('## Elige un nuevo horario\nAbre Mis viajes.\n\n', '')}))
  const next = (await read('list_behind')).find(item => item.translation)
  assert.deepEqual([next.changed, next.removed, next.fields, next.translation.basis],
    [[], ['Elige un nuevo horario'], ['title','opening','order'], 4])
})

test('list_behind hands over the arguments that save a translation, and the id of an original only ever edits the original', async t => {
  const site = bilingual(t)
  const {json, manage, save, publish, catalog} = site
  const {read, use, refused} = agentOf(site)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const [missing] = await read('list_behind')
  assert.deepEqual(missing.save, {translates:original.id, lang:'en', basis:2})
  assert.deepEqual(['id' in missing.original, missing.original.originalId], [false, original.id])
  // The arguments as given create the translation, and later update it.
  const created = await read('save_draft', {...english, ...missing.save, reason})
  assert.deepEqual([created.translates, created.lang, created.basis], [original.id, 'en', 2])
  await publish(created)
  const second = await publish(await save({...original, body:'Abre tu perfil.'}))
  const [behind] = await read('list_behind')
  assert.deepEqual(behind.save, {id:created.id, version:2, lang:'en', basis:second.publishedVersion})
  const updated = await read('save_draft', {...english, body:'Open your profile.', ...behind.save, reason})
  assert.deepEqual([updated.id, updated.basis, updated.updateWaiting], [created.id, second.publishedVersion, true])
  // The original of an entry is no set of arguments.
  assert.equal((await use('save_draft', {...english, ...behind.original, reason})).error.message, 'Invalid tool or arguments')
  // The id of the original without a language is refused, and the message says what the id is and what saves a translation.
  const mistaken = {...english, id:original.id, version:second.version, reason}
  assert.equal(await refused('save_draft', mistaken), 'This site has several languages. This id is the es original of its guide. With lang es it edits the original itself. A translation is saved with translates, lang and basis, or with the id of the translation: take the `save` arguments of its list_behind entry.')
  // With the language of the translation it is refused too, and the message names the translation.
  assert.equal(await refused('save_draft', {...mistaken, lang:'en'}),
    'This id is the es text of the guide. Its en text is '+created.id+' at version '+updated.version+'.')
  // With the language of the original it is an edit of the original. The Worker cannot read which language a text is in,
  // so this is accepted: the English text waits as a draft of the Spanish original, and readers keep the published one.
  const overwritten = await read('save_draft', {...mistaken, lang:'es'})
  assert.deepEqual([overwritten.id, overwritten.title, overwritten.publishedVersion], [original.id, english.title, second.publishedVersion])
  assert.equal((await catalog()).articles[0].title, guide.title)
  assert.equal((await json(manage())).articles.find(a => a.id === original.id).languages.es.draftWaiting, true)
})

test('a published text with a newer draft says so in its language entry, original or translation', async t => {
  const {json, manage, save, publish, translate} = bilingual(t)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  const live = await publish((await json(translate(original))).article)
  const waiting = async () => {
    const {es, en} = (await json(manage())).articles.find(a => a.id === original.id).languages
    return [es.draftWaiting, en.draftWaiting]
  }
  assert.deepEqual(await waiting(), [false, false])
  const draft = await save({...original, body:'Abre tu perfil.'})
  assert.deepEqual(await waiting(), [true, false])
  const {basis, ...text} = live
  await save({...text, body:'Open your profile.'})
  assert.deepEqual(await waiting(), [true, true])
  await publish(draft)
  assert.deepEqual(await waiting(), [false, true])
})

test('list_behind reads a large site in the three statements it reads a small one in', async t => {
  const site = bilingual(t)
  const {json, save, publish, translate, executed} = site
  const {read} = agentOf(site)
  // Every guide is published. Every second one has a translation that its original has since left behind.
  const grow = async (from, to) => {
    for (let i = from; i < to; i++) {
      const original = await publish(await save({...guide, title:guide.title+' '+i}))
      if (i % 2) continue
      await publish((await json(translate(original, {...english, title:english.title+' '+i}))).article)
      await publish(await save({...original, body:guide.body+' Otra vez.'}))
    }
  }
  const spent = async () => {
    const before = executed()
    const {length} = await read('list_behind')
    return [length, executed()-before]
  }
  await grow(0, 2)
  assert.deepEqual(await spent(), [2, 3])
  await grow(2, 62)
  assert.deepEqual(await spent(), [62, 3])
  const tasks = await read('list_behind')
  assert.equal(tasks.filter(task => task.translation && task.changed.length === 0 && task.fields.includes('opening')).length, 31)
  assert.equal(tasks.filter(task => !task.translation && task.save.translates === task.original.originalId).length, 31)
})

test('search and the due list follow the language an agent names', async t => {
  const site = bilingual(t)
  const {json, save, publish, translate} = site
  const {read} = agentOf(site)
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => now)
  const original = await publish(await save({...guide, slug:'cambiar-correo'}))
  now += 1000
  const live = await publish((await json(translate(original, {...english, slug:'change-email'}))).article)
  const found = async args => (await read('search', {query:'email', ...args})).map(a => [a.id, a.lang, a.url])
  assert.deepEqual(await found(), [[original.id, 'es', 'https://guides.example/a/cambiar-correo']])
  assert.deepEqual(await found({lang:'es'}), await found())
  assert.deepEqual(await found({lang:'en'}), [[live.id, 'en', 'https://guides.example/en/a/change-email']])
  assert.deepEqual(await read('search', {query:'correo', lang:'en'}), [])
  now += 91*86400000
  const due = [{id:original.id, slug:'cambiar-correo', title:guide.title, lang:'es', url:'https://guides.example/a/cambiar-correo',
    published:original.published, checked:null},
  {id:live.id, slug:'change-email', title:english.title, lang:'en', url:'https://guides.example/en/a/change-email',
    published:live.published, checked:null}]
  assert.deepEqual(await read('list_due'), due)
  assert.deepEqual(await read('list_due', {lang:'es'}), [due[0]])
  assert.deepEqual(await read('list_due', {lang:'en'}), [due[1]])
  const checked = await read('record_check', {id:live.id, lang:'en', reason})
  assert.deepEqual([checked.lang, checked.behind, checked.checked.reason], ['en', false, reason])
  assert.deepEqual(await read('list_due', {lang:'en'}), [])
})

test('an earlier text of a translation comes back only while its draft follows the same original', async t => {
  const {env, call, json, save, publish, manage, translate} = bilingual(t)
  const original = await publish(await save(guide))
  const {article:draft} = await json(translate(original))
  const first = await publish(draft)
  const past = async () => (await json(call('/api/manage?history='+first.id, undefined, env.EDITOR_TOKEN))).history.filter(h => h.kept).map(h => h.version)
  assert.deepEqual(await past(), [first.version])
  const {article:reworded} = await json(manage({action:'save', article:{...first, body:'Open your profile.'}}))
  assert.deepEqual(await past(), [first.version])
  const moved = await publish(await save({...original, body:'Abre tu perfil.'}))
  await json(manage({action:'save', article:{...reworded, basis:moved.publishedVersion}}))
  assert.deepEqual(await past(), [])
  assert.equal((await call('/api/manage?history='+first.id+'&version='+first.version, undefined, env.EDITOR_TOKEN)).status, 404)
})

test('saving the published text again drops the waiting draft and leaves its translations current', async t => {
  const {env, call, json, save, publish, manage, translate, catalog} = bilingual(t)
  const original = await publish(await save(guide))
  const translation = await publish((await json(translate(original))).article)
  const {article:open} = await json(manage({action:'save', article:{...translation, body:'Open your own account.'}}))
  const before = await catalog()
  const edited = await save({...original, body:'Abre tu perfil.'})
  const back = await save({...edited, body:guide.body})
  assert.deepEqual([back.version, back.publishedVersion, back.body], [4,4,guide.body])
  const list = async () => new Map((await json(manage())).articles.map(a => [a.id,a]))
  let found = (await list()).get(translation.id)
  assert.deepEqual([found.behind, found.updateWaiting, found.basis, found.version], [false,false,4,open.version])
  const {history} = await json(call('/api/manage?history='+translation.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.filter(entry => entry.kept).map(entry => entry.version), [translation.version], 'its earlier text can still be taken up')
  assert.equal((await catalog()).articles[0].body, before.articles[0].body)
  assert.equal((await catalog()).articles[0].published, before.articles[0].published)
  // Another topic is a change, and so is a new publish: the translation is behind, with what changed since.
  const other = await save({...back, category:'Cuenta'})
  assert.notEqual(other.version, other.publishedVersion)
  await publish(other)
  found = (await list()).get(translation.id)
  assert.equal(found.behind, true)
  const {behind} = await json(call('/api/manage?behind='+translation.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual([behind.changed, behind.fields], [[], ['category']])
  // The same words that now follow the current original still wait for a reviewer.
  const {article:follows} = await json(manage({action:'save', article:{...translation, version:open.version, basis:other.version+1}}))
  assert.deepEqual([follows.updateWaiting, follows.version > follows.publishedVersion], [true,true])
})

test('a reviewer deletes a draft no reader ever saw, and nothing else', async t => {
  const {env, call, json, save, publish, manage, translate} = bilingual(t)
  const drafts = async () => (await json(call('/api/manage', undefined, env.EDITOR_TOKEN))).articles
  const remove = ({id,version}, access) => access ? call('/api/manage',{action:'delete',id,version},undefined,undefined,access) : manage({action:'delete',id,version})
  const original = await publish(await save(guide))
  const {article:first} = await json(translate(original,{...english,slug:'change-email'}))
  const {article:edited} = await json(manage({action:'save',article:{...first,body:'Open your account.'}}))
  // What a proposed guide rests on goes with it.
  const named = await save({...guide,title:'Con fuente'})
  await env.DB.prepare('INSERT INTO relies(article,source,drafted) VALUES(?,?,?)').bind(named.id,'src/fares.js','a1').run()
  await json(remove(named))
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM relies').first()).n, 0)
  assert.deepEqual((await drafts()).map(a => [a.id,!!a.neverPublished]).sort(), [[original.id,false],[first.id,true]].sort())
  assert.equal((await remove(edited,{mcp:false,role:'writer',person:'writer@example.org'})).status, 403)
  assert.equal((await remove(first)).status, 409, 'someone changed it meanwhile')
  assert.equal((await remove(original)).status, 409)
  assert.equal((await manage({action:'delete',id:edited.id})).status, 400)
  assert.deepEqual(await json(remove(edited)), {deleted:edited.id})
  assert.equal((await remove(edited)).status, 409)
  const [left,...others] = await drafts()
  assert.deepEqual([left.id,left.version,left.languages.en,others], [original.id,original.version,{status:'missing'},[]])
  for (const [table,id] of [['answers','id'],['translations','id'],['history','article'],['relies','article']]) {
    assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM '+table+' WHERE '+id+'=?').bind(edited.id).first()).n, 0, table)
  }
  // The language and the address are free again.
  const {article:again} = await json(translate(original,{...english,slug:'change-email'}))
  const live = await publish(again)
  // Readers have seen it: unpublishing is all there is, whatever is saved later.
  const {article:withdrawn} = await json(manage({action:'unpublish',id:live.id,version:live.version}))
  assert.equal(withdrawn.neverPublished, undefined)
  assert.equal((await remove(withdrawn)).status, 409)
  // A guide from before history existed cannot prove that nobody saw it.
  const old = await save({...guide,title:'Vieja'})
  await env.DB.prepare('DELETE FROM history WHERE article=?').bind(old.id).run()
  assert.equal((await remove(old)).status, 409)
})

test('the guides to show first are stored with the branding, and each language shows its own translations first', async t => {
  const {json, call, save, publish, manage, translate, catalog} = bilingual(t)
  const install = await publish(await save({...guide,title:'Instalar'}))
  const upgrade = await publish(await save({...guide,title:'Actualizar'}))
  await publish((await json(translate(install,{...english,title:'Install'}))).article)
  const {site} = await catalog()
  const set = guides => manage({action:'branding',site:{...site,guides}})
  for (const guides of ['x',[5],['x'.repeat(201)],Array(101).fill('x')]) assert.equal((await set(guides)).status, 400)
  const {site:saved} = await json(set([upgrade.slug,' '+install.slug,'',upgrade.slug,'gone']))
  assert.deepEqual(saved.guides, [upgrade.slug,install.slug,'gone'])
  assert.deepEqual((await catalog()).site.guides, saved.guides)
  // A guide without a translation has no place on that language's pages.
  const {articles, site:other} = await json(call('/api/public?lang=en'))
  assert.deepEqual(other.guides, articles.map(a => a.slug))
  // A request that does not know the field keeps the list. An empty list gives it up.
  const {guides, ...older} = saved
  const {site:kept} = await json(manage({action:'branding',site:older}))
  assert.deepEqual(kept.guides, guides)
  assert.equal('guides' in (await json(manage({action:'branding',site:{...kept,guides:[]}}))).site, false)
})

test('guides without a topic keep the place of the general topic in every language', async t => {
  const {env, json, call, save, publish, manage, translate, catalog} = bilingual(t)
  env.LANGUAGES = 'es,de'
  for (const [category,translated] of [['',''],['Pagos','Zahlungen']]) {
    const original = await publish(await save({...guide,category}))
    await publish((await json(translate(original,{...english,category:translated},'de'))).article)
  }
  const {site} = await catalog()
  await json(manage({action:'branding',site:{...site,topics:['General','Pagos']}}))
  assert.deepEqual((await json(call('/api/public?lang=de'))).site.topics, ['Allgemein','Zahlungen'])
})

test('the order of the topics is stored with the branding, and each language follows it with its own names', async t => {
  const {json, call, save, publish, manage, translate, catalog} = bilingual(t)
  const pay = await publish(await save({...guide,title:'Pagar',category:'Pagos'}))
  const start = await publish(await save({...guide,title:'Empezar',category:'Inicio'}))
  for (const [original,category] of [[pay,'Payments'],[start,'Start']]) {
    await publish((await json(translate(original,{...english,category}))).article)
  }
  const {site} = await catalog()
  assert.equal('topics' in site, false)
  const set = topics => manage({action:'branding',site:{...site,topics}})
  for (const topics of ['Inicio',[5],['x'.repeat(65)],Array(101).fill('x')]) assert.equal((await set(topics)).status, 400)
  const {site:saved} = await json(set([' Inicio ','Nada','','Pagos','Inicio']))
  assert.deepEqual(saved.topics, ['Inicio','Nada','Pagos'])
  assert.deepEqual((await catalog()).site.topics, saved.topics)
  assert.deepEqual((await json(call('/api/public?lang=en'))).site.topics, ['Start','Payments'])
  const page = await (await call('/en/')).text()
  assert.ok(page.indexOf('id="topic-Start"') < page.indexOf('id="topic-Payments"'))
  // A request that does not know the field keeps the order. An empty list gives it up.
  const {topics, ...older} = saved
  const {site:kept} = await json(manage({action:'branding',site:older}))
  assert.deepEqual(kept.topics, topics)
  assert.equal('topics' in (await json(manage({action:'branding',site:{...kept,topics:[]}}))).site, false)
})

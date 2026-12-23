import {team,pendingInvite,membership} from '../src/team.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import worker from '../src/app.js'

// Run the Worker against its real schema and statements. Only the D1 transport
// and the static asset binding are replaced here.
function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  function prepare(sql, args = []) {
    // D1 prepares lazily, including statements batched with schema creation.
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({results: db.prepare(sql).all(...args)}),
      run: async () => ({meta: db.prepare(sql).run(...args)})
    }
  }
  const env = {
    DB: {prepare, async batch(statements) {
      const results = []
      for (const statement of statements) results.push(await statement.all())
      return results
    }},
    ASSETS: {async fetch(request) {
      const path = new URL(request.url ?? request).pathname
      if (!['/index.html', '/studio.html'].includes(path)) return new Response(null, {status: 404})
      return new Response(await readFile(new URL('../public' + path, import.meta.url)),
        {headers: {'Content-Type': 'text/html'}})
    }},
    EDITOR_TOKEN: 'e'.repeat(32), AGENT_TOKEN: 'a'.repeat(32),
    SITE_NAME: 'Guides', LOCALE: 'es', DESCRIPTION: 'Ayuda'
  }
  const origin = 'https://guides.example'
  function call(path, body, token, cookie, access) {
    const headers = {origin, accept: 'application/json, text/event-stream'}
    if (body) headers['content-type'] = 'application/json'
    if (token) headers.authorization = 'Bearer ' + token
    if (cookie) headers.cookie = cookie
    return worker.fetch(new Request(origin + path, {
      headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body)
    }), env, access)
  }
  async function json(response) {
    const result = await response
    assert.equal(result.status, 200)
    return result.json()
  }
  const manage = body => call('/api/manage', body, env.EDITOR_TOKEN)
  const change = async body => (await json(manage(body))).article
  const save = article => change({action:'save', article})
  const publish = ({id,version}) => change({action:'publish', id, version})
  const catalog = () => json(call('/api/public'))
  return {env, call, json, manage, change, save, publish, catalog}
}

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

test('votes require no browser state and the report keeps historical votes separate', async t => {
  const {env,call,save,publish,catalog,json} = fixture(t)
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
  const response = await json(call('/mcp',query,env.AGENT_TOKEN))
  const report = JSON.parse(response.result.content[0].text)
  assert.equal(report.totals.yes,1)
  assert.equal(report.totals.no,2)
  assert.equal(report.totals.helpfulRate,1/3)
  assert.equal(report.totals.readRate,null)
})

test('bounded topic counters reject free text and reports cover only the requested window', async t=>{
  const {env,call,save,publish,change,json} = fixture(t)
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
  const ask = days=>json(call('/mcp',rpc('tools/call',{
    name:'usefulness_report',arguments:{days}
  }),env.AGENT_TOKEN))
  for (const invalid of [0,91]) assert.equal((await ask(invalid)).result.isError,true)
  const report = JSON.parse((await ask(7)).result.content[0].text)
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

const rpc = (method, params = {}) => ({jsonrpc:'2.0', id:1, method, params})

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
  const {call, json, env, manage, publish, catalog} = fixture(t)
  const mcp = (method, params) => json(call('/mcp', rpc(method, params), env.AGENT_TOKEN))
  const use = (name, args = {}) => mcp('tools/call', {name,arguments:args})
  const init = await mcp('initialize', {protocolVersion:'2025-06-18',capabilities:{},
    clientInfo:{name:'test',version:'1'}})
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.ok(init.result.capabilities.tools)
  const ready = await call('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'},env.AGENT_TOKEN)
  assert.equal(ready.status, 202)
  const list = await mcp('tools/list')
  assert.deepEqual(list.result.tools.map(tool => tool.name).sort(), ['list_drafts','list_due','record_check','save_draft','search','usefulness_report'])
  assert.equal((await use('save_draft', guide)).error.code, -32602)
  const saved = await use('save_draft', {...guide,reason:'Customers ask this every week'})
  assert.ok(saved.result && !saved.result.isError)
  const [draft] = (await json(manage())).articles
  assert.equal(draft.title, guide.title)
  assert.match(JSON.stringify((await use('list_drafts')).result), /Cambiar correo/)
  assert.deepEqual((await catalog()).articles, [])
  const search = async () => JSON.parse((await use('search',{query:'email'})).result.content[0].text)
  assert.deepEqual(await search(), [])
  const live = await publish(draft)
  const [hit] = await search()
  assert.equal(hit.title, guide.title)
  assert.equal(hit.url, 'https://guides.example/a/' + live.slug)
  const revision = {...guide,id:live.id,version:live.version,body:'Private changes',reason:'The account screen moved'}
  assert.equal((await use('save_draft',revision)).result.isError, false)
  assert.equal((await use('save_draft',revision)).result.isError, true)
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
  const {save,publish,call,json,env,catalog}=fixture(t)
  const ferry=await publish(await save({...guide,product:'Ferry'}))
  const bus=await save({...guide,product:'Bus'})
  const search=async product=>{
    const result=await json(call('/mcp',rpc('tools/call',{name:'search',arguments:{query:'email',product}}),env.AGENT_TOKEN))
    return JSON.parse(result.result.content[0].text)
  }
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
  assert.equal((await call('/api/suggest',{query:'x'.repeat(161)})).status,400)
  assert.equal((await call('/api/suggest',{query:' '})).status,400)
  for (let i=0;i<4;i++) await publish(await save(article))
  assert.equal((await ask(question)).articles.length,3)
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
  const {env, call, json, manage} = fixture(t)
  const agent = person('writer', true, 'Ferry Desk')
  const use = (name, args, access) => json(call('/mcp', rpc('tools/call', {name, arguments:args}),
    access ? undefined : env.AGENT_TOKEN, undefined, access))
  const reason = 'The cutoff moved to 45 minutes'
  const sources = ['Harbour notice 12', 'https://example.org/timetable']
  for (const invalid of [{}, {reason:' '}, {reason:'x'.repeat(301)}, {reason, sources:'Harbour notice 12'},
    {reason, sources:[...Array(11)].map(() => 'Notice')}, {reason, sources:['x'.repeat(301)]}, {reason, sources:[1]}]) {
    assert.equal((await use('save_draft', {...sailing, ...invalid}, agent)).error.code, -32602)
  }
  assert.deepEqual((await json(manage())).articles, [])
  const saved = await use('save_draft', {...sailing, reason, sources}, agent)
  const draft = JSON.parse(saved.result.content[0].text)
  const {time, ...change} = draft.change
  assert.deepEqual(change, {action:'save', person:'writer@example.org', agent:'Ferry Desk', reason, sources})
  assert.ok(Number.isSafeInteger(time))
  assert.deepEqual(JSON.parse((await use('list_drafts', {}, agent)).result.content[0].text), [draft])
  assert.deepEqual((await json(manage())).articles, [draft])
  assert.equal((await call('/api/manage', {action:'publish', id:draft.id, version:draft.version}, undefined, undefined, agent)).status, 401)
  const next = JSON.parse((await use('save_draft', {...sailing, id:draft.id, version:draft.version, reason})).result.content[0].text)
  assert.deepEqual({...next.change, time:0}, {action:'save', person:'key', agent:null, reason, sources:[], time:0})
  const {article:live} = await json(manage({action:'publish', id:next.id, version:next.version}))
  assert.deepEqual({...live.change, time:0}, {action:'publish', person:'key', agent:null, reason:null, sources:[], time:0})
  const {history} = await json(call('/api/manage?history=' + draft.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.agent]),
    [[3, 'publish', 'key', null], [2, 'save', 'key', null], [1, 'save', 'writer@example.org', 'Ferry Desk']])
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
  assert.equal(draft.change.person, 'key')
  await change({action:'publish', id:draft.id, version:draft.version})
  assert.match((await catalog()).articles[0].body, /45 minutes/)
  // A later cold start meets the migrated schema and changes nothing.
  env.DB = {...env.DB}
  assert.equal((await catalog()).articles.length, 1)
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

test('a published article is due after the review interval until a check or a new publish', async t => {
  const {env, call, json, manage, change, save, publish, catalog} = fixture(t)
  const day = 86400000
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => now)
  const tool = (name, args = {}, access) => json(call('/mcp', rpc('tools/call', {name, arguments:args}),
    access ? undefined : env.AGENT_TOKEN, undefined, access))
  const read = response => JSON.parse(response.result.content[0].text)
  const due = async () => read(await tool('list_due'))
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
  const refused = await tool('record_check', {id:gate.id, reason})
  assert.equal(refused.result.isError, true)
  assert.equal(refused.result.content[0].text, 'Only a published article can be checked.')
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
  const byAgent = read(await tool('record_check', {id:live.id, reason, sources}, person('writer', true, 'Ferry Desk')))
  assert.deepEqual([byAgent.version, byAgent.publishedVersion, byAgent.due], [live.version, live.version, false])
  assert.deepEqual(byAgent.checked, {action:'check', person:'writer@example.org', agent:'Ferry Desk', reason, sources, time:now})
  assert.deepEqual(await catalog(), open)
  now += 90*day+1
  const byKey = read(await tool('record_check', {id:live.id, reason}))
  assert.deepEqual(byKey.checked, {action:'check', person:'key', agent:null, reason, sources:[], time:now})
  assert.deepEqual(await due(), [])
  const {history} = await json(call('/api/manage?history=' + live.id, undefined, env.EDITOR_TOKEN))
  assert.deepEqual(history.map(h => [h.version, h.action, h.person, h.agent]), [
    [2, 'check', 'key', null], [2, 'check', 'writer@example.org', 'Ferry Desk'], [2, 'check', 'writer@example.org', null],
    [2, 'publish', 'key', null], [1, 'save', 'key', null]])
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
  assert.equal(kept.checked.person, 'key')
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
})

test('a database created before checks keeps its history and accepts a check', async t => {
  const {env, json, manage, change, catalog} = fixture(t)
  for (const sql of [
    `CREATE TABLE answers (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL,
      draft TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL,
      live TEXT, liveVersion INTEGER, published INTEGER)`,
    `CREATE TABLE history (article TEXT NOT NULL, version INTEGER NOT NULL, action TEXT NOT NULL,
      person TEXT NOT NULL, agent TEXT, reason TEXT, sources TEXT, time INTEGER NOT NULL,
      snapshot TEXT, PRIMARY KEY (article, version))`,
    "INSERT INTO history VALUES('sailing',1,'save','crew@example.org','Ferry Desk','New route','[\"Harbour notice 12\"]',1,NULL)",
    "INSERT INTO history VALUES('sailing',2,'publish','admin@example.org',NULL,NULL,NULL,2,'{}')"
  ]) await env.DB.prepare(sql).run()
  const old = JSON.stringify(sailing)
  await env.DB.prepare('INSERT INTO answers VALUES(?,?,?,2,1,?,2,2)').bind('sailing','change-sailing',old,old).run()
  const before = [[2, 'publish', 'admin@example.org', []], [1, 'save', 'crew@example.org', ['Harbour notice 12']]]
  const [article] = (await json(manage())).articles
  assert.equal(article.due, true)
  assert.equal(article.change.action, 'publish')
  const check = {action:'check', id:'sailing', reason:'Compared with the booking screen'}
  for (const expected of [2,2]) assert.equal((await change(check)).version, expected)
  const after = [[2, 'check', 'key', []], [2, 'check', 'key', []], ...before]
  const rows = async () => (await env.DB.prepare('SELECT version,action,person,sources FROM history ORDER BY time DESC,rowid DESC').all())
    .results.map(h => [h.version, h.action, h.person, JSON.parse(h.sources) ?? []])
  assert.deepEqual(await rows(), after)
  assert.equal((await catalog()).articles.length, 1)
  // A later cold start meets the rebuilt table. A slower first request rebuilds it again.
  const {prepare} = env.DB
  for (const pk of [0,1]) {
    env.DB = {...env.DB, prepare:sql => sql === 'PRAGMA table_info(history)' ? {all:async () => ({results:[{pk}]})} : prepare(sql)}
    assert.equal((await catalog()).articles.length, 1)
    assert.deepEqual(await rows(), after)
  }
  const saved = await change({action:'save', article:{...article, body:'Change it up to 45 minutes before departure.'}})
  assert.deepEqual([saved.version, saved.change.action, saved.checked.action], [3, 'save', 'check'])
  await assert.rejects(env.DB.prepare("INSERT INTO history VALUES('sailing',3,'publish','key',NULL,NULL,NULL,3,NULL)").run())
})

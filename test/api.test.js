import {team,pendingInvite,membership} from '../src/team.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import worker from '../src/app.js'
import {agentExample} from '../scripts/demo.mjs'
import {languages} from '../src/branding.js'
import * as frozen from './frozen/store-bfec417.js'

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

const english = {title:'Change email', body:'Open your account.', keywords:'email', category:'Profile'}
// A Spanish site that also offers English. A translation follows the published version of its original.
function bilingual(t) {
  const site = fixture(t)
  site.env.LANGUAGES = 'es,en'
  const translate = (original, fields = english, lang = 'en') => site.manage({action:'save',
    article:{...fields, translates:original.id, lang, basis:original.publishedVersion}})
  return {...site, translate}
}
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
  assert.ok(second.includes('<p class="elsewhere">1 more guide in <a href="/" lang="es" hreflang="es">Español</a>.</p>'))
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

  const found = JSON.parse((await json(call('/mcp', rpc('tools/call', {name:'search', arguments:{query:'email'}}), env.AGENT_TOKEN))).result.content[0].text)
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

test('German is a third language with its own addresses, words and search rules', async t => {
  const {json, call, open, html, de} = await trilingual(t)
  const german = await open('de')
  assert.deepEqual([german.site.locale, german.site.languages, german.site.default, german.site.base], ['de', ['es','en','de'], 'es', '/de'])
  assert.deepEqual(german.articles.map(a => [a.id, a.lang, a.alternates]), [[de.id, 'de', {es:'/a/cambiar-correo', en:'/en/a/change-email'}]])
  const home = await html('/de/')
  for (const part of ['<html lang="de">', '<h1 id="question">Wie können wir Ihnen helfen?</h1>', 'href="/de/a/e-mail-aendern"',
    '<span class="languages"><a href="/" lang="es" hreflang="es">Español</a><a href="/en/" lang="en" hreflang="en">English</a>' +
      '<span lang="de" aria-current="true">Deutsch</span></span>',
    '<noscript>Aktivieren Sie JavaScript, um zu suchen.</noscript>']) assert.ok(home.includes(part), part)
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

test('another language counts the guides it has no translation of', async t => {
  const {env, json, change, publish, translate, open, html, alone, de} = await trilingual(t)
  const line = async path => /<p class="elsewhere">.*?<\/p>|$/.exec(await html(path))[0]
  assert.equal('untranslated' in (await open()).site, false)
  assert.deepEqual([(await open('en')).site.untranslated, (await open('de')).site.untranslated], [1, 1])
  assert.equal(await line('/'), '')
  assert.equal(await line('/de/'), '<p class="elsewhere">1 weitere Anleitung auf <a href="/" lang="es" hreflang="es">Español</a>.</p>')
  assert.equal(await line('/en/'), '<p class="elsewhere">1 more guide in <a href="/" lang="es" hreflang="es">Español</a>.</p>')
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
  const report = JSON.parse((await json(call('/mcp', rpc('tools/call', {name:'usefulness_report'}), env.AGENT_TOKEN))).result.content[0].text)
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
  assert.equal((await translate(original, {...english, slug:'cambiar-correo'})).status, 409)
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

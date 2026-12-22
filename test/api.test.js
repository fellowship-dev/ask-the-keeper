import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import worker from '../src/worker.js'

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
      for (const statement of statements) results.push(await statement.run())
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
  function call(path, body, token, cookie) {
    const headers = {origin, accept: 'application/json, text/event-stream'}
    if (body) headers['content-type'] = 'application/json'
    if (token) headers.authorization = 'Bearer ' + token
    if (cookie) headers.cookie = cookie
    return worker.fetch(new Request(origin + path, {
      headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body)
    }), env)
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
  assert.deepEqual((await catalog()).articles, [])
  const live = await publish(draft)
  assert.equal(live.version, live.publishedVersion)
  assert.equal(live.version, 2)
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
  assert.deepEqual((await catalog()).articles, [])
  assert.deepEqual((await json(manage())).articles, [removed])
})

test('feedback is idempotent for a returning browser and can be corrected', async t => {
  const {call, save, publish, catalog} = fixture(t)
  const {id} = await publish(await save(guide))
  const vote = (helpful, cookie) => call('/api/feedback', {id, helpful}, undefined, cookie)
  const first = await vote(true)
  assert.ok(first.ok)
  const cookie = first.headers.get('set-cookie').split(';')[0]
  assert.ok((await vote(true, cookie)).ok)
  assert.deepEqual((await catalog()).signals[id], {yes:1,no:0})
  assert.ok((await vote(false, cookie)).ok)
  assert.deepEqual((await catalog()).signals[id], {yes:0,no:1})
  assert.ok((await vote(true)).ok)
  assert.deepEqual((await catalog()).signals[id], {yes:1,no:1})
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
  assert.deepEqual(list.result.tools.map(tool => tool.name).sort(), ['list_drafts','save_draft','search'])
  const saved = await use('save_draft', guide)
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
  const revision = {...guide,id:live.id,version:live.version,body:'Private changes'}
  assert.equal((await use('save_draft',revision)).result.isError, false)
  assert.equal((await use('save_draft',revision)).result.isError, true)
  assert.equal((await search())[0].body, guide.body)
  assert.equal((await json(manage())).articles[0].body, revision.body)
})

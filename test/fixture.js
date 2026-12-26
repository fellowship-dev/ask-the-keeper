import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import worker from '../src/app.js'

// Run the Worker against its real schema and statements. Only the D1 transport
// and the static asset binding are replaced here.
export function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let statements = 0
  function prepare(sql, args = []) {
    // D1 prepares lazily, including statements batched with schema creation. Each one that runs is counted.
    const ran = () => { statements++; return db.prepare(sql) }
    return {
      bind: (...values) => {
        assert.ok(!values.includes(undefined), 'D1 binds no undefined: '+sql)
        return prepare(sql, values)
      },
      first: async () => ran().get(...args) ?? null,
      all: async () => ({results: ran().all(...args)}),
      run: async () => ({meta: ran().run(...args)})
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
  function call(path, body, token, cookie, access, ctx) {
    const headers = {origin, accept: 'application/json, text/event-stream'}
    if (body) headers['content-type'] = 'application/json'
    if (token) headers.authorization = 'Bearer ' + token
    if (cookie) headers.cookie = cookie
    return worker.fetch(new Request(origin + path, {
      headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body)
    }), env, access, ctx)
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
  return {env, call, json, manage, change, save, publish, catalog, executed:() => statements}
}

export const rpc = (method, params = {}) => ({jsonrpc:'2.0', id:1, method, params})
export const english = {title:'Change email', body:'Open your account.', keywords:'email', category:'Profile'}

export function bilingual(t) {
  const site = fixture(t)
  site.env.LANGUAGES = 'es,en'
  const translate = (original, fields = english, lang = 'en') => site.manage({action:'save',
    article:{...fields, translates:original.id, lang, basis:original.publishedVersion}})
  return {...site, translate}
}

export function agentOf({env, call, json}, token = env.AGENT_TOKEN) {
  const use = (name, args = {}, access) => json(call('/mcp', rpc('tools/call', {name, arguments:args}),
    access ? undefined : token, undefined, access))
  const read = async (name, args, access) => {
    const {result} = await use(name, args, access)
    assert.equal(result.isError, false, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  const refused = async (name, args, access) => {
    const {result} = await use(name, args, access)
    assert.equal(result.isError, true)
    return result.content[0].text
  }
  return {use, read, refused}
}

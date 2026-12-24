import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {fixture} from './fixture.js'
import {siteOrigin} from '../src/origin.js'
import {failed} from '../src/log.js'

// What the Worker writes to its log during a test.
function logged(t) {
  const lines = []
  for (const kind of ['error','warn']) t.mock.method(console,kind,(...args) => lines.push(args.join(' ')))
  return lines
}

test('PUBLIC_ORIGIN is read as an origin, and one that is no web address is refused', () => {
  for (const [value,origin] of [
    [undefined,null], ['',null], ['https://help.example','https://help.example'], ['https://help.example/','https://help.example'],
    ['https://Help.example/start?a=1','https://help.example'], ['http://localhost:8787/','http://localhost:8787']
  ]) assert.equal(siteOrigin({PUBLIC_ORIGIN:value}),origin,String(value))
  for (const value of ['help.example','help.example:443','localhost:8787','//help.example','mailto:crew@ferry.example','https://']) {
    assert.throws(() => siteOrigin({PUBLIC_ORIGIN:value}),{status:500,
      message:'PUBLIC_ORIGIN is not a web address. Set it to one with its scheme, such as https://help.example.com.'},value)
  }
})

test('PUBLIC_ORIGIN has one reader', async () => {
  const folder = new URL('../src/',import.meta.url)
  for (const file of await readdir(folder)) {
    const source = await readFile(new URL(file,folder),'utf8')
    if (file !== 'origin.js') assert.doesNotMatch(source,/new URL\(env\.PUBLIC_ORIGIN/,file)
  }
})

test('a wrong PUBLIC_ORIGIN is named in the answer and the log, and a slash after a right one changes nothing', async t => {
  const {env,call} = fixture(t), lines = logged(t)
  const all = () => Promise.all(['/','/sitemap.xml','/robots.txt','/llms.txt','/api/public','/studio'].map(async path => {
    const response = await call(path)
    return [response.status,[...response.headers],await response.text()]
  }))
  const unset = await all()
  env.PUBLIC_ORIGIN = 'https://guides.example'
  assert.deepEqual(await all(),unset)
  env.PUBLIC_ORIGIN = 'https://guides.example/'
  assert.deepEqual(await all(),unset)
  assert.deepEqual(lines,[])
  env.PUBLIC_ORIGIN = 'harbour.example'
  for (const path of ['/','/studio','/api/public','/api/manage']) {
    const response = await call(path,undefined,env.EDITOR_TOKEN), said = await response.text()
    assert.equal(response.status,500)
    assert.match(said,/PUBLIC_ORIGIN is not a web address/)
    assert.doesNotMatch(said+lines.at(-1),/harbour|eeee/)
    assert.match(lines.at(-1),/^PUBLIC_ORIGIN is not a web address/)
  }
  assert.equal(lines.length,4)
})

test('the log says why a key set on the Worker can never work, and the answer does not', async t => {
  const {env,call} = fixture(t), lines = logged(t)
  const long = 'k'.repeat(32), tried = 'tried-this-one'
  const mcp = {jsonrpc:'2.0',id:1,method:'tools/list'}
  for (const [set,path,said] of [
    [{EDITOR_TOKEN:'harbour-key'},'/api/manage',/^EDITOR_TOKEN is refused because it has fewer than 32 characters/],
    [{EDITOR_TOKEN:''},'/api/manage',/^EDITOR_TOKEN is not set/],
    [{EDITOR_TOKEN:long,AGENT_TOKEN:long},'/api/manage',/because they are the same/],
    [{AGENT_TOKEN:'harbour-key'},'/mcp',/^AGENT_TOKEN is refused because it has fewer/],
    [{AGENT_TOKEN:'keeper_'+long},'/mcp',/^AGENT_TOKEN is refused because it starts with keeper_/],
    [{AGENT_TOKEN:undefined},'/mcp',null],
    [{},'/api/manage',null], [{},'/mcp',null]
  ]) {
    const before = {EDITOR_TOKEN:env.EDITOR_TOKEN,AGENT_TOKEN:env.AGENT_TOKEN}
    Object.assign(env,set)
    lines.length = 0
    for (const token of [tried,path === '/mcp' ? set.AGENT_TOKEN : set.EDITOR_TOKEN]) {
      if (!token) continue
      const response = await call(path,path === '/mcp' ? mcp : undefined,token)
      assert.deepEqual([response.status,await response.json()],[401,{error:'Check your access key.'}])
    }
    if (said) assert.match(lines[0],said)
    else assert.deepEqual(lines,[])
    assert.doesNotMatch(lines.join('\n'),/tried-this-one|harbour|kkkk/)
    lines.length = 0
    // Somebody who sends no key says nothing about the keys.
    await call(path,path === '/mcp' ? mcp : undefined)
    assert.deepEqual(lines,[])
    Object.assign(env,before)
  }
})

test('an unexpected error reaches the log without what someone sent', async t => {
  const {env,call} = fixture(t), lines = logged(t)
  const {DB} = env
  env.DB = {...DB,batch:() => { throw new TypeError('ana@ferry.example sent\n    at secret-body') }}
  const response = await call('/api/public')
  assert.deepEqual([response.status,await response.json()],[500,{error:'Service temporarily unavailable.'}])
  assert.equal(lines.length,1)
  assert.match(lines[0],/^Unexpected TypeError\n\s+at /)
  assert.doesNotMatch(lines[0],/ferry\.example|secret-body/)
  failed(new Error('D1_ERROR: no such table: keys: SQLITE_ERROR'))
  assert.match(lines[1],/^Unexpected Error: D1_ERROR: no such table: keys/)
  failed('crew@ferry.example')
  assert.equal(lines[2],'Unexpected Error')
  // What a person can cause is an answer, not a fault of the installation.
  env.DB = DB
  assert.equal((await call('/api/nothing')).status,404)
  assert.equal(lines.length,3)
})

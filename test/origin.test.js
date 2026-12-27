import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {fixture} from './fixture.js'
import {siteOrigin} from '../src/origin.js'
import {failed, faults} from '../src/log.js'
import {Problem} from '../src/store.js'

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
  // Every line of the Worker that names it, outside origin.js. worker.js puts the parsed origin into env before anything
  // else, so the lines after that compare with it as it is. A new line, an alias too, has to use siteOrigin or be read here.
  const known = {
    'log.js':[
      'origin:\'PUBLIC_ORIGIN is not a web address. Set it to one with its scheme, such as https://help.example.com.\''
    ],
    'team.js':[
      'return req.headers.get(\'origin\')!==env.PUBLIC_ORIGIN ||'
    ],
    'worker.js':[
      'baseURL:env.PUBLIC_ORIGIN, secret:env.BETTER_AUTH_SECRET,',
      'if (req.method!==\'POST\' || req.headers.get(\'origin\')!==env.PUBLIC_ORIGIN) return error(403)',
      'const retry = new URL(\'/studio\',env.PUBLIC_ORIGIN)',
      'const back = new URL(\'/studio\',env.PUBLIC_ORIGIN)',
      'if (req.method!==\'POST\' || !member || req.headers.get(\'origin\')!==env.PUBLIC_ORIGIN) return error(403)',
      'if (own && own!==env.PUBLIC_ORIGIN) env = {...env,PUBLIC_ORIGIN:own}',
      'const enabled = !!(origin===env.PUBLIC_ORIGIN && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&',
      'if (env.GOOGLE_CLIENT_ID && env.PUBLIC_ORIGIN && origin!==env.PUBLIC_ORIGIN && path===\'/studio\') {',
      'return Response.redirect(env.PUBLIC_ORIGIN+\'/studio\'+new URL(req.url).search,302)'
    ]
  }
  const folder = new URL('../src/',import.meta.url)
  for (const file of await readdir(folder)) {
    if (file === 'origin.js') continue
    const source = await readFile(new URL(file,folder),'utf8')
    assert.deepEqual(source.split('\n').filter(line => line.includes('PUBLIC_ORIGIN')).map(line => line.trim()),known[file] ?? [],file)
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
  for (const same of ['https://guides.example/','https://GUIDES.example','https://guides.example:443/start?a=1']) {
    env.PUBLIC_ORIGIN = same
    assert.deepEqual(await all(),unset,same)
  }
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
    [{AGENT_TOKEN:'keeper_'+long},'/api/pictures',/^AGENT_TOKEN is refused because it starts with keeper_/],
    [{AGENT_TOKEN:'harbour-key'},'/api/pictures',/^AGENT_TOKEN is refused because it has fewer/],
    [{AGENT_TOKEN:undefined},'/mcp',null],
    [{},'/api/manage',null], [{},'/mcp',null]
  ]) {
    const before = {EDITOR_TOKEN:env.EDITOR_TOKEN,AGENT_TOKEN:env.AGENT_TOKEN}
    Object.assign(env,set)
    lines.length = 0
    for (const token of [tried,path === '/api/manage' ? set.EDITOR_TOKEN : set.AGENT_TOKEN]) {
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
  assert.match(lines[0],/^Unexpected TypeError(\n    at [a-z]+\.js:\d+:\d+)+$/)
  assert.doesNotMatch(lines[0],/ferry\.example|secret-body/)
  // A provider's message can repeat a value, a name can be anything and a stack can be written by hand.
  const secret = 'ana@ferry.example'
  const say = (message,set) => { lines.length = 0; failed(Object.assign(new Error(message),set)); return lines.join('\n') }
  for (const [message,cause] of [
    ['no such table: keys: SQLITE_ERROR','a table or a column is missing'], ['UNIQUE constraint failed: '+secret,'a constraint refused the write'],
    ['string or blob too big: '+secret,'a size limit was reached'], ['D1 DB is overloaded. '+secret,'the database is busy'],
    ['Network connection lost. '+secret,'the database did not answer'], [secret,'another cause']
  ]) {
    const said = say('D1_ERROR: '+message)
    assert.equal(said.split('\n')[0],'Unexpected database: '+cause)
    assert(!said.includes(secret) && !said.includes('SQLITE'),said)
  }
  const forged = 'Error: x\n    at '+secret+' (src/'+secret+'.js:1:2)\n    at '+secret+' (src/app.js:3:4)\n    at '+secret+'\n    at f (worker.js:5:6)'
  assert.equal(say('x',{name:secret,stack:forged}),'Unexpected Error\n    at app.js:3:4\n    at worker.js:5:6')
  // Only a text on the list of known mistakes is written as it is, whatever status an answer has.
  assert.equal(say(faults.origin),faults.origin)
  assert.equal(say(faults.origin+secret).split('\n')[0],'Unexpected Error')
  env.DB = {...DB,batch:() => { throw new Problem(500,secret) }}
  lines.length = 0
  assert.equal((await call('/api/public')).status,500)
  assert.match(lines.join('\n'),/^Unexpected Error/)
  assert(!lines.join('\n').includes(secret))
  lines.length = 0
  failed('crew@ferry.example')
  assert.deepEqual(lines,['Unexpected Error'])
  // What a person can cause is an answer, not a fault of the installation.
  env.DB = DB
  assert.equal((await call('/api/nothing')).status,404)
  assert.equal(lines.length,1)
})

test('the log can name every file of the Worker', async t => {
  const lines = logged(t)
  for (const file of await readdir(new URL('../src/',import.meta.url))) {
    failed(Object.assign(new Error('x'),{stack:'Error: x\n    at f (file:///keeper/src/'+file+':1:2)'}))
    assert.equal(lines.pop(),'Unexpected Error\n    at '+file+':1:2')
  }
})

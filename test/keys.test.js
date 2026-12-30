import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import worker from '../src/app.js'
import {copy} from '../public/copy.js'
import {agentOf, fixture, rpc} from './fixture.js'

const reason = 'Refunds now take 14 days (#9)'
const refund = {title:'How do I get a refund?', body:'Ask within 7 days.', category:'Tickets'}
const owner = {mcp:false,person:'editor@example.org',role:'reviewer',owner:true}
const picture = n => Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('picture '+n)])

function site(t) {
  const all = fixture(t)
  const ask = body => all.call('/api/keys',body,all.env.EDITOR_TOKEN)
  const create = async (name,power = 'all') => all.json(ask({action:'create',name,power}))
  const end = id => all.json(ask({action:'end',id}))
  const as = (key,method,params) => all.call('/mcp',rpc(method,params),key)
  const upload = (bytes,key) => worker.fetch(new Request('https://guides.example/api/pictures',{method:'POST',body:bytes,
    headers:{'content-type':'image/png',authorization:'Bearer '+key}}),all.env)
  return {...all, ask, create, end, as, upload}
}

test('a key is shown once, kept only as a hash, and stops at once when it ends', async t => {
  const {env, call, json, ask, create, end, as} = site(t)
  assert.deepEqual(await json(ask()),{keys:[]})
  const {id,key,keys:[listed]} = await create(' GitHub source check ','sources')
  assert.match(key,/^keeper_[0-9a-f]{64}$/)
  const {created,...rest} = listed
  assert.deepEqual(rest,{id,name:'GitHub source check',power:'sources',person:'editor-key',used:null})
  assert.ok(Math.abs(Date.now()-created) < 60000)
  const {results:[row]} = await env.DB.prepare('SELECT * FROM keys').all()
  assert.equal(row.hash,createHash('sha256').update(key).digest('hex'))
  for (const kept of [JSON.stringify(row),await (await ask()).text()]) assert.ok(!kept.includes(key.slice(7)))
  assert.ok(!(await (await ask()).text()).includes(row.hash))

  const other = await create('Weekly check')
  assert.notEqual(other.key,key)
  assert.equal((await as(key,'ping')).status,200)
  assert.deepEqual((await end(id)).keys.map(one => one.name),['Weekly check'])
  assert.equal((await as(key,'ping')).status,401)
  assert.equal((await as(other.key,'ping')).status,200,'the others go on')
  for (const wrong of ['keeper_','keeper_'+'0'.repeat(64),other.key+'0',other.key.toUpperCase(),row.hash,'keeper_'+row.hash]) {
    assert.equal((await as(wrong,'ping')).status,401,wrong)
  }
  // A name is free again once its key has ended.
  assert.ok((await create('GitHub source check')).key)
  assert.equal((await call('/api/keys',undefined,other.key)).status,401)
  assert.equal((await call('/api/manage',undefined,other.key)).status,401)
})

test('only the owner and the holder of the editor key see, create and end keys', async t => {
  const {env, call, json, create} = site(t)
  const {id,key} = await create('Weekly check')
  const requests = [undefined,{action:'create',name:'Mine',power:'all'},{action:'end',id}]
  for (const body of requests) {
    for (const access of [{...owner,owner:false},{mcp:false,person:'ana@example.org',role:'reviewer'},{mcp:false,person:'ben@example.org',role:'writer'}]) {
      const refused = await call('/api/keys',body,undefined,undefined,access)
      assert.equal(refused.status,403)
      const said = await refused.json()
      assert.deepEqual([Object.keys(said),said.code],[['error','code'],'ownerOnly'])
    }
    for (const token of [undefined,env.AGENT_TOKEN,key]) assert.equal((await call('/api/keys',body,token)).status,401)
    assert.equal((await call('/api/keys',body,undefined,undefined,{...owner,mcp:true})).status,401,'an app the owner approved')
  }
  const own = body => call('/api/keys',body,undefined,undefined,owner)
  assert.deepEqual((await json(own())).keys.map(one => one.name),['Weekly check'])
  assert.equal((await json(own({action:'create',name:'Translations',power:'all'}))).keys[0].person,owner.person)
  assert.deepEqual((await json(own({action:'end',id}))).keys.map(one => one.name),['Translations'])
})

test('a key needs a name of its own and one of the two powers', async t => {
  const {ask, create} = site(t)
  await create('Revisión')
  const taken = await ask({action:'create',name:' Revisio\u0301n ',power:'all'})
  assert.deepEqual([taken.status,(await taken.json()).code],[409,'keyName'])
  for (const wrong of [{name:''},{name:'  '},{name:'a'.repeat(81)},{name:'Two\nlines'},{name:'Weekly\u200bcheck'},{name:'\u202eWeekly'},{name:7},{},{name:'x',power:'publish'},{name:'x',power:undefined}]) {
    assert.equal((await ask({action:'create',power:'all',...wrong})).status,400,JSON.stringify(wrong))
  }
  assert.equal((await (await ask({action:'create',name:'  ',power:'all'})).json()).code,'badKeyName')
  for (const wrong of [{},{action:'list'},{action:'end'}]) assert.equal((await ask(wrong)).status,400)
  assert.equal((await (await ask()).json()).keys.length,1)
})

test('a key for sources reports a changed source and can do nothing else', async t => {
  const all = site(t)
  const {env, json, publish, create, as, upload, call} = all
  const {read} = agentOf(all)
  await publish(await read('save_draft',{...refund,reason,relies:[{source:'ferry:src/fares.js',revision:'a1'}]}))
  const {key} = await create('GitHub source check','sources')
  const keyed = agentOf(all, key)
  assert.deepEqual((await json(as(key,'tools/list'))).result.tools.map(tool => tool.name),['list_sources','record_source'])
  assert.equal((await keyed.read('list_sources'))[0].source,'ferry:src/fares.js')
  // It learns nothing about people, their reasons or what is not published.
  const [live] = await read('list_drafts')
  await read('save_draft',{...refund,title:'Secret title',id:live.id,version:live.version,reason})
  await read('save_draft',{...refund,title:'Secret guide',reason,relies:[{source:'ferry:src/fares.js',revision:'a1'}]})
  const guide = {id:live.id,slug:live.slug,title:refund.title}
  assert.deepEqual(await keyed.read('list_sources'),[{source:'ferry:src/fares.js',revision:'a1',guides:[{...guide,revision:'a1'}]}])
  const change = {source:'ferry:src/fares.js',revision:'a2',reason}
  assert.deepEqual(await keyed.read('record_source',change),{source:change.source,revision:'a2',recorded:true,guides:[guide]})
  assert.deepEqual(await keyed.read('record_source',change),{source:change.source,revision:'a2',recorded:false,guides:[guide]})
  const [{sourceChanges:[{person,agent}]}] = await read('list_due')
  assert.deepEqual([person,agent],['agent-key','GitHub source check'])
  const {result:{tools}} = await json(as(env.AGENT_TOKEN,'tools/list'))
  assert.equal(tools.length,9)
  for (const {name} of tools.filter(tool => !/_sources?$/.test(tool.name))) {
    assert.equal(await keyed.refused(name,name === 'save_draft' ? {...refund,reason} : {}),
      'This key can only report changed sources, with list_sources and record_source.',name)
  }
  assert.equal((await read('list_drafts')).length,2)
  assert.equal((await upload(picture(1),key)).status,403)
  assert.equal((await call('/api/pictures',undefined,key)).status,403)
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS kept FROM pictures').first()).kept,0)
  // A power this version does not know gets the smaller set.
  await env.DB.prepare("UPDATE keys SET power='other'").run()
  assert.equal((await json(as(key,'tools/list'))).result.tools.length,2)
  assert.equal((await upload(picture(1),key)).status,403)
})

test('history and pictures name the key, also after it has ended, and one limit counts every key', async t => {
  const all = site(t)
  const {env, call, json, create, end, upload} = all
  const {id,key} = await create('Weekly check')
  const draft = await agentOf(all, key).read('save_draft',{...refund,reason})
  assert.equal((await upload(picture(0),key)).status,200)
  await end(id)
  const {history:[{person,agent}]} = await json(call('/api/manage?history='+draft.id,undefined,env.EDITOR_TOKEN))
  assert.deepEqual([person,agent],['agent-key','Weekly check'])
  const listed = async () => (await json(call('/api/pictures',undefined,env.EDITOR_TOKEN))).pictures
  const [{person:by,agent:job}] = await listed()
  assert.deepEqual([by,job],['agent-key','Weekly check'])

  const next = await create('Screenshots')
  for (let n = 1; n < 50; n++) assert.equal((await upload(picture(n),n % 2 ? next.key : env.AGENT_TOKEN)).status,200)
  for (const token of [next.key,env.AGENT_TOKEN,(await create('One more')).key]) assert.equal((await upload(picture(50),token)).status,429)
  assert.equal((await upload(picture(50),env.EDITOR_TOKEN)).status,200)
  assert.equal((await listed()).filter(one => one.person === 'agent-key' && !one.agent).length,24,'AGENT_TOKEN has no name')
})

test('a key works without AGENT_TOKEN, and its last use is written at most once an hour', async t => {
  const {env, json, ask, create, as} = site(t)
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date,'now',() => now)
  const {key} = await create('Weekly check')
  delete env.AGENT_TOKEN
  const used = async () => (await json(ask())).keys[0].used
  const start = now
  assert.equal((await as(key,'ping')).status,200)
  assert.equal(await used(),start)
  now += 3599999
  assert.equal((await as(key,'ping')).status,200)
  assert.equal(await used(),start)
  now += 1
  assert.equal((await as(key,'ping')).status,200)
  assert.equal(await used(),now)
})

test('a named key set as AGENT_TOKEN keeps its own power and gets no other', async t => {
  const {env, json, create, end, as, upload} = site(t)
  const {id,key} = await create('GitHub source check','sources')
  for (const token of [key,' '+key]) {
    env.AGENT_TOKEN = token
    assert.equal((await json(as(key,'tools/list'))).result.tools.length,2)
    assert.equal((await upload(picture(1),key)).status,403)
  }
  env.AGENT_TOKEN = key
  await end(id)
  assert.equal((await as(key,'tools/list')).status,401)
  assert.equal((await upload(picture(1),key)).status,401)
  env.AGENT_TOKEN = 'keeper_'+'a'.repeat(32)
  assert.equal((await as(env.AGENT_TOKEN,'tools/list')).status,401)
})

test('a database from before named keys gets its new column and keeps its pictures', async t => {
  const {env, call, json, create, upload} = site(t)
  // The table as the release before this one creates it, with a picture in it.
  await env.DB.prepare('CREATE TABLE pictures (name TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, person TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY(name,part))').run()
  const before = env.DB.prepare('INSERT INTO pictures(name,part,data,person,time) VALUES(?,0,?,?,?)')
  await before.bind('a'.repeat(32)+'.png','','agent-key',1).run()
  const {key} = await create('Screenshots')
  assert.equal((await upload(picture(1),key)).status,200)
  // That release still writes after a rollback.
  await before.bind('b'.repeat(32)+'.png','','agent-key',2).run()
  const {pictures} = await json(call('/api/pictures',undefined,env.EDITOR_TOKEN))
  assert.deepEqual(pictures.map(one => one.agent),['Screenshots',undefined,undefined])
})

test('Studio and the API share one count and one limit for the name of a key', async t => {
  const {ask} = site(t)
  const read = file => readFile(new URL('../'+file,import.meta.url),'utf8')
  // Neither has a rule or a number of its own.
  for (const file of ['src/keys.js','public/studio.js']) {
    const source = await read(file)
    assert.match(source,/import \{jobName, longestJobName\} from '[./a-z]*\/job\.js'/,file)
    assert.doesNotMatch(source,/\.normalize\(\)/,file)
  }
  const {jobName,longestJobName} = await import('../public/job.js')
  assert.doesNotMatch((await read('public/studio.html')).match(/<input id="jobName"[^>]*>/)[0],/\d/)
  assert.doesNotMatch(await read('src/keys.js'),/length ?> ?\d/)
  for (const said of copy.badKeyName) assert(said.includes(' '+longestJobName+' '),said)
  // Padded and with each accent apart, a name of the longest length is taken and one letter more is not.
  for (const [length,status] of [[longestJobName,200],[longestJobName+1,400]]) {
    const name = '  '+'e\u0301'.repeat(length)+' '
    assert.equal(jobName(name).length,length)
    assert.equal((await ask({action:'create',name,power:'all'})).status,status)
  }
})

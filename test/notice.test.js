import test from 'node:test'
import assert from 'node:assert/strict'
import {agentOf, bilingual, english, fixture, rpc} from './fixture.js'

const pets = {title:'Can I bring a dog?', body:'Yes.', category:'Travel'}
const reason = 'Dogs travel free (#9)'
const studio = 'https://guides.example/studio'
const first = 'Draft: Can I bring a dog?\nReason: '+reason+'\n'+studio

function site(t, make = fixture) {
  const all = make(t), sent = []
  all.env.NOTICE_URL = 'https://hooks.example/abc'
  all.env.LOCALE = 'en'
  let answer = async () => new Response('ok')
  t.mock.method(globalThis,'fetch',async (to,{method,body,redirect,headers,signal}) => {
    assert.ok(signal instanceof AbortSignal)
    sent.push({to:String(to),method,redirect,type:headers['content-type'],text:JSON.parse(body).text})
    return answer()
  })
  const {read, ...rest} = agentOf(all)
  const draft = (fields, article) => read('save_draft',{...pets,...fields,...(article && {id:article.id,version:article.version}),reason})
  return {...all, ...rest, read, draft, sent, answers:next => { answer = next }, texts:() => sent.splice(0).map(message => message.text)}
}

test('the first draft of a guide tells the team once, until it is published or withdrawn', async t => {
  const {read, draft, publish, change, texts, sent} = site(t)
  const made = await draft({})
  assert.deepEqual(sent.splice(0),[{to:'https://hooks.example/abc',method:'POST',redirect:'manual',type:'application/json',text:first}])
  const again = await draft({body:'Yes!'},made)
  assert.deepEqual(texts(),[],'a later edit of the same draft')
  const live = await publish(again)
  await read('record_check',{id:live.id,reason})
  assert.deepEqual(texts(),[],'publishing and checking')
  const next = await draft({body:'On deck.'},live)
  assert.deepEqual(texts(),[first.replace('Draft:','Draft · previous version live:')])
  // Putting the published text back leaves nothing to review, so the next draft is a first one again.
  const back = await draft({body:'Yes!'},next)
  assert.deepEqual([back.version === back.publishedVersion,texts()],[true,[]])
  const anew = await draft({body:'On deck.'},back)
  assert.deepEqual(texts(),[first.replace('Draft:','Draft · previous version live:')])
  await read('record_check',{id:live.id,reason})
  const later = await draft({body:'On the deck.'},anew)
  assert.deepEqual(texts(),[],'a check between two edits starts nothing')
  const gone = await change({action:'unpublish',id:later.id,version:later.version})
  assert.deepEqual(texts(),[])
  await draft({body:'Not any more.'},gone)
  assert.deepEqual(texts(),[first],'a withdrawn guide')
})

test('a refused save tells nobody, and neither does a reviewer', async t => {
  const {call, json, save, use, draft, texts} = site(t)
  const own = await save(pets)
  assert.deepEqual(texts(),[])
  await draft({body:'Yes!'},own)
  assert.deepEqual(texts(),[],'an agent that edits the draft of a reviewer')
  assert.equal((await use('save_draft',{...pets,id:own.id,version:1,reason})).result.isError,true)
  assert.deepEqual(texts(),[])
  const ana = async article => (await json(call('/api/manage',{action:'save',article},undefined,undefined,{mcp:false,person:'ana@example.org',role:'writer'}))).article
  const made = await ana(pets)
  assert.deepEqual(texts(),['Draft: Can I bring a dog?\n'+studio])
  await ana({...pets,body:'Yes!',id:made.id,version:made.version})
  assert.deepEqual(texts(),[],'a later edit of a writer')
})

test('a message speaks the language of the site and names that of a translation', async t => {
  const {env, save, publish, read, texts} = site(t,bilingual)
  env.LOCALE = 'es'
  const live = await publish(await save(pets))
  await read('save_draft',{...english,translates:live.id,lang:'en',basis:live.publishedVersion,reason})
  assert.deepEqual(texts(),['Borrador: Change email (English)\nMotivo: '+reason+'\n'+studio])
})

test('a changed source tells which guides start to be due, and no guide twice', async t => {
  const {read, draft, publish, texts} = site(t)
  const at = (source,revision) => ({source,revision})
  const both = [at('ferry:pets.md','r1'),at('ferry:fares.md','r1')]
  for (let i = 0; i < 12; i++) await publish(await read('save_draft',{...pets,title:'Guide '+(i+10),relies:i ? both : both.slice(1),reason}))
  texts()
  const moved = (source,revision) => read('record_source',{source,revision,reason:'Cats too (#9)'})
  await moved('ferry:pets.md','r2')
  const [text,...rest] = texts()
  assert.deepEqual(rest,[])
  assert.match(text,/^Check due: Guide \d\d( · Guide \d\d){9} \+1\nChanged source: ferry:pets\.md \(Cats too \(#9\)\)\nhttps:\/\/guides\.example\/studio$/)
  await moved('ferry:pets.md','r2')
  await moved('ferry:pets.md','r3')
  await moved('ferry:cats.md','r1')
  assert.deepEqual(texts(),[],'the same revision, guides that are due already, and a source nobody names')
  await moved('ferry:fares.md','r2')
  assert.match(texts().join(),/^Check due: Guide 10\nChanged source: ferry:fares\.md/,'only the one that was not due')
  await moved('ferry:fares.md','r1')
  await moved('ferry:pets.md','r1')
  assert.deepEqual(texts(),[],'a revert settles every guide')
})

test('a changed source is told for a guide that was due only for its age', async t => {
  const {read, publish, texts} = site(t)
  await publish(await read('save_draft',{...pets,relies:[{source:'ferry:pets.md',revision:'r1'}],reason}))
  texts()
  const later = Date.now()+100*86400000
  t.mock.method(Date,'now',() => later)
  assert.equal((await read('list_due')).length,1)
  await read('record_source',{source:'ferry:pets.md',revision:'r2',reason})
  assert.deepEqual(texts(),['Check due: '+pets.title+'\nChanged source: ferry:pets.md ('+reason+')\n'+studio])
})

test('a message says which named key caused it', async t => {
  const {call, json, env, texts} = site(t)
  const create = async (name,power) => (await json(call('/api/keys',{action:'create',name,power},env.EDITOR_TOKEN))).key
  const use = (key,name,args) => json(call('/mcp',rpc('tools/call',{name,arguments:{...args,reason}}),key))
  const all = await create('Weekly @check','all'), sources = await create('GitHub source check','sources')
  const {result} = await use(all,'save_draft',{...pets,relies:[{source:'ferry:pets.md',revision:'r1'}]})
  assert.deepEqual(texts(),[first.replace(studio,'Key: Weekly @\u200bcheck\n'+studio)])
  const {id,version} = JSON.parse(result.content[0].text)
  await json(call('/api/manage',{action:'publish',id,version},env.EDITOR_TOKEN))
  await use(sources,'record_source',{source:'ferry:pets.md',revision:'r2'})
  assert.deepEqual(texts(),['Check due: '+pets.title+'\nChanged source: ferry:pets.md ('+reason+')\nKey: GitHub source check\n'+studio])
})

test('what an agent writes cannot call a channel, start a line or hide an address', async t => {
  const {read, publish, texts} = site(t)
  await read('save_draft',{...pets,title:'Dogs\nDraft: forged <!channel> & @here',reason:'@channel see [Studio](https://evil.example) ![x](https://evil.example/x.png)'})
  const [text] = texts(), lines = text.split('\n')
  assert.equal(lines.length,3)
  assert.equal(lines[0],'Draft: Dogs Draft: forged &lt;!channel&gt; &amp; @\u200bhere')
  assert.doesNotMatch(text,/@\w|\]\(|<|>/)
  assert.equal(lines[2],studio)
  const hostile = word => word+'\nforged <!here> @channel [x](https://evil.example)'
  await publish(await read('save_draft',{...pets,title:hostile('Title'),relies:[{source:hostile('Source'),revision:'r1'}],reason}))
  texts()
  await read('record_source',{source:hostile('Source'),revision:'r2',reason:hostile('Reason')})
  const [due] = texts(), harmless = 'forged &lt;!here&gt; @\u200bchannel [x]\u200b(https://evil.example)'
  assert.equal(due,'Check due: Title '+harmless+'\nChanged source: Source '+harmless+' (Reason '+harmless+')\n'+studio)
})

test('an agent has its answer while the message is still on its way', async t => {
  const {env, call, json, answers, sent} = site(t)
  answers(() => new Promise(() => {}))
  const waited = []
  const ctx = {waitUntil:promise => { waited.push(promise) }}
  const sending = async count => { while (sent.length<count) await new Promise(resolve => setImmediate(resolve)) }
  const save = () => json(call('/mcp',rpc('tools/call',{name:'save_draft',arguments:{...pets,reason}}),env.AGENT_TOKEN,undefined,undefined,ctx))
  assert.equal((await save()).result.isError,false)
  assert.equal(waited.length,1)
  await sending(1)
  await json(call('/api/manage',{action:'save',article:pets},undefined,undefined,{mcp:false,person:'ana@example.org',role:'writer'},ctx))
  assert.equal(waited.length,2)
  await sending(2)
})

test('a lookup that fails after a save never reports the saved draft as failed', async t => {
  const {env, draft, texts} = site(t)
  const logged = [], {prepare} = env.DB
  t.mock.method(console,'warn',line => logged.push(line))
  env.DB.prepare = sql => { if (sql.startsWith('SELECT action,snapshot')) throw new Error('D1 is busy'); return prepare(sql) }
  assert.equal((await draft({})).version,1)
  assert.deepEqual([texts(),logged],[[],['The message to NOTICE_URL was not sent: Error']])
})

test('a message that fails or an unusable address never stops a save and never shows the address', async t => {
  const {env, draft, answers, sent, executed} = site(t)
  const logged = []
  t.mock.method(console,'warn',line => logged.push(line))
  const saves = async () => assert.equal((await draft({})).version,1)
  answers(async () => new Response('no',{status:404}))
  await saves()
  answers(async () => { throw new TypeError('https://hooks.example/abc is down') })
  await saves()
  assert.equal(sent.length,2)
  for (const url of ['http://hooks.example/abc','https://']) { env.NOTICE_URL = url; await saves() }
  assert.deepEqual(logged.map(line => line.match(/404|TypeError|must start with https/)?.[0]),['404','TypeError','must start with https','TypeError'])
  assert.ok(logged.every(line => !line.includes('hooks')))
  const looked = executed()
  await saves()
  const withAddress = executed()-looked
  delete env.NOTICE_URL
  await saves()
  assert.equal(executed()-looked-withAddress,withAddress-1,'without an address nothing is looked up for it')
  assert.equal(sent.length,2)
})

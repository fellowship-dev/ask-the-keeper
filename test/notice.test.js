import test from 'node:test'
import assert from 'node:assert/strict'
import {agentOf, fixture} from './fixture.js'

const pets = {title:'Can I bring <my> dog?', body:'Yes.', category:'Travel'}
const reason = 'Dogs & cats <!channel> travel free'
const studio = 'https://guides.example/studio'

function site(t, url = 'https://hooks.example/abc') {
  const all = fixture(t), sent = []
  all.env.NOTICE_URL = url
  all.env.LOCALE = 'en'
  let answer = async () => new Response('ok')
  t.mock.method(globalThis,'fetch',async (to,{method,body,redirect}) => {
    sent.push({to:String(to),method,redirect,text:JSON.parse(body).text})
    return answer()
  })
  return {...all, ...agentOf(all), sent, answers:next => { answer = next }, texts:() => sent.splice(0).map(message => message.text)}
}

test('the first draft of a guide tells the team once, until it is published again', async t => {
  const {read, publish, texts, sent} = site(t)
  const draft = await read('save_draft',{...pets,reason})
  assert.deepEqual(sent[0],{to:'https://hooks.example/abc',method:'POST',redirect:'manual',
    text:'Draft: Can I bring &lt;my&gt; dog?\nReason: Dogs &amp; cats &lt;!channel&gt; travel free\n'+studio})
  assert.equal(texts().length,1)
  const again = await read('save_draft',{...pets,body:'Yes!',id:draft.id,version:draft.version,reason})
  assert.deepEqual(texts(),[],'a later edit of the same draft')
  const live = await publish(again)
  assert.deepEqual(texts(),[],'publishing')
  const next = await read('save_draft',{...pets,body:'On deck.',id:live.id,version:live.version,reason})
  assert.match(texts().join(),/^Draft · previous version live: Can I bring/)
  await read('save_draft',{...pets,body:'On the deck.',id:live.id,version:next.version,reason})
  assert.deepEqual(texts(),[])
})

test('a writer in Studio tells the reviewers, a reviewer tells nobody', async t => {
  const {call, json, save, texts} = site(t)
  await save(pets)
  assert.deepEqual(texts(),[])
  await json(call('/api/manage',{action:'save',article:pets},undefined,undefined,{mcp:false,person:'ana@example.org',role:'writer'}))
  assert.deepEqual(texts(),['Draft: Can I bring &lt;my&gt; dog?\n'+studio])
})

test('a changed source tells which guides it made due, and a repeated or unused one nothing', async t => {
  const {read, publish, texts} = site(t)
  const relies = [{source:'ferry:pets.md',revision:'r1'}]
  for (let i = 0; i < 12; i++) await publish(await read('save_draft',{...pets,title:'Guide '+(i+10),relies,reason}))
  texts()
  const moved = revision => read('record_source',{source:'ferry:pets.md',revision,reason:'Cats too (#9)'})
  await moved('r2')
  const [text,...rest] = texts()
  assert.deepEqual(rest,[])
  assert.match(text,/^Check due: Guide \d\d( · Guide \d\d){9} \+2\nChanged since this guide was last confirmed: ferry:pets\.md \(Cats too \(#9\)\)\n/)
  await moved('r2')
  await read('record_source',{source:'ferry:cats.md',revision:'r1',reason})
  await moved('r1')
  assert.deepEqual(texts(),[],'the same revision, a source nobody names, and a revert that settles every guide')
})

test('a message that fails or an unusable address never stops a save and never shows the address', async t => {
  const {env, read, answers, sent} = site(t)
  const logged = []
  t.mock.method(console,'warn',line => logged.push(line))
  const saves = async () => assert.equal((await read('save_draft',{...pets,reason})).version,1)
  answers(async () => new Response('no',{status:404}))
  await saves()
  answers(async () => { throw new TypeError('https://hooks.example/abc is down') })
  await saves()
  assert.equal(sent.length,2)
  for (const url of ['http://hooks.example/abc','not an address']) { env.NOTICE_URL = url; await saves() }
  delete env.NOTICE_URL
  await saves()
  assert.equal(sent.length,2)
  assert.equal(logged.length,3)
  assert.ok(logged.every(line => !line.includes('hooks')))
})

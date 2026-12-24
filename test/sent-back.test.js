import test from 'node:test'
import assert from 'node:assert/strict'
import {agentOf, bilingual, english, fixture, rpc} from './fixture.js'
import * as frozen from './frozen/store-bfec417.js'

const refund = {title:'How do I get a refund?', body:'Ask within 7 days.', category:'Tickets'}
const reason = 'The desk closes at six, not at eight.'
const ana = {mcp:false,person:'ana@example.org',role:'reviewer'}
const at = (source, revision) => ({source, revision})

function site(t, make = fixture) {
  const all = make(t), agent = agentOf(all)
  const as = (access, body) => all.call('/api/manage',body,undefined,undefined,access)
  const send = ({id,version}, more = {}, access = ana) => as(access,{action:'sendBack',id,version,reason,...more})
  const sendBack = async (article, more) => (await all.json(send(article,more))).article
  const refusal = async (status, response) => {
    const got = await response
    assert.equal(got.status,status)
    return (await got.json()).error
  }
  const draft = (fields = {}, article, relies) => agent.read('save_draft',{...refund,...fields,
    ...(article && {id:article.id,version:article.version}),...(relies && {relies}),reason:'Refunds take 14 days (#9)'})
  const find = async id => (await agent.read('list_drafts')).find(a => a.id === id)
  const trail = async id => (await all.json(all.call('/api/manage?history='+id,undefined,all.env.EDITOR_TOKEN))).history
  const rows = async table => (await all.env.DB.prepare('SELECT * FROM '+table).all()).results
  // Runs `other` when the next change has read all it needs and is about to write.
  const between = other => {
    const {batch} = all.env.DB
    all.env.DB.batch = async statements => {
      all.env.DB.batch = batch
      await other()
      return batch(statements)
    }
  }
  return {...all, ...agent, as, send, sendBack, refusal, draft, find, trail, rows, between}
}
const text = ({title,body,category,product,keywords,slug,basis}) => ({title,body,category,product,keywords,slug,basis})

test('a draft sent back keeps its text and its sources, and readers see no change', async t => {
  const {draft, publish, sendBack, find, trail, catalog, read} = site(t)
  const live = await publish(await draft({},null,[at('ferry:fares.js','a1')]))
  await read('record_source',{...at('ferry:fares.js','b2'),reason:'14 days'})
  const waiting = await draft({body:'Ask within 14 days.'},live,[at('ferry:fares.js','b2'),at('ferry:desk.md','d1')])
  assert.equal(waiting.sourceChanges[0].draftWaiting,true)
  assert.equal('sentBack' in waiting,false)
  const before = await catalog(), entries = await trail(live.id)
  const back = await sendBack(waiting)
  assert.deepEqual(await catalog(),before)
  assert.deepEqual(text(back),text(waiting))
  assert.deepEqual([back.version,back.publishedVersion,back.updated],[waiting.version+1,live.publishedVersion,waiting.updated])
  assert.deepEqual(back.relies,waiting.relies)
  assert.deepEqual({...back.sentBack,time:0},{person:'ana@example.org',reason,time:0})
  // An agent finds its own draft by the sources it gave.
  assert.deepEqual(back.change,waiting.change)
  // The guide is still due. No draft only needs a reviewer now.
  assert.deepEqual([back.due,back.sourceChanges[0].draftWaiting],[true,false])
  assert.deepEqual(await find(live.id),back)
  assert.deepEqual((await read('list_due'))[0].sentBack,back.sentBack)
  // An action an older Studio has no word for would keep it from opening the guide.
  const [entry,...earlier] = await trail(live.id)
  assert.deepEqual(earlier,entries)
  assert.deepEqual({...entry,time:0},{version:back.version,action:'save',person:'ana@example.org',agent:null,reason,sources:[],time:0,kept:false,sentBack:true})
  // The sources of the draft go live with it.
  assert.deepEqual((await publish(back)).relies,[at('ferry:desk.md','d1'),at('ferry:fares.js','b2')])
})

test('a draft older than its history is sent back like any other', async t => {
  const {env, draft, sendBack, find, trail} = site(t)
  const made = await draft()
  await env.DB.prepare('DELETE FROM history').run()
  const back = await sendBack(await find(made.id))
  assert.deepEqual([back.change,back.sentBack.reason],[null,reason])
  assert.deepEqual((await trail(made.id)).map(entry => [entry.version,entry.sentBack]),[[2,true]])
})

test('only a reviewer in Studio can send a draft back', async t => {
  const {env, json, call, draft, send, refusal, use, find, as, trail} = site(t)
  const waiting = await draft(), body = {action:'sendBack',id:waiting.id,version:waiting.version,reason}
  assert.match(await refusal(403,send(waiting,{},{...ana,role:'writer'})),/^Only a reviewer can/)
  assert.equal((await call('/api/manage',body)).status,401)
  assert.equal((await call('/api/manage',body,env.AGENT_TOKEN)).status,401)
  const made = async power => (await json(call('/api/keys',{action:'create',name:power,power},env.EDITOR_TOKEN))).key
  for (const key of [await made('all'),await made('sources')]) {
    assert.ok(key)
    assert.equal((await call('/api/manage',body,key)).status,401)
    assert.ok((await json(call('/mcp',rpc('tools/call',{name:'send_back',arguments:body}),key))).error)
  }
  // An agent connected by a reviewer has no tool for it, and its access does not open the route.
  const connected = {...ana,mcp:true,agent:'Ferry Desk'}
  assert.equal((await as(connected,body)).status,401)
  const tools = (await json(call('/mcp',rpc('tools/list'),undefined,undefined,connected))).result.tools
  assert.deepEqual(tools.filter(tool => /send|return|refuse/.test(tool.name)),[])
  for (const name of ['sendBack','send_back']) assert.ok((await use(name,{id:waiting.id,version:waiting.version,reason},connected)).error)
  assert.ok((await use('save_draft',{...refund,id:waiting.id,version:waiting.version,reason,action:'sendBack'})).error)
  assert.deepEqual(await find(waiting.id),waiting)
  assert.equal((await trail(waiting.id)).length,1)
  assert.equal((await send(waiting)).status,200)
})

test('a key for sources learns nothing of who sent a draft back or why', async t => {
  const {env, json, call, draft, publish, sendBack} = site(t)
  const live = await publish(await draft({},null,[at('ferry:fares.js','a1')]))
  await sendBack(await draft({body:'Ask within 14 days.'},live))
  const {key} = await json(call('/api/keys',{action:'create',name:'job',power:'sources'},env.EDITOR_TOKEN))
  const answer = async (name, args = {}) => JSON.stringify(await json(call('/mcp',rpc('tools/call',{name,arguments:args}),key)))
  for (const said of [await answer('list_sources'),await answer('record_source',{...at('ferry:fares.js','b2'),reason:'14 days'}),await answer('list_drafts')]) {
    assert.doesNotMatch(said,/ana@example|sentBack|desk closes/)
  }
})

test('a reason of 1 to 300 characters is required, and a refused call changes nothing', async t => {
  const {draft, publish, send, sendBack, refusal, find, rows} = site(t)
  const waiting = await draft()
  for (const wrong of ['','  ','x'.repeat(301),undefined,7]) assert.match(await refusal(400,send(waiting,{reason:wrong})),/reason/)
  assert.match(await refusal(400,send({id:waiting.id})),/ID and version/)
  await refusal(409,send({...waiting,version:9}))
  await refusal(409,send({id:'nobody',version:1}))
  assert.deepEqual([await find(waiting.id),await rows('returned')],[waiting,[]])
  assert.equal((await sendBack(waiting,{reason:'  '+'x'.repeat(290)})).sentBack.reason,'x'.repeat(290))
  // With nothing waiting there is nothing to send back.
  const live = await publish(await find(waiting.id))
  assert.match(await refusal(409,send(live)),/Only a draft that waits/)
  assert.deepEqual(await find(live.id),live)
})

test('a save or a publish made from the version before the refusal is refused', async t => {
  const {draft, sendBack, refusal, refused, manage, find} = site(t)
  const waiting = await draft(), back = await sendBack(waiting)
  assert.match(await refused('save_draft',{...refund,body:'Late.',id:waiting.id,version:waiting.version,reason}),/The article changed/)
  for (const action of ['publish','delete']) await refusal(409,manage({action,id:waiting.id,version:waiting.version}))
  assert.deepEqual(await find(back.id),back)
})

test('of a refusal and a save or a publish at once, one wins whole', async t => {
  const {draft, publish, save, send, sendBack, refusal, manage, find, trail, rows, between} = site(t)
  // The other change arrives first: the refusal marks nothing, not even at the number it would have had.
  for (const first of [article => save({...article,body:'Ask at the desk.'}),publish]) {
    const waiting = await draft()
    let won
    between(async () => { won = await first(waiting) })
    await refusal(409,send(waiting))
    assert.deepEqual(await find(waiting.id),won)
    assert.equal('sentBack' in won,false)
    assert.equal((await trail(waiting.id)).length,2)
    assert.deepEqual((await rows('returned')).filter(row => row.article === waiting.id),[])
  }
  // The refusal arrives first.
  for (const late of [({id,version}) => manage({action:'publish',id,version}),article => manage({action:'save',article:{...article,body:'Late.'}})]) {
    const waiting = await draft()
    let back
    between(async () => { back = await sendBack(waiting) })
    await refusal(409,late(waiting))
    assert.deepEqual(await find(waiting.id),back)
    assert.equal(back.sentBack.reason,reason)
  }
  // Of two reviewers who read the same version the first one's reason stands.
  const waiting = await draft()
  let back
  between(async () => { back = await sendBack(waiting) })
  await refusal(409,send(waiting,{reason:'Another reason.'}))
  assert.deepEqual([await find(waiting.id),(await trail(waiting.id)).length],[back,2])
})

test('a second refusal replaces the reason, and history keeps both', async t => {
  const {draft, sendBack, find, trail, publish} = site(t)
  const first = await sendBack(await draft(),{reason:'Wrong.'})
  const second = await sendBack(first)
  assert.deepEqual([second.version,second.sentBack.reason,second.change],[first.version+1,reason,first.change])
  assert.deepEqual(await find(first.id),second)
  assert.deepEqual((await trail(first.id)).map(entry => [entry.reason,!!entry.sentBack]),[[reason,true],['Wrong.',true],['Refunds take 14 days (#9)',false]])
  assert.equal((await publish(second)).sentBack,undefined)
})

test('history keeps marking every refusal, and no other save with a reason', async t => {
  const {draft, sendBack, find, trail, publish} = site(t)
  const back = await sendBack(await draft())
  const corrected = await draft({body:'Ask before six.'},back)
  assert.equal('sentBack' in corrected,false)
  const again = await sendBack(corrected,{reason:'Say where the desk is.'})
  assert.equal(again.sentBack.reason,'Say where the desk is.')
  assert.deepEqual((await trail(back.id)).map(entry => entry.reason),['Say where the desk is.','Refunds take 14 days (#9)',reason,'Refunds take 14 days (#9)'])
  await publish(await draft({body:'Ask at the pier before six.'},again))
  assert.equal((await find(back.id)).sentBack,undefined)
  assert.deepEqual((await trail(back.id)).map(entry => [entry.version,!!entry.sentBack]),[[6,false],[5,false],[4,true],[3,false],[2,true],[1,false]])
  const both = site(t,bilingual)
  const original = await both.publish(await both.save({title:'Cambiar correo',body:'Abre tu cuenta.'}))
  const live = await both.publish((await both.json(both.translate(original))).article)
  await both.publish(await both.save({...original,body:'Abre  tu cuenta.'}))
  await both.change({action:'match',id:live.id,version:live.version,reason:'Only a space'})
  assert.deepEqual((await both.trail(live.id)).map(entry => [entry.action,entry.reason,'sentBack' in entry]),
    [['publish','Only a space',false],['save','Only a space',false],['publish',null,false],['save',null,false]])
})

test('an agent cannot save the refused text again, a person can', async t => {
  const {env, json, call, draft, sendBack, refused, find, rows, save, read, publish, between} = site(t)
  const live = await publish(await draft({},null,[at('ferry:fares.js','a1')]))
  const back = await sendBack(await draft({body:'Ask within 14 days.'},live,[at('ferry:fares.js','a1')]))
  const {title,body,category,keywords} = back
  const same = {title,body:' '+body,category,keywords,id:back.id,version:back.version,reason:'Again'}
  const before = [await rows('answers'),await rows('history'),await rows('relies'),await rows('revisions')]
  const connected = {...ana,mcp:true,agent:'Ferry Desk'}
  const {key} = await json(call('/api/keys',{action:'create',name:'job',power:'all'},env.EDITOR_TOKEN))
  const answers = [await refused('save_draft',same),await refused('save_draft',{...same,relies:[at('ferry:desk.md','d1')]}),
    await refused('save_draft',same,connected),
    (await json(call('/mcp',rpc('tools/call',{name:'save_draft',arguments:same}),key))).result.content[0].text]
  for (const said of answers) assert.ok(said.startsWith('A reviewer sent this draft back: '+reason),said)
  assert.deepEqual([await rows('answers'),await rows('history'),await rows('relies'),await rows('revisions')],before)
  // A refusal that lands while an agent saves the text it was about wins, and the same text is refused after it too.
  const other = await draft({title:'Can I bring a dog?'})
  let answered
  between(async () => { answered = await sendBack(other) })
  const again = {...refund,title:'Can I bring a dog?',id:other.id,reason:'Again'}
  assert.match(await refused('save_draft',{...again,version:other.version}),/The article changed/)
  assert.deepEqual(await find(other.id),answered)
  assert.match(await refused('save_draft',{...again,version:answered.version}),/sent this draft back/)
  // One changed word is an answer, and so is a person's decision to let the text wait again.
  assert.equal((await read('save_draft',{...again,version:answered.version,body:'Ask.'})).sentBack,undefined)
  const kept = await save(back)
  assert.deepEqual([kept.sentBack,kept.body,kept.version],[undefined,back.body,back.version+1])
  // Once nothing is refused, the same text is an ordinary save.
  assert.equal((await read('save_draft',{...same,version:kept.version})).version,kept.version+1)
})

test('a refused translation with the same words is accepted when it follows a newer original', async t => {
  const {save, publish, translate, json, sendBack, find, read, refused} = site(t,bilingual)
  const original = await publish(await save({title:'Cambiar correo',body:'Abre tu cuenta.'}))
  const back = await sendBack((await json(translate(original))).article)
  const same = {...english,id:back.id,version:back.version,lang:'en',reason:'Again'}
  await refused('save_draft',same)
  assert.match(await refused('save_draft',{...same,basis:original.publishedVersion}),/sent this draft back/)
  const newer = await publish(await save({...original,body:'Abre tu cuenta ahora.'}))
  const saved = await read('save_draft',{...same,basis:newer.publishedVersion})
  assert.deepEqual([saved.sentBack,saved.basis],[undefined,newer.publishedVersion])
  assert.deepEqual(await find(back.id),saved)
})

test('a save, a publish, a withdrawal and the published text each end it', async t => {
  const {draft, publish, change, save, send, sendBack, refusal, find, rows} = site(t)
  const live = await publish(await draft())
  const refused = async (article, body) => sendBack(await draft({body},article))
  const saved = await save({...await refused(live,'One.'),body:'One, by a person.'})
  assert.deepEqual([saved.sentBack,saved.version > saved.publishedVersion],[undefined,true])
  const published = await publish(await refused(saved,'Two.'))
  assert.deepEqual([published.sentBack,published.version,published.body],[undefined,published.publishedVersion,'Two.'])
  const put = await draft({body:'Two.'},await refused(published,'Three.'))
  assert.deepEqual([put.sentBack,put.version],[undefined,put.publishedVersion])
  const {id,version} = await refused(put,'Four.')
  const gone = await change({action:'unpublish',id,version})
  assert.deepEqual([gone.sentBack,gone.publishedVersion,gone.body],[undefined,null,'Four.'])
  assert.deepEqual(await find(id),{...gone})
  // A withdrawal is the reviewer's own decision, and no refusal may hide it. A draft saved after it can be answered.
  const before = await rows('returned')
  await refusal(409,send(gone))
  assert.deepEqual([await find(id),await rows('returned')],[gone,before])
  const again = await draft({body:'Five.'},gone)
  assert.equal((await sendBack(again)).sentBack.reason,reason)
})

test('deleting a draft that was sent back leaves no row of it', async t => {
  const {draft, sendBack, manage, json, rows} = site(t)
  const other = await sendBack(await draft({title:'Can I bring a dog?'}))
  const back = await sendBack(await draft({},null,[at('ferry:fares.js','a1')]))
  assert.equal(back.neverPublished,true)
  assert.equal((await json(manage({action:'delete',id:back.id,version:back.version}))).deleted,back.id)
  for (const table of ['answers','history','relies','returned']) {
    assert.deepEqual((await rows(table)).filter(row => (row.article ?? row.id) === back.id),[],table)
  }
  assert.deepEqual((await rows('returned')).map(row => [row.article,row.version]),[[other.id,other.version]])
})

test('a translation draft sent back leaves its original, its basis and its standing alone', async t => {
  const {save, publish, translate, json, sendBack, find, read, refusal, send, catalog, call} = site(t,bilingual)
  const original = await publish(await save({title:'Cambiar correo',body:'Abre tu cuenta.',category:'Perfil'}))
  const missing = await sendBack((await json(translate(original))).article,{lang:'en'})
  assert.deepEqual([missing.basis,missing.translates,missing.behind],[original.publishedVersion,original.id,false])
  assert.deepEqual((await find(original.id)).languages.en,{id:missing.id,version:missing.version,updateWaiting:false,due:false,draftWaiting:false,
    sentBack:missing.sentBack,status:'draft'})
  const live = await publish(await save({...missing,...english}))
  const newer = await publish(await save({...original,body:'Abre tu perfil.'}))
  const update = await save({...await find(live.id),body:'Open your profile.',basis:newer.publishedVersion})
  assert.deepEqual([update.behind,update.updateWaiting],[true,true])
  await refusal(409,send(update,{lang:'es'}))
  const before = await find(original.id), pages = await catalog(), english2 = await json(call('/api/public?lang=en'))
  const back = await sendBack(update,{lang:'en'})
  assert.deepEqual([back.basis,back.behind,back.updateWaiting,text(back)],[update.basis,true,false,text(update)])
  const {languages,...rest} = await find(original.id), {languages:{es}, ...same} = before
  assert.deepEqual([rest,languages.es],[same,es])
  assert.deepEqual([languages.en.status,languages.en.draftWaiting,languages.en.sentBack],['behind',false,back.sentBack])
  assert.deepEqual([await catalog(),await json(call('/api/public?lang=en'))],[pages,english2])
  // The agent that translates reads it where it looks for work.
  assert.deepEqual((await read('list_behind',{lang:'en'}))[0].translation,
    {id:back.id,version:back.version,basis:original.publishedVersion,updateWaiting:false,sentBack:back.sentBack})
  // Sending back a draft of the original leaves the translation in step.
  const edited = await save({...await find(original.id),body:'Abre tu perfil y elige.'})
  const translation = await find(back.id)
  await sendBack(edited)
  assert.deepEqual(await find(back.id),translation)
  assert.equal((await publish(back)).behind,false)
})

test('the first draft after a refusal tells the team, a second edit does not', async t => {
  const all = site(t), {env, draft, sendBack, publish, save} = all, sent = []
  env.NOTICE_URL = 'https://hooks.example/abc'
  t.mock.method(globalThis,'fetch',async (to,{body}) => { sent.push(JSON.parse(body).text); return new Response('ok') })
  const told = () => sent.splice(0).length
  const first = await draft()
  assert.equal(told(),1)
  const back = await sendBack(first)
  assert.equal(told(),0,'a reviewer who sends back')
  const corrected = await draft({body:'Ask before six.'},back)
  assert.equal(told(),1)
  const edited = await draft({body:'Ask before 18:00.'},corrected)
  assert.equal(told(),0)
  await draft({body:'Ask at the desk.'},await sendBack(edited))
  assert.equal(told(),1,'a second refusal')
  const live = await publish((await all.find(first.id)))
  const second = await sendBack(await draft({body:'Ask on board.'},live))
  assert.equal(told(),1)
  await draft({body:'Ask at the desk.'},second)
  assert.equal(told(),0,'the published text again')
  const third = await sendBack(await draft({body:'Ask the crew.'},await all.find(live.id)))
  assert.equal(told(),1)
  // A reviewer who corrects it needs no message, and the edit after that is not the first.
  await draft({body:'Ask the crew on deck.'},await save({...third,body:'Ask the captain.'}))
  assert.equal(told(),0)
})

test('an older version shows a waiting draft with the reason, and its save still counts after the upgrade', async t => {
  const {env, draft, publish, sendBack, find, rows} = site(t)
  const live = await publish(await draft())
  const kept = await sendBack(await draft({body:'Ask within 14 days.'},live))
  const other = await sendBack(await draft({title:'Can I bring a dog?'}))
  const before = await rows('answers')
  const db = await frozen.database(env.DB)
  const old = (await frozen.drafts(db,90)).find(a => a.id === kept.id)
  assert.deepEqual([old.version,old.publishedVersion,old.body,old.change.action,old.change.person,old.change.reason],
    [kept.version,kept.publishedVersion,kept.body,'save','ana@example.org',reason])
  assert.deepEqual(await rows('answers'),before)
  const by = {person:'editor-key'}
  const saved = await frozen.mutate(db,{action:'save',article:{...refund,title:'Can I bring a dog?',body:'Yes.',id:other.id,version:other.version}},by,90)
  // One left alone is still sent back, one that was saved waits.
  assert.deepEqual((await find(kept.id)).sentBack,kept.sentBack)
  const now = await find(other.id)
  assert.deepEqual([now.version,now.body,'sentBack' in now],[saved.version,'Yes.',false])
  assert.equal((await sendBack(now)).sentBack.reason,reason)
})

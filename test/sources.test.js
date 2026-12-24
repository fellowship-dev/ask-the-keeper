import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import worker from '../src/app.js'
import {mutate} from '../src/store.js'
import {agentOf, bilingual, fixture} from './fixture.js'

const day = 86400000
const fares = 'ferry:src/fares.js', desk = 'ferry:docs/desk.md'
const reason = 'Compared with the source'
const pets = {title:'Can I bring my dog?', body:'Yes, on the open deck.', category:'Travel'}
const refund = {title:'How do I get a refund?', body:'Ask within 7 days.', category:'Tickets'}
const luggage = {title:'How many bags?', body:'Two each.', category:'Travel'}
const at = (source, revision) => ({source, revision})

function site(t) {
  const all = fixture(t)
  const {read, refused, use} = agentOf(all)
  let now = Date.UTC(2026,0,1)
  t.mock.method(Date, 'now', () => ++now)
  const due = async () => (await read('list_due')).map(a => a.title)
  const studio = async id => (await all.json(all.manage())).articles.find(a => a.id === id)
  // A guide an agent wrote from its sources and a reviewer published.
  const written = async (fields, relies) => all.publish(await read('save_draft', {...fields, relies, reason}))
  const edit = async (guide, fields, relies) => read('save_draft', {title:guide.title, category:guide.category, body:guide.body,
    ...fields, id:guide.id, version:guide.version, reason, ...(relies && {relies})})
  const moved = (source, revision, why = 'Refunds now take 14 days') => read('record_source', {source, revision, reason:why})
  return {...all, read, refused, use, due, studio, written, edit, moved, wait:time => { now += time }}
}

// A repository with two files, the script to test and the help center it talks to.
async function checkout(t, {env}) {
  const run = promisify(execFile)
  const repo = await mkdtemp(join(tmpdir(),'ferry-'))
  t.after(() => rm(repo,{recursive:true,force:true}))
  const git = async (...args) => (await run('git',['-c','user.name=Ferry','-c','user.email=ferry@example.org',...args],{cwd:repo})).stdout.trim()
  const commit = async message => { await git('add','-A'); await git('commit','-qm',message) }
  await mkdir(join(repo,'src'))
  await writeFile(join(repo,'src/fares.js'),'export const days = 7\n')
  await writeFile(join(repo,'desk.md'),'Dogs travel on deck.\n')
  await git('init','-q')
  await commit('Start')
  const server = createServer(async (req,res) => {
    const {authorization, 'content-type':type} = req.headers
    const sent = Buffer.concat(await Array.fromAsync(req))
    const response = await worker.fetch(new Request('https://guides.example'+req.url,{method:req.method,...(sent.length && {body:sent}),
      headers:{...(authorization && {authorization}),...(type && {'content-type':type})}}),env)
    res.writeHead(response.status,{'content-type':'application/json'}).end(await response.text())
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => server.close())
  const script = fileURLToPath(new URL('../.agents/skills/keep-current/scripts/sources.mjs',import.meta.url))
  const connected = {...process.env,KEEPER_URL:'http://127.0.0.1:'+server.address().port,AGENT_TOKEN:env.AGENT_TOKEN}
  // From a folder inside the checkout: paths are always from its root.
  const check = async (...args) => JSON.parse((await run(process.execPath,[script,...args],{cwd:join(repo,'src'),
    env:connected})).stdout)
  return {run, repo, git, commit, script, check, connected}
}

test('a changed source makes exactly the guides that rely on it due, and history keeps every step', async t => {
  const {read, due, studio, written, edit, moved, publish, catalog, call, json, env} = site(t)
  const money = await written(refund, [at(fares,'a1'), at(desk,'d1')])
  const dog = await written(pets, [at(desk,'d1')])
  await written(luggage, undefined)
  assert.deepEqual(await due(), [])
  assert.deepEqual(money.relies, [at(desk,'d1'), at(fares,'a1')])

  const result = await moved(fares, 'a2')
  assert.deepEqual([result.source, result.revision, result.recorded], [fares, 'a2', true])
  assert.deepEqual(result.guides.map(a => a.title), [refund.title])
  assert.deepEqual(await due(), [refund.title])
  const [item] = await read('list_due')
  const {time, ...change} = item.sourceChanges[0]
  assert.equal(item.sourceChanges.length, 1)
  assert.deepEqual(change, {source:fares, follows:'a1', revision:'a2', person:'agent-key', agent:null,
    reason:'Refunds now take 14 days', draftWaiting:false})
  assert.ok(Number.isSafeInteger(time))
  assert.equal((await studio(money.id)).due, true)
  assert.equal((await studio(dog.id)).sourceChanges, undefined)

  // A draft put back to the published text takes along what it rested on. The guide stays due.
  const tried = await edit(money, {body:'Ask within 14 days.'}, [at(fares,'a2'), at(desk,'d1')])
  const back = await edit(tried, {body:refund.body})
  assert.deepEqual([back.version === back.publishedVersion, back.due, back.sourceChanges[0].draftWaiting], [true,true,false])
  assert.deepEqual(back.relies, money.relies)
  Object.assign(money, {version:back.version})

  // A saved draft keeps the guide due until a reviewer publishes, and says that it waits.
  const draft = await edit(money, {body:'Ask within 14 days.'}, [at(fares,'a2'), at(desk,'d1')])
  assert.equal((await read('list_due'))[0].sourceChanges[0].draftWaiting, true)
  assert.equal((await catalog()).articles.find(a => a.id === money.id).body, refund.body)
  const live = await publish(draft)
  assert.deepEqual([live.due, live.sourceChanges], [false, undefined])
  assert.deepEqual(live.relies, [at(desk,'d1'), at(fares,'a2')])
  assert.deepEqual(await due(), [])

  const {history} = await json(call('/api/manage?history='+money.id, undefined, env.EDITOR_TOKEN))
  const saves = history.filter(entry => entry.action === 'save').map(entry => entry.sources)
  assert.deepEqual(saves, [[fares+' @ a2', desk+' @ d1'], [], [fares+' @ a2', desk+' @ d1'], [fares+' @ a1', desk+' @ d1']])
})

test('a repeated revision, an unknown source and a revert each do what they say', async t => {
  const {read, due, written, moved} = site(t)
  await written(refund, [at(fares,'a1')])
  assert.equal((await moved(fares,'a1')).recorded, false)
  assert.deepEqual(await due(), [])
  const unknown = await moved('ferry:src/other.js','z1')
  assert.deepEqual([unknown.recorded, unknown.guides], [false, []])
  assert.deepEqual((await read('list_sources')).map(s => s.source), [fares])
  assert.equal((await moved(fares,'a2')).recorded, true)
  // The second run records nothing and still names what waits.
  const again = await moved(fares,'a2')
  assert.deepEqual([again.recorded, again.guides.length], [false, 1])
  const back = await moved(fares,'a1','Reverted')
  assert.deepEqual([back.recorded, back.guides], [true, []])
  assert.deepEqual(await due(), [])
  assert.equal((await read('list_sources'))[0].revision, 'a1')
})

test('a check settles the sources, can name them without touching the text, and only for a published original', async t => {
  const {read, due, refused, studio, save, publish, moved, written} = site(t)
  const live = await publish(await save(refund))
  const checked = await read('record_check', {id:live.id, reason, relies:[at(fares,'a1')]})
  assert.deepEqual([checked.version, checked.publishedVersion, checked.body], [live.version, live.publishedVersion, live.body])
  assert.deepEqual(checked.checked.sources, [fares+' @ a1'])
  await moved(fares,'a2')
  assert.deepEqual(await due(), [refund.title])
  // A check has to say which revision was compared. One recorded since is not settled by it.
  assert.match(await refused('record_check', {id:live.id, reason}), /A source of this guide changed\. Give relies/)
  const [{check}] = await read('list_due')
  assert.deepEqual(check, {id:live.id, relies:[at(fares,'a2')]})
  await moved(fares,'a3')
  assert.match(await refused('record_check', {...check, reason}), /ferry:src\/fares\.js is recorded at revision a3/)
  assert.deepEqual(await due(), [refund.title])
  await read('record_check', {...(await read('list_due'))[0].check, reason})
  assert.deepEqual(await due(), [])
  assert.deepEqual((await studio(live.id)).relies, [at(fares,'a3')])
  // An empty list lets go of every source.
  assert.equal((await read('record_check', {id:live.id, reason, relies:[]})).relies, undefined)
  assert.deepEqual(await read('list_sources'), [])
  const draft = await save(pets)
  assert.equal(await refused('record_check', {id:draft.id, reason, relies:[at(desk,'d1')]}), 'Only a published article can be checked.')
  assert.equal((await studio(draft.id)).relies, undefined)
  await written(luggage, [at(desk,'d1')])
})

test('an edit that names no sources never clears a changed source', async t => {
  const {due, written, edit, moved, publish} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  await moved(fares,'a2')
  const fixed = await publish(await edit(live, {title:'How do I get my money back?'}))
  assert.deepEqual(await due(), [fixed.title])
  assert.equal(fixed.sourceChanges[0].follows, 'a1')
})

test('a draft can only follow the recorded revision, and a refused save writes no source', async t => {
  const {read, refused, use, written, edit, moved, studio} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  await moved(fares,'a2')
  const old = {title:refund.title, body:refund.body, id:live.id, version:live.version, reason}
  assert.match(await refused('save_draft', {...old, relies:[at(fares,'a1')]}), /ferry:src\/fares\.js is recorded at revision a2/)
  await edit(live, {body:'Ask within 14 days.'})
  assert.equal(typeof await refused('save_draft', {...old, relies:[at(fares,'a2'), at('ferry:new.js','n1')]}), 'string')
  assert.deepEqual((await studio(live.id)).relies, [at(fares,'a1')])
  assert.deepEqual((await read('list_sources')).map(s => s.source), [fares])
  for (const relies of [[], [at('','a')], [at('a','')], [at('a','b'), at('a','c')], [{source:'a'}], 'a',
    Array.from({length:21}, (_, i) => at('s'+i,'1'))]) {
    const {error, result} = await use('save_draft', {...pets, reason, relies})
    assert.ok(error?.code === -32602 || result?.isError, JSON.stringify(relies))
  }
})

test('a source no guide names any more can be named again at the revision it has now', async t => {
  const {read, due, written, moved} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  await read('record_check', {id:live.id, reason, relies:[]})
  assert.equal((await moved(fares,'a2')).recorded, false)
  assert.deepEqual((await read('record_check', {id:live.id, reason, relies:[at(fares,'a2')]})).relies, [at(fares,'a2')])
  assert.equal((await read('list_sources'))[0].revision, 'a2')
  assert.equal((await moved(fares,'a1')).recorded, true)
  assert.deepEqual(await due(), [refund.title])
})

test('a refused basis writes no source, so a waiting edit cannot settle the change', async t => {
  const {refused, due, written, edit, moved, publish} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  await moved(fares,'a2')
  const typo = await edit(live, {title:'How do I get a refund'})
  assert.equal(await refused('save_draft', {title:refund.title, body:refund.body, id:live.id, version:typo.version, reason, basis:1,
    relies:[at(fares,'a2')]}), 'Only a translation has a basis.')
  await publish(typo)
  assert.deepEqual(await due(), [typo.title])
})

test('a draft keeps its own list: replaced by the next one, dropped sources go on publish, added checks stay', async t => {
  const {read, studio, written, edit, publish} = site(t)
  const live = await written(refund, [at(fares,'a1'), at(desk,'d1')])
  const first = await edit(live, {}, [at(fares,'a1'), at('ferry:old.js','o1')])
  const second = await edit(first, {}, [at(fares,'a1')])
  // A check of the live text while the draft waits: its new source holds for the draft too.
  await read('record_check', {id:live.id, reason, relies:[at(fares,'a1'), at(desk,'d1'), at('ferry:tax.js','t1')]})
  assert.deepEqual((await studio(live.id)).relies, [{...at(desk,'d1')}, {...at(fares,'a1'), drafted:'a1'}, {...at('ferry:tax.js','t1'), drafted:'t1'}])
  assert.deepEqual((await publish(second)).relies, [at(fares,'a1'), at('ferry:tax.js','t1')])
})

test('a check read before a source was added cannot take it away', async t => {
  const {read, refused, studio, written, moved} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  await moved(fares,'a2')
  const [{check}] = await read('list_due')
  await read('record_check', {id:live.id, reason, relies:[at(fares,'a2'), at(desk,'d1')]})
  assert.match(await refused('record_check', {...check, reason}), /^This guide also names ferry:docs\/desk\.md\./)
  assert.deepEqual((await studio(live.id)).relies, [at(desk,'d1'), at(fares,'a2')])
})

test('of two checks at once neither takes away what the other added, and a guide stays within 20 sources', async t => {
  const {env, read, refused, studio, written, edit, publish} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  const {batch} = env.DB
  env.DB.batch = async statements => {
    env.DB.batch = batch
    await read('record_check', {id:live.id, reason, relies:[at(fares,'a1'), at(desk,'d1')]})
    return batch(statements)
  }
  assert.match(await refused('record_check', {id:live.id, reason:'Late', relies:[at(fares,'a1'), at('ferry:tax.js','t1')]}), /^This guide also names ferry:docs\/desk\.md\./)
  const after = await studio(live.id)
  assert.deepEqual([after.relies, after.checked.reason], [[at(desk,'d1'), at(fares,'a1')], reason])

  const many = (name, count) => Array.from({length:count}, (_,i) => at('ferry:'+name+i,'1'))
  const draft = await edit(live, {}, many('draft',17))
  const more = count => ({id:live.id, reason, relies:[at(fares,'a1'), at(desk,'d1'), ...many('more',count)]})
  assert.equal(await refused('record_check', more(4)), 'The waiting draft of this guide names 17 sources and can have 20. Add fewer, or have the draft published first.')
  assert.equal((await studio(live.id)).relies.length, 19)
  await read('record_check', more(3))
  // A check that adds none is accepted, however many the draft and the live text name between them.
  await read('record_check', more(3))
  assert.equal((await studio(live.id)).relies.length, 22)
  assert.equal((await publish(draft)).relies.length, 20)
})

test('of two saves of one version only the one that wins writes its sources', async t => {
  const {env, studio, written, moved} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  const save = source => mutate(env.DB, {action:'save', article:{title:refund.title, body:source, id:live.id, version:live.version},
    relies:[at(source,'1')]}, {person:'agent-key'}, 90, ['es'])
  // Both read version 2 before either writes: the second batch waits for the first.
  const {batch} = env.DB
  let second
  env.DB.batch = async statements => {
    env.DB.batch = batch
    second = await save('ferry:first.js')
    return batch(statements)
  }
  await assert.rejects(save('ferry:late.js'), /The article changed/)
  assert.equal(second.body, 'ferry:first.js')
  assert.deepEqual((await studio(live.id)).relies.map(item => item.source), ['ferry:first.js', fares])
  assert.equal((await moved('ferry:late.js','2')).recorded, false)
})

test('a draft an older version published leaves no revision behind, and a later edit does not follow it', async t => {
  const {env, read, due, studio, written, edit, moved, publish, change} = site(t)
  // Back on a version from before sources, the owner rewrote the waiting draft and published it there. That version knows no sources.
  const returned = async fields => {
    const live = await written(fields, [at(fares,'a1')])
    await moved(fares,'ccc333')
    await edit(live, {body:'Ask within 14 days.'}, [at(fares,'ccc333'), at(desk,'d1')])
    const text = JSON.stringify({title:live.title, body:'Ask at the desk.', product:'', category:live.category, keywords:'', sectionIds:[], lastSectionId:0})
    await env.DB.prepare('UPDATE answers SET draft=?,live=?,version=version+2,liveVersion=version+2,published=? WHERE id=?').bind(text,text,Date.now(),live.id).run()
    return studio(live.id)
  }
  const guide = await returned(refund)
  assert.equal(guide.version, guide.publishedVersion)
  const settled = article => [article.relies, article.sourceChanges?.map(({follows,revision,draftWaiting}) => [follows,revision,draftWaiting]), article.due]
  const compared = [[at(fares,'a1')], [['a1','ccc333',false]], true]
  assert.deepEqual(settled(guide), compared)
  assert.deepEqual((await read('list_sources')).map(({source,guides}) => [source,guides[0].revision,guides[0].drafted]), [[fares,'a1',null]])
  // Neither an edit nor its publication says that anybody compared the source.
  const typo = await edit(guide, {title:'How do I get my refund?'})
  assert.deepEqual(settled(typo), compared)
  assert.deepEqual(settled(await publish(typo)), compared)
  assert.deepEqual(await due(), ['How do I get my refund?'])
  // The new draft of an agent names its own sources, and an edit by a person keeps them.
  const draft = await edit(await studio(guide.id), {}, [at(fares,'ccc333')])
  const edited = await edit(draft, {body:'Ask at the desk, within 14 days.'})
  assert.deepEqual([edited.relies, edited.sourceChanges[0].draftWaiting], [[{...at(fares,'a1'), drafted:'ccc333'}], true])
  assert.deepEqual((await publish(edited)).relies, [at(fares,'ccc333')])
  // Withdrawn first, the text is a draft again. It does not take the old revision along.
  await moved(fares,'a1')
  const other = await returned(luggage)
  await change({action:'unpublish', id:other.id, version:other.version})
  assert.equal((await studio(other.id)).publishedVersion, null)
  assert.deepEqual((await studio(other.id)).relies, [at(fares,'a1')])
})

test('a check leaves a source only the draft names to the draft, and a withdrawn guide is never due', async t => {
  const {read, due, studio, written, edit, moved, change} = site(t)
  const live = await written(refund, [at(fares,'a1')])
  const draft = await edit(live, {}, [at(desk,'d1')])
  await read('record_check', {id:live.id, reason, relies:[at(fares,'a1')]})
  assert.deepEqual((await studio(live.id)).relies, [{source:desk, revision:null, drafted:'d1'}, at(fares,'a1')])
  await moved(fares,'a2')
  assert.deepEqual(await due(), [refund.title])
  await change({action:'unpublish', id:live.id, version:draft.version})
  assert.deepEqual([await due(), (await studio(live.id)).sourceChanges], [[], undefined])
})

test('sources stay out of everything a reader can fetch, and a changed one leads the queue', async t => {
  const {read, written, moved, call, wait, catalog} = site(t)
  await written(luggage, undefined)
  wait(91*day)
  const live = await written(refund, [at(fares,'a1')])
  await moved(fares,'a2')
  assert.deepEqual((await read('list_due')).map(a => a.title), [refund.title, luggage.title])
  const open = [JSON.stringify(await catalog()), JSON.stringify(await read('search', {query:'refund'}))]
  for (const path of ['/','/a/'+live.slug,'/a/'+live.slug+'.md','/llms.txt','/sitemap.xml']) open.push(await (await call(path)).text())
  for (const text of open) assert.doesNotMatch(text, /fares\.js|sourceChanges|relies/)
})

test('a source change is due with REVIEW_DAYS off', async t => {
  const {env, due, written, moved} = site(t)
  env.REVIEW_DAYS = '0'
  await written(refund, [at(fares,'a1')])
  assert.deepEqual(await due(), [])
  await moved(fares,'a2')
  assert.deepEqual(await due(), [refund.title])
})

test('only an original names sources, and naming them leaves its translations current', async t => {
  const all = bilingual(t)
  const {read, refused} = agentOf(all)
  const original = await all.publish((await all.json(all.manage({action:'save', article:refund}))).article)
  const {article} = await all.json(all.translate(original))
  const translation = await all.publish(article)
  const relies = [at(fares,'a1')]
  const message = 'Only an original names its sources. A translation follows its original.'
  assert.equal(await refused('record_check', {id:translation.id, lang:'en', reason, relies}), message)
  assert.equal(await refused('save_draft', {title:'x', body:'y', id:translation.id, version:translation.version, lang:'en', reason, relies}), message)
  await read('record_check', {id:original.id, lang:'es', reason, relies})
  assert.deepEqual(await read('list_behind'), [])
  await read('record_source', {source:fares, revision:'a2', reason})
  assert.deepEqual((await read('list_due')).map(a => a.id), [original.id])
  assert.deepEqual(await read('list_behind'), [])
})

test('the source check compares a checkout with the recorded revisions and names only the guides that changed', async t => {
  const {env, read, due, written} = site(t)
  const {run, repo, git, commit, script, check, connected} = await checkout(t,{env})
  const hash = path => git('rev-parse','HEAD:'+path)

  await written(refund,[at(fares,await hash('src/fares.js'))])
  await written(pets,[at('ferry:desk.md',await hash('desk.md'))])
  await written(luggage,[at('ferry:src',await hash('src')), at('harbour:rules.md','r1')])
  assert.deepEqual(await check('ferry'),{compared:3,otherSources:1,recorded:true,changed:[],withoutSources:[]})

  await writeFile(join(repo,'src/fares.js'),'export const days = 14\n')
  assert.deepEqual((await check('ferry')).changed,[],'an uncommitted edit is not a change')
  await commit('Refund within 14 days')
  const names = result => result.changed.map(({source,guides}) => [source,guides.map(guide => guide.title)])
  const expected = [['ferry:src',[luggage.title]],[fares,[refund.title]]]
  const plan = await check('ferry','--dry-run')
  assert.deepEqual([plan.recorded,names(plan)],[false,expected])
  assert.deepEqual(await due(),[])
  const result = await check('ferry')
  assert.deepEqual(names(result),expected)
  assert.match(result.changed[1].reason,/^Source check: [0-9a-f]+ Refund within 14 days$/)
  assert.equal(result.changed[1].revision,await hash('src/fares.js'))
  assert.deepEqual((await due()).sort(),[luggage.title,refund.title].sort())
  assert.deepEqual((await check('ferry')).changed,[])

  await rm(join(repo,'desk.md'))
  await commit('Drop the desk notes '+'🐕'.repeat(200))
  // A shallow clone sees the same revision and does not blame a commit it cannot know.
  await git('clone','-q','--depth','1','file://'+repo,join(repo,'../'+basename(repo)+'-shallow'))
  const shallow = join(repo,'../'+basename(repo)+'-shallow')
  t.after(() => rm(shallow,{recursive:true,force:true}))
  const [gone] = JSON.parse((await run(process.execPath,[script,'ferry','--dry-run'],{env:connected,cwd:shallow})).stdout).changed
  assert.match(gone.reason,/^Source check: changed at or before [0-9a-f]+$/)
  const [dropped] = (await check('ferry')).changed
  assert.equal(dropped.revision,'removed')
  assert.ok(dropped.reason.length <= 300 && dropped.reason.isWellFormed())
  // A failure on one source keeps the others and is reported.
  await read('record_check',{id:(await read('list_drafts')).find(a => a.title === pets.title).id,reason,relies:[at('ferry:desk.md','removed'), at('ferry:/desk.md','x')]})
  await assert.rejects(check('ferry','--dry-run'),error => {
    const {failed,compared} = JSON.parse(error.stdout)
    return compared === 4 && failed.length === 1 && failed[0].source === 'ferry:/desk.md'
  })
  await assert.rejects(check('harbour'),/None of the harbour: sources exists at HEAD/)
  await read('record_source',{source:'harbour:rules.md',revision:'removed',reason:'Gone'})
  assert.deepEqual((await check('harbour')).changed,[])
  await assert.rejects(check('fery'),/No guide names a source that starts with fery:/)
  await assert.rejects(check(),/Usage/)
  const started = env => run(process.execPath,[script,'ferry'],{cwd:repo,env:{...process.env,...env}})
  await assert.rejects(started({KEEPER_URL:'http://guides.example',AGENT_TOKEN:'x'.repeat(32)}),/KEEPER_URL must use https/)
  await assert.rejects(started({KEEPER_URL:'https://guides.example',AGENT_TOKEN:'secret\nvalue'}),error => {
    assert.match(error.stderr,/AGENT_TOKEN has a space or a line break/)
    return !error.stderr.includes('secret')
  })
})

test('the source check says what a changed part covers now and which published guides no source watches', async t => {
  const {env, change, read, written, edit, due} = site(t)
  const {run, repo, commit, script, check} = await checkout(t,{env})
  const name = async (...paths) => JSON.parse((await run(process.execPath,[script,'ferry',...paths],{cwd:repo})).stdout)
  await writeFile(join(repo,'src/refunds.js'),'export const LATE = 50\n')
  await commit('Late refunds')
  await written(refund,await name('src/refunds.js#LATE'))
  const bags = await written(luggage)
  // Its sources are gone, so nothing watches it either.
  const kayak = await written({...pets,title:'Can I bring a kayak?'},[at('ferry:kayaks.md','removed')])
  // Nobody can read these two, and sources that wait with a draft do not watch the live text.
  const old = await written({...pets,title:'Can I bring a horse?'})
  await change({action:'unpublish',id:old.id,version:old.version})
  await read('save_draft',{...pets,reason})
  await edit(bags,{title:'Not public yet'},await name('desk.md'))
  assert.deepEqual((await check('ferry')).withoutSources,[bags.slug,kayak.slug].sort())

  // The value moves and leaves its name behind.
  await writeFile(join(repo,'src/fares.js'),'export const days = 7\nexport const LATE = 50\n')
  await writeFile(join(repo,'src/refunds.js'),"import { LATE } from './fares.js'\n")
  await commit('Keep the fares together')
  const [moved] = (await check('ferry')).changed
  assert.equal(moved.covers,"line 1: import { LATE } from './fares.js'")
  // The check that settles it can name the new place, and then the next change is noticed.
  const [{check:settle}] = await read('list_due')
  await read('record_check',{...settle,reason,relies:[...settle.relies,...await name('src/fares.js#LATE')]})
  assert.deepEqual(await due(),[])
  await writeFile(join(repo,'src/fares.js'),'export const days = 7\nexport const LATE = 20\n')
  await commit('Late refunds pay less')
  const [cut] = (await check('ferry')).changed
  assert.deepEqual([cut.source,cut.covers,cut.guides.map(guide => guide.title)],['ferry:src/fares.js#LATE','line 2: export const LATE = 20',[refund.title]])
})

test('a key that only reports changed sources is enough for the source check', async t => {
  const {env, call, json, written, due, read} = site(t)
  const {run, repo, commit, script, connected} = await checkout(t,{env})
  const {key} = await json(call('/api/keys',{action:'create',name:'GitHub source check',power:'sources'},env.EDITOR_TOKEN))
  const [stdout, own] = [(await run(process.execPath,[script,'ferry','src/fares.js'],{cwd:repo})).stdout,{cwd:repo,env:{...connected,AGENT_TOKEN:key}}]
  await written(refund,JSON.parse(stdout))
  const bags = await written(luggage)
  await writeFile(join(repo,'src/fares.js'),'export const days = 14\n')
  await commit('Refund within 14 days')
  const answer = JSON.parse((await run(process.execPath,[script,'ferry'],own)).stdout)
  assert.deepEqual([answer.changed.map(({source}) => source),answer.withoutSources],[['ferry:src/fares.js'],[bags.slug]])
  assert.deepEqual(await due(),[refund.title])
  assert.equal((await read('list_sources'))[0].agent,'GitHub source check')
})

test('a translation is never listed as a guide without sources', async t => {
  const all = bilingual(t)
  const {read} = agentOf(all)
  const {check} = await checkout(t,all)
  const original = await all.publish((await all.json(all.manage({action:'save', article:refund}))).article)
  await all.publish((await all.json(all.translate(original))).article)
  assert.deepEqual((await check('ferry')).withoutSources,[original.slug])
  await read('record_check',{id:original.id,lang:'es',reason,relies:[at('ferry:desk.md','d1')]})
  assert.deepEqual((await check('ferry')).withoutSources,[])
})

test('on GitHub a changed source puts a notice on its file, and the workflow to copy records only a push', async t => {
  const {env, change, written, edit, due} = site(t)
  const {run, repo, git, commit, script, connected} = await checkout(t,{env})
  const read = async path => JSON.parse((await run(process.execPath,[script,'ferry',path],{cwd:repo})).stdout)
  await writeFile(join(repo,'src/fares.js'),'// Fares\nexport const days = 7\nexport const bags = 2\n')
  await commit('Bags')
  await written({...refund,title:'Refunds: 100% back'},await read('src/fares.js#days'))
  await written(luggage,await read('src/fares.js#bags'))
  const dog = await written(pets,await read('desk.md'))
  // A new title that waits for a reviewer stays out of the log.
  await edit(dog,{title:'Unpublished title'})
  // Nobody reads a withdrawn guide, so no notice names it.
  const gone = await written({...pets,title:'Can I bring a kayak?'},await read('src/fares.js#bags'))
  await change({action:'unpublish',id:gone.id,version:gone.version})
  await writeFile(join(repo,'src/fares.js'),'// Fares\nexport const days = 14\nexport const bags = 2\n')
  await rm(join(repo,'desk.md'))
  await commit('Refund within 14 days')

  const workflow = await readFile(new URL('../.agents/skills/keep-current/assets/help-sources.yml',import.meta.url),'utf8')
  const [, command, option] = workflow.match(/- run: node \S+(\/scripts\/sources\.mjs ferry) \$\{\{ github\.event_name == 'pull_request' && '(--since HEAD\^1)' \|\| '' \}\}\n/)
  assert.ok(command)
  // Without these lines a fork's pull request fails, a run repeated later records an old state, or a commit has no parent to compare with.
  for (const line of ["if: github.event_name != 'pull_request' || (github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]')",
    "ref: ${{ github.event_name == 'push' && github.ref || '' }}",'fetch-depth: 0']) assert.ok(workflow.includes('  '+line+'\n'),line)
  const job = (...args) => run(process.execPath,[script,'ferry',...args],{cwd:repo,env:{...connected,GITHUB_ACTIONS:'true'}})
  const notices = [
    '::notice file=desk.md,line=1,title=Help center::Compare this guide with the change: Can I bring my dog?',
    '::notice file=src/fares.js,line=2,title=Help center::Compare this guide with the change: Refunds: 100%25 back'
  ]
  // Drift nobody recorded yet is not this pull request's: only its own change gets a notice.
  await git('checkout','-qb','change')
  await writeFile(join(repo,'src/fares.js'),'// Fares\nexport const days = 14\nexport const bags = 3\n')
  await commit('Three bags ##[error]now')
  const own = await job(...option.split(' '))
  assert.equal(own.stderr.trim(),'::notice file=src/fares.js,line=3,title=Help center::Compare this guide with the change: '+luggage.title)
  assert.ok(!own.stdout.includes('##['))
  assert.match(JSON.parse(own.stdout).changed[0].reason,/Three bags ##\[error\]now$/)
  assert.deepEqual(await due(),[])
  await assert.rejects(job('--since','nowhere'),/nowhere/)
  await assert.rejects(job('--since'),/Usage/)
  await git('checkout','-q','-')
  const planned = await job('--dry-run')
  assert.deepEqual(planned.stderr.trim().split('\n').sort(),notices)
  assert.equal(JSON.parse(planned.stdout).changed.length,2)
  assert.deepEqual(await due(),[])
  const elsewhere = await run(process.execPath,[script,'ferry','--dry-run'],{cwd:repo,env:{...connected,GITHUB_ACTIONS:''}})
  assert.deepEqual([elsewhere.stderr,JSON.parse(elsewhere.stdout).changed.length],['',2],'only GitHub reads notices')
  assert.deepEqual((await job()).stderr.trim().split('\n').sort(),notices)
  assert.equal((await due()).length,2)
  assert.equal((await job()).stderr,'','a second run has nothing to say')
  await assert.rejects(run(process.execPath,[script,'ferry'],{cwd:repo,env:{...connected,GITHUB_ACTIONS:'true',AGENT_TOKEN:''}}),/Secrets and variables/)
})

test('a job without an MCP client calls any tool with one command', async t => {
  const {env, call, json, read} = site(t)
  const {repo, connected} = await checkout(t,{env})
  const client = fileURLToPath(new URL('../.agents/skills/keep-current/scripts/keeper.mjs',import.meta.url))
  const use = (args, input = '', env = connected) => new Promise(resolve => {
    const child = execFile(process.execPath,[client,...args],{cwd:repo,env},(error,stdout,stderr) => resolve({code:error?.code ?? 0,stdout,stderr}))
    child.stdin.on('error',() => {}).end(input)
  })
  const draft = {...pets,reason}
  await writeFile(join(repo,'draft.json'),JSON.stringify(draft))
  const saved = JSON.parse((await use(['save_draft','draft.json'])).stdout)
  assert.deepEqual([saved.title,saved.version],[pets.title,1])
  const next = await use(['save_draft','-'],JSON.stringify({...draft,id:saved.id,version:1}))
  assert.equal(JSON.parse(next.stdout).version,2)
  assert.deepEqual(JSON.parse((await use(['list_drafts'])).stdout),await read('list_drafts'))
  const stale = await use(['save_draft','-'],JSON.stringify({...draft,id:saved.id,version:1}))
  assert.deepEqual([stale.code,stale.stdout],[1,''])
  assert.match(stale.stderr,/^save_draft: The article changed\./)
  const listed = JSON.parse((await use([])).stdout)
  assert.deepEqual([listed.length,Object.keys(listed[0]),listed.some(tool => tool.name === 'record_source')],[9,['name','description'],true])
  assert.match((await use(['list_due','-','more'])).stderr,/^Usage/)
  await read('save_draft',{...draft,title:'##[error]dogs'})
  const drafts = (await use(['list_drafts'])).stdout
  assert.ok(!drafts.includes('##['))
  assert.ok(JSON.parse(drafts).some(guide => guide.title === '##[error]dogs'))
  assert.match((await use(['list_due'],'',{...connected,AGENT_TOKEN:''})).stderr,/^Set KEEPER_URL and AGENT_TOKEN\./)
  // A picture goes as the file it is, and the answer is the address to write in a draft.
  await writeFile(join(repo,'gate.png'),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(9000,7)]))
  const {path} = JSON.parse((await use(['picture','gate.png'])).stdout)
  assert.match(path,/^\/media\/[0-9a-f]{32}\.png$/)
  assert.equal((await call(path)).status,200)
  assert.deepEqual((await json(call('/api/pictures',undefined,env.EDITOR_TOKEN))).pictures.map(({person}) => person),['agent-key'])
  assert.match((await use(['picture','draft.json'])).stderr,/^picture answered HTTP 400\. Send a PNG, JPEG or WebP image\.$/m)
  assert.match((await use(['picture'])).stderr,/^Usage/)
  await symlink(client,join(repo,'linked.mjs'))
  const linked = await promisify(execFile)(process.execPath,[join(repo,'linked.mjs'),'list_due'],{env:connected})
  assert.equal(linked.stdout.trim(),'[]')
})

test('a source can be one part of a file, and a change elsewhere in the file leaves its guide alone', async t => {
  const {env, read, due, written} = site(t)
  const {run, repo, commit, script, check} = await checkout(t,{env})
  // No key and no address: naming a source asks the help center nothing.
  const ask = (...paths) => run(process.execPath,[script,'ferry',...paths],{cwd:repo,env:{PATH:process.env.PATH}})
  const name = async (...paths) => JSON.parse((await ask(...paths)).stdout)
  const terms = {intro:'', days:7, note:'Bring the ticket.', desk:'At the desk.', pets:'On deck.'}
  const write = async (changes, message) => {
    Object.assign(terms,changes)
    await writeFile(join(repo,'terms.md'),['# Terms',terms.intro,'<!--','## Refunds & changes','Within 3 days.','-->','## Refunds & changes','',
      'Within '+terms.days+' days.','','<!-- An older text:','## Pets','-->','- ```sh','  # a comment','  ```','','```npm run refund```','',
      '````sh','## Pets','```','# still code','````','',terms.note,'','### How','',terms.desk,'','## Pets ##','',terms.pets,'','## Refunds & changes','','Again.',''].join('\n'))
    await commit(message)
  }
  const limits = (cutoff, bikes) => writeFile(join(repo,'src/limits.js'),`export const CUTOFF = ${cutoff}\nexport const BIKES = ${bikes}\n`)
  await limits(30,6)
  await write({},'Terms and limits')

  const paths = ['terms.md#refunds--changes','terms.md#pets','src/limits.js#CUTOFF','src/limits.js#BIKES']
  const [refunds, dogs, cutoff, bikes] = await name(...paths)
  assert.deepEqual([refunds,dogs,cutoff,bikes].map(item => item.source),paths.map(path => 'ferry:'+path))
  assert.equal(new Set([refunds,dogs,cutoff,bikes].map(item => item.revision)).size,4)
  // It says what each part covers, and which sections there are when one is missing.
  assert.equal((await ask(...paths)).stderr,`ferry:terms.md#refunds--changes covers lines 7 to 31: ## Refunds & changes
ferry:terms.md#pets covers lines 32 to 35: ## Pets ##
ferry:src/limits.js#CUTOFF covers line 1: export const CUTOFF = 30
ferry:src/limits.js#BIKES covers line 2: export const BIKES = 6
`)
  await assert.rejects(name('terms.md#prices','terms.md#pets'),/Not at HEAD: ferry:terms\.md#prices \(its sections: terms, refunds--changes, how, pets, refunds--changes-1\)\n/)
  // One wrong path does not hide what the right ones cover, and gives no list that lacks it.
  const partly = await ask('terms.md#prices',"src/limits.js#BIKES").catch(error => error)
  assert.deepEqual([partly.code,partly.stdout],[1,''])
  assert.match(partly.stderr,/^ferry:src\/limits\.js#BIKES covers line 2: export const BIKES = 6\nNot at HEAD: ferry:terms\.md#prices \(/)
  await assert.rejects(name('src#CUTOFF'),/Name a file before the #/)
  await assert.rejects(name('terms.md','--dry-run'),/Usage/)

  await written(refund,[refunds,cutoff])
  await written(pets,[dogs])
  await written(luggage,[bikes,at('ferry:desk.md','d1')])
  await read('record_source',{...(await name('desk.md'))[0],reason})
  await read('record_check',{...(await read('list_due'))[0].check,reason})
  assert.deepEqual((await check('ferry')).changed,[])

  // The line numbers move and other parts change. A guide follows only its own part, all of it.
  const changed = async () => (await check('ferry')).changed.map(({source,reason,guides}) => [source,reason.replace(/[0-9a-f]{7,}/,'HASH'),guides.map(guide => guide.title)])
  await write({intro:'Read these first.\n'},'Add an introduction')
  assert.deepEqual(await changed(),[])
  for (const [change, message] of [[{days:14},'Refund within 14 days'],[{note:'Bring the ticket and a card.'},'Ask for the card'],[{desk:'At gate 2.'},'Move the desk']]) {
    await write(change,message)
    await write({intro:terms.intro+'More.\n'},'Longer introduction')
    assert.deepEqual(await changed(),[['ferry:terms.md#refunds--changes','Source check: HASH '+message,[refund.title]]])
  }
  await write({pets:'In the cabin.'},'Pets inside')
  await limits(30,8)
  await commit('Room for eight bikes')
  assert.deepEqual((await changed()).sort(),[
    ['ferry:src/limits.js#BIKES','Source check: HASH Room for eight bikes',[luggage.title]],
    ['ferry:terms.md#pets','Source check: HASH Pets inside',[pets.title]]])
  assert.deepEqual((await due()).sort(),[luggage.title,refund.title,pets.title].sort())

  // Windows line endings are the same text. Anchors are those GitHub gives.
  await writeFile(join(repo,'anchors.markdown'),'## Año nuevo\r\n\r\nClosed.\r\n\r\n## 🚢 Ferry\r\n## See [fares](fares.md) now\r\n## `npm run` _now_ snake_case\r\n')
  await writeFile(join(repo,'unix.md'),'## Año nuevo\n\nClosed.\n')
  // The text that names a part is in view, however long its line is.
  const long = (before, after) => 'a'.repeat(before)+' CUTOFF = 30 '+'b'.repeat(after)
  await writeFile(join(repo,'long.txt'),[long(400,400),long(400,2),long(2,400)].join('\n'))
  await commit('Anchors')
  // A space in the text counts: it tells CUTOFF from the longer name before it.
  await writeFile(join(repo,'names.txt'),'CUTOFF_NIGHT'+'a'.repeat(300)+'CUTOFF = 30')
  await commit('Names')
  assert.match((await ask('names.txt#CUTOFF ')).stderr,/covers line 1: …a+CUTOFF = 30\n$/)
  assert.equal((await ask('long.txt#CUTOFF')).stderr,'ferry:long.txt#CUTOFF covers line 1: …'+long(59,88)+'…\n  line 2: …'+long(145,2)+'\n  line 3: '+long(2,145)+'…\n')
  const [windows, unix] = await name('anchors.markdown#año-nuevo','unix.md#año-nuevo','anchors.markdown#-ferry','anchors.markdown#see-fares-now','anchors.markdown#npm-run-now-snake_case')
  assert.equal(windows.revision,unix.revision)

  // A renamed heading is gone, and so is every part of a deleted file.
  await writeFile(join(repo,'terms.md'),'# Terms\n\n## Animals\n\nOn deck.\n')
  await rm(join(repo,'src/limits.js'))
  await commit('Rename the headings')
  const gone = (await check('ferry')).changed
  assert.deepEqual(gone.map(item => item.revision),Array(4).fill('removed'))
  assert.ok(gone.every(item => / Rename the headings$/.test(item.reason)))
  // A file whose own name has a # in it is still that file.
  await writeFile(join(repo,'terms.md#pets'),'Not a part\n')
  await commit('An odd name')
  assert.notEqual((await name('terms.md#pets'))[0].revision,dogs.revision)
  assert.equal((await read('list_sources')).length,5)
})

test('a # line that Markdown does not read as a heading never ends a section', async t => {
  const {env} = site(t)
  const {run, repo, commit, script} = await checkout(t,{env})
  const f = '```'
  const inside = [
    '<!-- was:\n## Old\n-->', '- <!-- was:\n## Old\n-->', '<pre>\n\n# note\n</pre>', '<style>\n\n# note\n</style>', '<div>\n# note\n</div>', '{/* was:\n\n## Old\n*/}',
    f+'sh\n# note\n'+f, '~~~\n'+f+'\n# note\n~~~', '- '+f+'sh\n  # note\n  '+f, '1. '+f+'\n   # note\n   '+f, '> '+f+'\n> # note\n> '+f,
    f+'md\n- '+f+'\n# note\n'+f, f+'md\n> '+f+'\n# note\n'+f, f+'diff\n+ '+f+'\n# note\n'+f, f+'yaml\n    '+f+'\n# note\n'+f, f+'make\n\t'+f+'\n# note\n'+f, '- '+f+'\n\n  # note\n  '+f, f+f[0]+'\n'+f+'\n# note\n'+f+f[0],
    f+'\n'+f+'sh\n# note\n'+f, f+'npm i'+f+'\n\n'+f+'\n# note\n'+f, 'Write `<!--` here.\n\n'+f+'\n-->\n# note\n'+f, '- '+f+'\n  left open\n\n'+f+'\n# note\n'+f
  ]
  const headings = ['<a id="old"></a>\n## Next', 'Inline <!-- note --> text\n## Next', '- '+f+'\n  code\n## Next', 'Uses `'+f+'` here\n## Next', '<div>\n</div>\n\n## Next', '> '+f+'\n> code\n\n## Next']
  await Promise.all([...inside,...headings].map((text,i) => writeFile(join(repo,i+'.md'),'## Refunds\n\n'+text+'\n\nWithin 7 days.\n')))
  await commit('Samples')
  const {stderr} = await run(process.execPath,[script,'ferry',...[...inside,...headings].map((_,i) => i+'.md#refunds')],{cwd:repo,env:{PATH:process.env.PATH}})
  const last = stderr.trim().split('\n').map(line => Number(line.match(/ to (\d+): ## Refunds$/)[1]))
  const lines = text => text.split('\n').length
  // To the end of the file, its last line break included.
  inside.forEach((text,i) => assert.equal(last[i],lines(text)+5,text))
  headings.forEach((text,i) => assert.equal(last[inside.length+i],lines(text)+1,text))
})

test('an earlier text brought back goes back to the sources it followed', async t => {
  const {read, due, written, edit, moved, publish, json, call, studio, env} = site(t)
  const money = await written(refund, [at(fares,'a1')])
  const past = async () => (await json(call('/api/manage?history='+money.id, undefined, env.EDITOR_TOKEN))).history.filter(entry => entry.kept).map(entry => entry.version)
  const take = async (guide, taken, fields = refund) => (await json(call('/api/manage',{action:'save',taken,
    article:{...fields,id:guide.id,version:guide.version}}, env.EDITOR_TOKEN))).article
  await moved(fares,'a2')
  // The old text stayed public for a while after its source had changed.
  const newer = await publish(await edit(money, {body:'Ask within 14 days.'}, [at(fares,'a2'), at(desk,'d1')]))
  assert.deepEqual(await due(), [])
  assert.deepEqual(await past(), [newer.version,money.version])
  const back = await publish(await take(newer, money.version))
  assert.deepEqual([back.body, back.due], [refund.body,true])
  assert.deepEqual(back.sourceChanges.map(({source,follows,revision}) => [source,follows,revision]), [[desk,'unrecorded','d1'],[fares,'a1','a2']])
  assert.deepEqual(await due(), [refund.title])
  // Someone compares it, and it is settled.
  await read('record_check', {id:money.id, reason, relies:(await read('list_due'))[0].check.relies})
  assert.deepEqual(await due(), [])
  // The text readers see now goes back to nothing. With an edit on top it still follows what it followed.
  const waiting = await edit(await studio(money.id), {body:'Ask within 21 days.'}, [at(fares,'a2')])
  const live = await publish(await take(waiting, back.version, {...refund,body:refund.body+' Keep the receipt.'}))
  assert.deepEqual([live.due, live.relies], [false,[at(desk,'d1'),at(fares,'a2')]])
  // A source the guide stopped naming comes back with the text, to be checked: nobody recorded its changes meanwhile.
  const alone = await written({...refund,title:'Pets on board',slug:'pets',body:'Small dogs travel free.'}, [at('src/pets.js','p1')])
  const other = await publish(await edit(alone, {body:'Dogs travel free.'}, [at(desk,'d1')]))
  const again = await take(other, alone.version, {...refund,title:'Pets on board',slug:'pets',body:'Small dogs travel free.'})
  assert.deepEqual((await publish(again)).sourceChanges.map(({source,follows}) => [source,follows]), [[desk,'unrecorded'],['src/pets.js','unrecorded']])
  for (const taken of [1,99,'2']) {
    assert.equal((await call('/api/manage',{action:'save',taken,article:{...refund,body:'Other',id:live.id,version:live.version}}, env.EDITOR_TOKEN)).status, 400)
  }
  assert.equal((await call('/api/manage',{action:'save',taken:back.version,relies:[at(desk,'d1')],
    article:{...refund,body:'Other',id:live.id,version:live.version}}, env.EDITOR_TOKEN)).status, 400)
  // The same when a check removed the last source before the text was replaced.
  const single = await written({...refund,title:'Bikes on board',slug:'bikes',body:'Bikes cost 5.'}, [at('src/bikes.js','b1')])
  await read('record_check', {id:single.id, reason, relies:[]})
  const later = await publish(await edit(await studio(single.id), {body:'Bikes cost 9.'}))
  assert.equal(later.relies, undefined)
  assert.equal((await publish(await take(later, single.version, {...refund,title:'Bikes on board',slug:'bikes',body:'Bikes cost 5.'}))).due, true)
  // Checks do not push the published texts out of the history.
  for (let i = 0; i < 55; i++) await read('record_check', {id:money.id, reason})
  assert.deepEqual(await past(), [live.version,back.version,newer.version,money.version])
})

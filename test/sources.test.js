import test from 'node:test'
import assert from 'node:assert/strict'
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
  assert.deepEqual(saves, [[fares+' @ a2', desk+' @ d1'], [fares+' @ a1', desk+' @ d1']])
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
  await read('record_check', {id:live.id, reason})
  assert.deepEqual(await due(), [])
  assert.deepEqual((await studio(live.id)).relies, [at(fares,'a2')])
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

import test from 'node:test'
import assert from 'node:assert/strict'
import {entries, find, following} from '../public/library.js'

const guide = (id, version = 1, publishedVersion = null, more = {}) => ({id,title:id,body:'',category:'',product:'',keywords:'',version,publishedVersion,...more})
const names = guides => guides.map(([a]) => a.id)

test('a guide and its translations are one entry, the original first',()=>{
  const languages = {en:{id:'dogs'},es:{id:'perros'},de:{id:null}}
  const rows = entries([guide('perros'),guide('bikes'),guide('dogs',1,1,{languages}),guide('lost',1,1,{translates:'gone'})])
  assert.deepEqual(rows.map(row => row.map(a => a.id)),[['bikes'],['dogs','perros'],['lost']])
})

test('the list finds words in the text, after a title and a topic that have them',()=>{
  const guides = entries([
    guide('text',1,1,{body:'Refunds are paid by Cheque.'}),
    guide('terms',1,1,{keywords:'bank cheque'}),
    guide('topic',1,1,{category:'Cheques'}),
    guide('other',1,1,{body:'Refunds are paid by card.'}),
    guide('title',1,1,{title:'When does my cheque arrive?'})
  ])
  assert.deepEqual(names(find(guides,' cheque ')),['title','topic','text','terms'])
  assert.deepEqual(names(find(guides,'refund')),['text','other'])
  assert.deepEqual(find(guides,'kayak'),[])
  assert.equal(find(guides,'  '),guides)
  assert.deepEqual(find(guides,'?'),[])
  // A translation answers for its guide.
  const languages = {en:{id:'dogs'},es:{id:'perros'}}
  const several = entries([guide('dogs',1,1,{languages}),guide('perros',1,1,{body:'Lleva bozal.'})])
  assert.deepEqual(names(find(several,'bozal')),['dogs'])
})

test('the list reads accents as the reader search does, and no addresses',()=>{
  const guides = entries([
    guide('café',1,1,{title:'¿Hay cafetería?',body:'Sí, en la cubierta. Mira [los horarios](/a/bicicletas) o ![el plano](/media/abc123.webp).'}),
    guide('street',1,1,{lang:'de',title:'Straße zum Hafen',body:'Fahrplanänderung beachten.'})
  ])
  for (const query of ['cafeteria','CAFETERÍA','horarios']) assert.deepEqual(names(find(guides,query,'es')),['café'],query)
  for (const query of ['strasse','änderung','aenderung']) assert.deepEqual(names(find(guides,query,'es')),['street'],query)
  for (const query of ['bicicletas','abc123','webp','media']) assert.deepEqual(find(guides,query,'es'),[],query)
})

test('every word has to be in the guide, in any place and order',()=>{
  const guides = entries([
    guide('body',1,1,{body:'Pay at the pier, by card or cheque.'}),
    guide('split',1,1,{title:'Paying by cheque',category:'On the pier'}),
    guide('half',1,1,{title:'Cheque'}),
    guide('both',1,1,{title:'Is a cheque accepted on the pier?'})
  ])
  assert.deepEqual(names(find(guides,'pier cheque')),['both','split','body'])
  // Half in the original and half in its translation is no match.
  const languages = {en:{id:'dogs'},es:{id:'perros'}}
  const several = entries([guide('dogs',1,1,{languages,body:'Bring a leash.'}),guide('perros',1,1,{lang:'es',body:'Lleva bozal.'})])
  assert.deepEqual(find(several,'leash bozal','en'),[])
})

test('after a publish the next waiting draft down the list is offered, then round from the top',()=>{
  const before = entries([guide('later'),guide('now',2,1),guide('live',1,1),guide('next'),guide('last')])
  // A published guide moves to the top.
  const after = entries([guide('now',2,2),guide('later'),guide('live',1,1),guide('next'),guide('last')])
  const offered = following(before,after,'now')
  assert.deepEqual([offered.article.id,offered.count],['next',3])
  assert.equal(following(before,entries([guide('later'),guide('now',2,2),guide('last',1,1)]),'now').article.id,'later')
  assert.equal(following(before,entries([guide('later',1,1),guide('now',2,2)]),'now'),null)
  // A draft that came in meanwhile waits behind the ones the reviewer had.
  assert.equal(following(before,entries([guide('new'),guide('now',2,2),guide('later')]),'now').article.id,'later')
  // A guide written and published at once was not in the list.
  assert.equal(following(before,entries([guide('new',1,1),guide('later'),guide('next')]),undefined).article.id,'later')
})

test('a waiting translation of the published guide comes before other guides, and an original before its translation',()=>{
  const languages = {en:{id:'dogs'},es:{id:'perros'}}
  const list = version => entries([guide('bikes'),guide('perros'),guide('dogs',1,version,{languages})])
  const offered = following(list(null),list(1),'dogs')
  assert.deepEqual([offered.article.id,offered.count],['perros',2])
  assert.equal(following(entries([guide('cars')]),list(null).slice(1),'cars').article.id,'dogs')
})

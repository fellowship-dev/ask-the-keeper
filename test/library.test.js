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
  // A translation answers for its guide.
  const languages = {en:{id:'dogs'},es:{id:'perros'}}
  const several = entries([guide('dogs',1,1,{languages}),guide('perros',1,1,{body:'Lleva bozal.'})])
  assert.deepEqual(names(find(several,'bozal')),['dogs'])
})

test('after a publish the next waiting draft down the list is offered, then round from the top',()=>{
  const before = entries([guide('later'),guide('now',2,1),guide('live',1,1),guide('next'),guide('last')])
  // A published guide moves to the top.
  const after = entries([guide('now',2,2),guide('later'),guide('live',1,1),guide('next'),guide('last')])
  const offered = following(before,after,'now')
  assert.deepEqual([offered.article.id,offered.count],['next',3])
  assert.equal(following(before,entries([guide('later'),guide('now',2,2),guide('last',1,1)]),'now').article.id,'later')
  assert.equal(following(before,entries([guide('later',1,1),guide('now',2,2)]),'now'),null)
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

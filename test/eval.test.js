import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluate,accepted} from '../scripts/eval-suggest.mjs'

const catalog = {signals:{},articles:[
  {id:'1',slug:'change-sailing',title:'Change your sailing',body:'Open your booking and choose another departure.',keywords:'rebook reschedule',category:'Tickets'},
  {id:'2',slug:'find-ticket',title:'Where is my boarding pass?',body:'Look for the confirmation email.',keywords:'ticket lost',category:'Tickets'}
]}

test('a labelled question set reports reached guides and misleading suggestions separately',()=>{
  const result = evaluate(catalog,[
    {query:'How do I change my sailing?',expect:'change-sailing'},
    {query:'I lost my boarding pass',expect:'find-ticket'},
    {query:'Where is my boarding pass?',expect:'change-sailing'},
    {query:'Can I bring a kayak?',expect:null},
    {query:'Change the boarding pass on my sailing',expect:null}
  ])
  assert.deepEqual([result.answerable,result.hits,result.controls,result.misleading],[3,2,2,1])
  assert.deepEqual(result.rows.map(r=>r.pass),[true,true,false,true,false])
  assert.deepEqual(result.rows[2].slugs,['find-ticket'])
  assert.equal(accepted(result),false)
  assert.equal(accepted(result,0.6),true)
  assert.equal(accepted(result,0.6,0),false)
  assert.equal(accepted(evaluate(catalog,[{query:'Can I bring a kayak?',expect:null}])),false)
})

test('a case file with a missing or misspelled label is refused, not counted as a pass',()=>{
  for (const cases of [[],{},[{query:'Can I bring a kayak?'}],[{query:'Lost pass',expected:'find-ticket'}],
    [{query:'',expect:null}],[{query:'Lost pass',expect:''}],[null]]) {
    assert.throws(()=>evaluate(catalog,cases),TypeError,JSON.stringify(cases))
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {review} from '../scripts/review-guides.mjs'

test('private review tracks changed decisions, publication and rendered links',()=>{
  const sources = {cutoff:{revision:1, rationale:'private reason'}}
  const guides = {move:{updated:10,verified:{cutoff:1}},pass:{updated:9,verified:{cutoff:1}}}
  const articles = [{slug:'move',updated:10,body:'[Pass](/a/pass?from=guide#section-2) `[Code](/a/example)`'},
    {slug:'pass',updated:9,body:'See the pass.'}]
  const check = ()=>review({sources,guides},{articles})
  assert.deepEqual(check(),[])
  sources.cutoff.revision++
  assert.deepEqual(check().map(r=>r.reason),['source-changed','source-changed'])
  sources.cutoff.supersededBy='policy'
  articles[1].updated=11
  assert.deepEqual(check().map(r=>r.reason),['superseded','review-link','article-changed','superseded'])
  guides.move.reviewedLinks = {pass:11}
  assert(!check().some(r=>r.reason==='review-link'))
  articles.pop()
  delete sources.cutoff
  assert.deepEqual(check().map(r=>r.reason),['missing-source','broken-link','unpublished'])
  delete guides.move
  assert.equal(check()[0].reason,'missing-evidence')
  assert(!JSON.stringify(check()).includes('private reason'))
})

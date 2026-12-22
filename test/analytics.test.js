import test from 'node:test'
import assert from 'node:assert/strict'
import {topics,topicFor} from '../public/topics.js'

test('only fixed topic labels leave the browser, even on an unfamiliar search',()=>{
  for (const [query,label] of [
    ['¿Cómo me cobran por firma?', 'billing'],
    ['Límite de tamaño por PDF', 'limits'],
    ['online certificate', 'certificate'],
    ['API webhooks', 'integration'],
    ['help', 'support'],
    ['123-455-6567', 'other'],
    ['me@example.org', 'other'],
    ['__proto__', 'other']
  ]) {
    assert.equal(topicFor(query),label)
    assert.ok(topics.includes(label))
  }
})

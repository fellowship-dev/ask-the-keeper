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

test('German words reach the same topics on a German page and change nothing anywhere else',()=>{
  for (const [query,label] of [
    ['Was kostet die Überfahrt?', 'billing'], ['Rechnung herunterladen', 'billing'], ['Gebühr', 'billing'], ['Gebuehren', 'billing'],
    ['Passwort vergessen', 'access'], ['Ich kann mich nicht anmelden', 'access'],
    ['Einladung erneut senden', 'invitation'], ['Fahrkarte herunterladen', 'download'], ['Bordkarte heruntergeladen', 'download'],
    ['Maximale Größe', 'limits'], ['Dokument unterschreiben', 'signing'], ['Vorlage', 'documents'],
    ['Fehlermeldung', 'support'], ['Störung', 'support'], ['Fahrrad mitnehmen', 'other']
  ]) {
    assert.equal(topicFor(query,'de'),label,query)
    if (!['Maximale Größe'].includes(query)) for (const lang of [undefined,'en','es']) assert.equal(topicFor(query,lang),'other',query)
  }
  for (const query of ['¿Cómo me cobran por firma?','Límite de tamaño por PDF','online certificate','API webhooks','help','123-455-6567','straße']) {
    for (const lang of ['en','es']) assert.equal(topicFor(query,lang),topicFor(query),query)
  }
  assert.equal(topicFor('PDF Login','de'),'access')
})

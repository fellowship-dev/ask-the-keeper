import test from 'node:test'
import assert from 'node:assert/strict'
import { rank, suggest } from '../public/search.js'

const articles = [
  {id: 'tax', title: 'Facturación y pagos', category: 'Cuenta', keywords: 'facturas, cobro', body: 'Tu recibo incluye impuestos.', updated: 1},
  {id: 'card', title: 'Change your billing card', category: 'Billing', keywords: 'credit, debit', body: 'Edit payment details.', updated: 2},
  {id: 'history', title: 'Billing history', category: 'Billing', keywords: 'receipts, invoice', body: 'Download older invoices.', updated: 3},
  {id: 'email', title: 'Cambiar mi correo', category: 'Cuenta', keywords: 'email, dirección', body: 'Verifica tu correo electrónico.', updated: 4},
  {id: 'account', title: 'Billing', category: 'Account', keywords: 'overview', body: 'Manage your billing preferences.', updated: 5},
]
const ids = (query, signals) => rank(articles, query, signals).map(article => article.id)

test('multilingual top results on distinct search intents', () => {
  const cases = [
    ['FACTURACION Y PAGOS', 'tax'], ['facturac', 'tax'],
    ['¿Cómo cambiar mi correo?', 'email'], ['direccion', 'email'],
    ['correo elec', 'email'], ['recibo impuestos', 'tax'],
    ['How do I change my card?', 'card'], ['debit', 'card'],
    ['billing hist', 'history'], ['invoice', 'history'],
    ['bililng history', 'history'], ['facturcion', 'tax'],
    ['facturaciion', 'tax'], ['facturazion', 'tax']
  ]
  for (const [query, expected] of cases) assert.equal(ids(query)[0], expected, query)
})

test('the words of an address find its guide, its generated ending does not', () => {
  const guides = [
    {id: 'resume', slug: 'resume-boarding', title: 'I closed the window before boarding', body: 'Open the link again.', updated: 1},
    {id: 'other', slug: 'window-seat-0fac1234', title: 'Choose a seat', body: 'See [resume](/a/resume-boarding).', updated: 2}
  ]
  const found = query => rank(guides, query).map(article => article.id)
  assert.deepEqual(found('How do I resume boarding?'), ['resume', 'other'])
  assert.equal(found('resume')[0], 'resume')
  assert.deepEqual(found('0fac1234'), [])
  assert.deepEqual(found('0fac'), [])
})

test('no result for nonsense, unrelated extra terms, or approximate short codes', () => {
  for (const query of ['kraken', 'billing kraken', '!!!', 'carr', 'tax', '💸']) {
    assert.deepEqual(ids(query), [], query)
  }
  assert.deepEqual(rank([{title: 'Error 12345'}], '12346'), [])
})

test('votes promote useful suggestions but never outrank a stronger match tier', () => {
  const votes = {card: {yes: 500}, account: {no: 500}, history: {no: 100}}
  assert.equal(ids('')[0], 'account')
  assert.equal(ids('  ', votes)[0], 'card')
  assert.equal(ids('billing', votes)[0], 'account')
  assert.equal(ids('bill')[0], 'account')
  assert.equal(ids('bill', votes)[0], 'card')
  const mixed = [{id: 'a', title: 'Cardinality'}, {id: 'b', title: 'Your card'}]
  assert.equal(rank(mixed, 'card', {a: {yes: 10000}, b: {no: 10000}})[0].id, 'b')
})

test('repeated searches respect edits and unpublishing without mutating input', () => {
  const post = {...articles[1]}
  const inputs = Object.freeze([post, articles[3]])
  assert.equal(rank(inputs, 'card')[0], post)
  post.title = 'New title'
  assert.deepEqual(rank(inputs, 'card'), [])
  assert.equal(rank(inputs, 'new')[0], post)
  assert.deepEqual(rank([], 'new'), [])
  assert.equal(inputs[0], post)
})

test('hundreds of articles, incremental query benchmark', t => {
  const corpus = Array.from({length: 400}, (_, id) => ({
    id, title: 'Article ' + id, keywords: 'setup, guides',
    body: 'Learn to configure your account. '.repeat(20), updated: id
  }))
  const start = performance.now()
  for (const query of ['a', 'ar', 'art', 'arti', 'article', 'article 37', 'article 378']) {
    assert.ok(rank(corpus, query).length)
  }
  assert.equal(rank(corpus, 'article 378')[0].id, 378)
  t.diagnostic('400 articles / 8 queries: ' + (performance.now() - start).toFixed(2) + ' ms')
})

test('naming English or Spanish changes no result', () => {
  const queries = ['FACTURACION Y PAGOS', 'facturac', '¿Cómo cambiar mi correo?', 'direccion', 'correo elec', 'recibo impuestos',
    'How do I change my card?', 'debit', 'billing hist', 'invoice', 'bililng history', 'facturcion', 'facturaciion', 'facturazion',
    'kraken', 'billing kraken', '!!!', 'carr', 'tax', '💸', '', '  ', 'billing', 'bill', 'de la', 'my',
    'I still need help with my billing card please', 'quiero cambiar otra vez mi correo por favor', 'necesito ayuda con facturas y correo']
  const votes = {card: {yes: 500}, account: {no: 500}, history: {no: 100}}
  for (const query of queries) {
    for (const signals of [undefined, votes]) {
      const expected = rank(articles, query, signals)
      const suggested = suggest({articles, signals}, query)
      for (const lang of ['en', 'es']) {
        assert.deepEqual(rank(articles, query, signals, lang), expected, query)
        assert.deepEqual(suggest({articles, signals}, query, undefined, lang), suggested, query)
      }
    }
  }
  assert.equal(rank(articles, 'How do I change my card?', undefined, 'es')[0].id, 'card')
  assert.equal(suggest({articles}, 'necesito ayuda con facturas y correo', undefined, 'en').length, 0)
  assert.equal(suggest({articles}, 'quiero cambiar otra vez mi correo por favor', undefined, 'en')[0].id, 'email')
})

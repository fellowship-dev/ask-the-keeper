import test from 'node:test'
import assert from 'node:assert/strict'
import { rank, suggest, words } from '../public/search.js'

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
  assert.deepEqual(found('How do I resume boarding?'), ['resume'])
  assert.equal(found('resume')[0], 'resume')
  assert.deepEqual(found('0fac1234'), [])
  assert.deepEqual(found('0fac'), [])
})

test('the address of a link or picture is not a word of the guide, and the words of the link are', () => {
  const guides = [
    {id: 'pets', slug: 'pets', title: 'Can my dog travel with me?', body: 'Dogs travel on deck.', updated: 1},
    {id: 'fares', slug: 'fares', title: 'What does a crossing cost?', updated: 2,
      body: 'See [the rules for animals](/a/pets#section-2) and [luggage](https://ferry.example/suitcase).\n\n![The price board](/media/harbour.webp)\n\nType `](/a/kennel)`.'}
  ]
  const found = query => rank(guides, query).map(article => article.id)
  assert.deepEqual(found('pets'), ['pets'])
  for (const query of ['section', 'suitcase', 'https', 'media', 'harbour', 'webp']) assert.deepEqual(found(query), [], query)
  // Code shows as it is written, so its words count.
  for (const query of ['rules for animals', 'luggage', 'price board', 'kennel']) assert.deepEqual(found(query), ['fares'], query)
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

test('the reader is offered guides for one word of a title or search term, a ticket form is not', () => {
  const guides = {
    en: [
      {id: 'pets', title: 'Can I bring my dog?', category: 'On board', keywords: 'pets, leash', body: 'Dogs stay on a leash on the open deck.', updated: 1},
      {id: 'bags', title: 'How much luggage can I take?', category: 'Before you travel', keywords: 'suitcase, bags', body: 'Two bags for each passenger. The kiosk sells labels.', updated: 2},
      {id: 'refund', title: 'When does my refund arrive?', category: 'Tickets', keywords: 'money back, card', body: 'Within five days.', updated: 3}
    ],
    es: [
      {id: 'pets', title: '¿Puedo llevar a mi perro?', category: 'A bordo', keywords: 'mascotas, correa', body: 'Los perros viajan con correa en la cubierta.', updated: 1},
      {id: 'bags', title: '¿Cuánto equipaje puedo llevar?', category: 'Antes de viajar', keywords: 'maleta, unos', body: 'Dos bultos por pasajero. El quiosco vende etiquetas.', updated: 2},
      {id: 'refund', title: '¿Cuándo llega mi reembolso?', category: 'Pasajes', keywords: 'devolución', body: 'En cinco días.', updated: 3},
      {id: 'password', title: '¿Cómo cambio mi contraseña?', category: 'Cuenta', keywords: 'clave', body: 'En la página de tu cuenta.', updated: 4},
      {id: 'cancelled', title: '¿Por qué se canceló mi viaje?', category: 'Pasajes', keywords: 'tormenta, meses, días', body: 'El viento decide.', updated: 5}
    ],
    de: [
      {id: 'pets', title: 'Darf mein Hund mitfahren?', category: 'An Bord', keywords: 'Haustier, Leine', body: 'Hunde bleiben an der Leine auf dem Deck.', updated: 1},
      {id: 'bags', title: 'Wie viel Gepäck darf ich mitnehmen?', category: 'Vor der Reise', keywords: 'Koffer', body: 'Zwei Stück pro Person. Der Kiosk verkauft Anhänger.', updated: 2},
      {id: 'refund', title: 'Wann kommt meine Erstattung?', category: 'Fahrkarten', keywords: 'Geld, Abos, Tage', body: 'Innerhalb von fünf Tagen.', updated: 3},
      {id: 'food', title: 'Was gibt es an Bord zu essen?', category: 'An Bord', keywords: 'Imbiss', body: 'Suppe und Brot.', updated: 4}
    ]
  }
  for (const [lang, query, expected] of [
    ['en','Is a dog permitted?',['pets']], ['en','suitcase too heavy',['bags']], ['en','reimbursement for my refun',['refund']],
    ['es','perro permitido',['pets']], ['es','maleta demasiado pesada',['bags']], ['es','demora del reembolso',['refund']],
    ['de','Ist ein Hund erlaubt?',['pets']], ['de','Koffer zu schwer',['bags']], ['de','Gepäck zu schwer',['bags']], ['de','Gepaeck zu schwer',['bags']],
    // The plural of three letters counts.
    ['en','pet carrier size',['pets']], ['en','bag too heavy',['bags']],
    ['es','cada mes',['cancelled']], ['es','un día entero',['cancelled']], ['es','uno solo',[]],
    ['de','Abo beenden',['refund']], ['de','Tag wechseln',[]],
    // A word only in the text of an answer is no reason to offer it.
    ['en','kiosk opening hours',[]], ['es','horario del quiosco',[]], ['de','Kiosk Uhrzeiten',[]],
    // A function word is no reason either, and neither are three letters that begin another word.
    ['en','When is the museum open?',[]], ['es','¿Puedo pagar con tarjeta?',[]], ['es','¿Por qué no?',[]], ['de','Gibt es ein Museum?',[]],
    ['en','car hire nearby',[]],
    // Only filler, or no guide at all.
    ['en','please help me again',[]], ['es','necesito ayuda por favor',[]], ['de','bitte nochmal helfen',[]],
    ['en','drone photography permit',[]], ['es','fotografía con dron',[]], ['de','Drohne fliegen lassen',[]]
  ]) {
    const articles = guides[lang]
    assert.deepEqual(rank(articles, query, undefined, lang), [], query)
    assert.deepEqual(suggest({articles}, query, undefined, lang, {oneWord: true}).map(a => a.id), expected, query)
    assert.deepEqual(suggest({articles}, query, undefined, lang), [], query)
  }
  // Guides with two of the words stand alone: "refund" adds nothing to them.
  const two = 'dog leash rules and a refund'
  assert.deepEqual(suggest({articles: guides.en}, two, undefined, 'en', {oneWord: true}).map(a => a.id), ['pets'])
  assert.deepEqual(suggest({articles: guides.en}, two, undefined, 'en').map(a => a.id), ['pets'])
})

test('a plural finds the singular a guide uses, as the whole word', () => {
  const guides = {
    en: [
      {id: 'pets', title: 'Can I bring my dog?', keywords: 'pet', body: 'Show the pass at the gate.', updated: 1},
      {id: 'photo', title: 'Add a picture to your pass', keywords: 'photo', body: 'Use a light background.', updated: 2},
      {id: 'group', title: 'Travel with a school', keywords: 'bus', body: 'Send the pictures of all pupils. Every teacher rides free.', updated: 3}
    ],
    es: [
      {id: 'paint', title: '¿De qué color es la entrada?', keywords: 'red', body: 'Cada muelle tiene un cartel.', updated: 1},
      {id: 'photo', title: 'Agrega una imagen a tu pase', keywords: 'foto', body: 'Usa un fondo claro.', updated: 2},
      {id: 'group', title: 'Viaja con un colegio', keywords: 'votos', body: 'Envía las imágenes de los alumnos.', updated: 3}
    ],
    de: [{id: 'left', title: 'Der Link zur Bordkarte', keywords: '', body: 'Das Auto steht im Hafen.', updated: 1}]
  }
  const found = (lang, query) => rank(guides[lang], query, undefined, lang).map(article => article.id)
  for (const [lang, query, expected] of [
    // The title comes before a text that has the plural itself.
    ['en','pictures',['photo','group']], ['es','imágenes',['photo','group']],
    ['en','dogs',['pets']], ['en','buses',['group']], ['es','colores',['paint']], ['es','redes',['paint']],
    // In the text of an answer too.
    ['en','teachers',['group']], ['es','carteles',['paint']],
    // Not a guide one typo away before the one with the singular.
    ['es','fotos',['photo','group']],
    // Two letters are no word to go back to. German has no such rule.
    ['en','ats',[]], ['de','Autos',[]]
  ]) assert.deepEqual(found(lang, query), expected, query)
  // One word is enough for the reader's page in the plural too.
  assert.deepEqual(suggest({articles: guides.es}, 'colores fosforescentes', undefined, 'es', {oneWord: true}).map(a => a.id), ['paint'])
})

test('words of a whole sentence that say nothing about a guide are not required', () => {
  const guides = [
    {id: 'pass', title: 'How do I change my pass?', keywords: 'pase, cambiar', body: 'Open My trips.', updated: 1},
    {id: 'rules', title: 'Conditions of carriage', body: 'There is a pass. You should have it. Why? It can\'t change. Hay un pase, lo tiene cada persona y lo tienen los grupos. Puedes cambiar.', updated: 2}
  ]
  for (const query of ['Why should I have a pass?', 'Is there a pass?', "Why can't I change my pass?", 'Why can’t I change my pass?', '¿Hay un pase?', '¿Lo puedo cambiar?', '¿Tiene pase?', '¿Tienen un pase?']) {
    for (const lang of ['en', 'es']) assert.equal(rank(guides, query, undefined, lang)[0]?.id, 'pass', query)
  }
  // Alone they are still a search.
  assert.deepEqual(rank(guides, 'why').map(article => article.id), ['rules'])
})

test('e-mail and email are one word, and mail still finds the one with a hyphen', () => {
  const guides = [
    {id: 'one', title: 'Change my email', body: 'Open your account.', updated: 1},
    {id: 'two', title: 'The pass did not arrive', body: 'Look for our E-Mail or for two e-mails.', updated: 2}
  ]
  for (const lang of ['en', 'es', 'de']) {
    const found = query => rank(guides, query, undefined, lang).map(article => article.id)
    for (const query of ['email', 'e-mail', 'E-Mail', 'e\u2011mail']) assert.deepEqual(found(query), ['one', 'two'], lang+' '+query)
    for (const query of ['mail', 'mails', 'emails', 'e-mails']) assert(found(query).includes('two'), lang+' '+query)
    assert.equal(rank(guides, 'Change my e-mail', undefined, lang)[0].id, 'one')
  }
  assert.deepEqual(words('The one-mail boat'), ['the', 'one', 'mail', 'boat'])
})

test('a typo never leads to a word with a digit', () => {
  assert.deepEqual(rank([{title: 'Gate harbour1'}], 'harbours'), [])
  assert.equal(rank([{title: 'Gate harbour'}], 'harbuor').length, 1)
})

// Fictional ferry guides in German.
const german = [
  {id: 'plan', title: 'Was passiert bei einer Fahrplanänderung?', category: 'Fahrkarten', keywords: 'Verspätung, Ausfall', body: 'Wir schreiben Ihnen eine E-Mail mit der neuen Abfahrtszeit.', updated: 1},
  {id: 'pier', title: 'Wo liegt der Anleger an der Hafenstraße?', category: 'Am Anleger', keywords: 'Parkplatz, Fußweg', body: 'Der Anleger liegt am Ende der Hafenstraße. Vom Parkplatz sind es fünf Minuten zu Fuß.', updated: 2},
  {id: 'bike', title: 'Kann ich ein Fahrrad mitnehmen?', category: 'An Bord', keywords: 'Räder, Gepäck', body: 'Wählen Sie bei der Buchung **Fahrrad hinzufügen**. Pro Überfahrt gibt es sechs Stellplätze.', updated: 3},
  {id: 'now', title: 'Aktuelle Abfahrten', category: 'Fahrkarten', keywords: 'heute, aktuell', body: 'Die Abfahrten von heute stehen unter **Meine Reisen**.', updated: 4},
  {id: 'refund', title: 'Wann erhalte ich meine Rückerstattung?', category: 'Fahrkarten', keywords: 'Geld zurück', body: 'Die Gutschrift erscheint nach drei bis fünf Werktagen auf Ihrer Karte. Den aktuellen Stand sehen Sie unter **Meine Reisen**.', updated: 5},
  {id: 'lake', title: 'Parken an der Seestrasse', category: 'Am Anleger', keywords: 'Parkhaus, Nachtgebuehr', body: 'Das Parkhaus an der Seestrasse ist über Nacht geöffnet.', updated: 6},
  {id: 'change', title: 'Änderung einer Buchung', category: 'Fahrkarten', keywords: 'umbuchen', body: 'Öffnen Sie **Meine Reisen** und wählen Sie eine andere Abfahrt.', updated: 7}
]
const within = (query, lang) => rank(german, query, undefined, lang).map(article => article.id)
const found = query => within(query, 'de')

test('German reads ß as ss and an umlaut as ae, oe or ue, whichever way the guide or the question spells it', () => {
  for (const [query, expected] of [
    ['Hafenstraße', 'pier'], ['Hafenstrasse', 'pier'], ['HAFENSTRASSE', 'pier'], ['Fussweg', 'pier'], ['Fuß', 'pier'], ['fuss', 'pier'],
    ['Seestrasse', 'lake'], ['Seestraße', 'lake'],
    ['Rückerstattung', 'refund'], ['Rueckerstattung', 'refund'], ['Ruckerstattung', 'refund'], ['zurueck', 'refund'],
    ['Überfahrt', 'bike'], ['Ueberfahrt', 'bike'], ['uberfahrt', 'bike'], ['Raeder', 'bike'], ['Stellplaetze', 'bike'],
    // A guide written with ue is one letter from the folded question. Typo matching in titles and keywords finds it.
    ['Nachtgebühr', 'lake']
  ]) assert.deepEqual(found(query), [expected], query)
  assert.deepEqual(found('über'), ['lake', 'bike'])
  // Outside German none of these rules exist.
  for (const lang of [undefined, 'en', 'es']) {
    for (const query of ['Hafenstrasse', 'Seestraße', 'Ueberfahrt', 'Stellplaetze', 'Fussweg']) assert.deepEqual(within(query, lang), [], query)
  }
})

test('a question is never respelled, so aktuell stays one word', () => {
  assert.deepEqual(found('aktuell'), ['now', 'refund'])
  assert.deepEqual(found('Aktuelle Abfahrten'), ['now'])
  assert.deepEqual(found('aktuelle Abfahrt'), ['now'])
  // The text of a guide matches whole words and their beginnings only, so a respelled question would find nothing.
  assert.deepEqual(found('aktuellen Stand'), ['refund'])
})

test('a German compound answers the word inside it, below a guide that starts with that word', () => {
  assert.deepEqual(found('Fahrplan'), ['plan'])
  assert.deepEqual(found('Änderung'), ['change', 'plan'])
  assert.deepEqual(found('Aenderung'), ['change', 'plan'])
  assert.deepEqual(found('Änder'), ['change', 'plan'])
  assert.deepEqual(found('Fahrplan Änderung'), ['plan'])
  assert.deepEqual(found('Abfahrtszeit Änderung'), ['plan'])
  // Four letters are too few, and a topic or the text is no place to look inside words.
  assert.deepEqual(found('plan'), [])
  assert.deepEqual(found('karten'), [])
  assert.deepEqual(found('schrift'), [])
  for (const lang of [undefined, 'en', 'es']) assert.deepEqual(within('Änderung', lang), ['change'])
})

test('German questions lose German filler only, and conversation needs two clues', () => {
  assert.deepEqual(found('Kann ich mein Fahrrad mitnehmen?'), ['bike'])
  assert.deepEqual(found('Wo ist der Anleger?'), ['pier', 'lake'])
  assert.deepEqual(found('die Rückerstattung'), ['refund'])
  assert.deepEqual(found('wie kann ich'), [])
  const ask = (query, lang = 'de') => suggest({articles: german}, query, undefined, lang).map(article => article.id)
  assert.deepEqual(ask('Hallo, ich möchte bitte mein Fahrrad und Gepäck mitnehmen'), ['bike'])
  assert.deepEqual(ask('Wann wird die Rückerstattung auf meine Karte gebucht?'), ['refund'])
  assert.deepEqual(ask('Hallo, ich brauche bitte Hilfe'), [])
  assert.deepEqual(ask('der die das'), [])
  // English keeps its own filler: "die", "hat" and "will" are words of a question, and German ones are not dropped.
  const english = [{id: 'will', title: 'Will the hat die?', body: 'No.', updated: 1}, {id: 'hat', title: 'Hat sizes', body: 'Small.', updated: 2}]
  for (const lang of [undefined, 'en', 'es']) {
    assert.deepEqual(rank(english, 'will the hat die', undefined, lang).map(a => a.id), ['will'])
    assert.deepEqual(rank(english, 'the hat', undefined, lang).map(a => a.id), ['hat', 'will'])
    assert.deepEqual(rank(english, 'will sizes', undefined, lang), [])
    assert.deepEqual(within('Wo ist der Anleger?', lang), [])
  }
  assert.deepEqual(rank(english, 'will sizes', undefined, 'de').map(a => a.id), ['hat'])
})

// More of the fictional ferry: words that sit inside other words, and questions with reflexive verbs.
const harbour = [
  {id: 'menu', title: 'Speisekarte an Bord', category: 'An Bord', keywords: 'Essen, Getränke', body: 'Das Bordbistro ist auf jeder Überfahrt geöffnet.', updated: 1},
  {id: 'fares', title: 'Preise und Tarife', category: 'Fahrkarten', keywords: 'Kosten', body: 'Kinder unter sechs Jahren zahlen nichts.', updated: 2},
  {id: 'hike', title: 'Wanderung auf der Insel', category: 'Ausflüge', keywords: 'Rundweg', body: 'Der Rundweg beginnt am Anleger.', updated: 3},
  {id: 'forgot', title: 'Passwort vergessen', category: 'Kundenkonto', keywords: 'zurücksetzen', body: 'Wir schicken Ihnen einen Link.', updated: 4},
  {id: 'pay', title: 'Welche Zahlungsverfahren gibt es?', category: 'Fahrkarten', keywords: 'Kreditkarte, Lastschrift', body: 'Sie zahlen mit Karte oder per Lastschrift.', updated: 5},
  {id: 'login', title: 'Im Kundenkonto anmelden', category: 'Kundenkonto', keywords: 'Login, einloggen', body: 'Öffnen Sie die Anmeldeseite.', updated: 6},
  {id: 'plan', title: 'Was passiert bei einer Fahrplanänderung?', category: 'Fahrkarten', keywords: 'Verspätung, Ausfall', body: 'Wir schreiben Ihnen eine E-Mail.', updated: 7},
  {id: 'ferry', title: 'Welche Fähre nimmt Autos mit?', category: 'An Bord', keywords: 'Autofähre', body: 'Die Autofähre legt stündlich ab.', updated: 8},
  {id: 'dog', title: 'Hunde an Bord', category: 'An Bord', keywords: 'Hund, Leine', body: 'Bitte nehmen Sie eine kurze Leine mit.', updated: 9}
]
const moored = (query, lang) => rank(harbour, query, undefined, lang).map(article => article.id)
const docked = query => moored(query, 'de')

test('a German question with a reflexive verb or a negation finds its guide', () => {
  for (const [query, expected] of [
    ['Wie kann ich mich anmelden?', 'login'], ['Wo kann ich mich anmelden', 'login'], ['Ich kann mich nicht einloggen', 'login'],
    ['Wie melde ich mich an?', 'login'], ['Wo kann man sich einloggen?', 'login'], ['Können wir uns im Kundenkonto anmelden?', 'login'],
    ['Wie kann ich mir das Passwort zurücksetzen?', 'forgot'], ['Wie setze ich mein Passwort zurück, wenn ich es vergessen habe?', 'forgot'],
    ['Login für dich und dir', 'login'], ['Darf mein Hund auch mit?', 'dog'], ['Soll der Hund an die Leine?', 'dog'],
    ['Ist das auch die Autofähre?', 'ferry'], ['Kein Login?', 'login']
  ]) assert.deepEqual(docked(query), [expected], query)
  assert.deepEqual(suggest({articles: harbour}, 'Hallo, ich kann mich leider nicht im Kundenkonto einloggen', undefined, 'de').map(article => article.id), ['login'])
  // The pronouns are German filler only.
  for (const lang of [undefined, 'en', 'es']) assert.deepEqual(moored('Wie kann ich mich anmelden?', lang), [])
})

test('a German word is found inside a compound only where it starts one of its parts', () => {
  for (const [query, expected] of [
    ['Fahrplan', ['plan']], ['Änderung', ['plan']], ['Aenderung', ['plan']], ['Anderung', ['plan']],
    ['Karte', ['pay', 'menu']], ['Speise', ['menu']], ['Verfahren', ['pay']], ['melde', ['login']], ['Konto', ['login']],
    // One or two consonants before the word are the start of another word.
    ['Reise', []], ['reisen', []],
    // After ver-, zer-, ent- or emp- comes a stem, and its first consonants belong to it.
    ['Essen', ['menu']],
    // A typed umlaut is an umlaut in the guide.
    ['Fähre', ['ferry']], ['Faehre', ['ferry']]
  ]) assert.deepEqual(docked(query), expected, query)
  assert.deepEqual(suggest({articles: harbour}, 'Fähre Zahlung heute', undefined, 'de'), [])
  assert.deepEqual(docked('Lastschrfit'), ['pay'])
  // Outside German a missing first letter is still a typo, and no word is looked for inside another.
  for (const lang of [undefined, 'en', 'es']) {
    assert.deepEqual(moored('Reise', lang), ['fares'])
    assert.deepEqual(moored('Karte', lang), ['pay'])
    assert.deepEqual(moored('Anderung', lang), ['hike'])
  }
})

test('without German every result is the one the release before German gave', async () => {
  const before = await import('./frozen/search-302068e.js')
  // That release also searched the addresses of links, so these guides have none.
  const guides = [
    {id: 'resume', slug: 'resume-boarding', title: 'I closed the window before boarding', body: 'Open the link again.', updated: 1},
    {id: 'other', slug: 'window-seat-0fac1234', title: 'Choose a seat', body: 'See resume.', updated: 2}
  ]
  const corpus = Array.from({length: 40}, (_, id) => ({id, title: 'Article ' + id, keywords: 'setup, guides', body: 'Learn to configure your account.', updated: id}))
  const queries = ['FACTURACION Y PAGOS', 'facturac', '¿Cómo cambiar mi correo?', 'direccion', 'correo elec', 'recibo impuestos',
    'How do I change my card?', 'debit', 'billing hist', 'invoice', 'bililng history', 'facturcion', 'facturaciion', 'facturazion',
    'kraken', 'billing kraken', '!!!', 'carr', 'tax', '💸', '', '  ', 'billing', 'bill', 'de la', 'my', 'card',
    'I still need help with my billing card please', 'quiero cambiar otra vez mi correo por favor', 'necesito ayuda con facturas y correo',
    'How do I resume boarding?', 'resume', '0fac1234', '0fac', 'window', 'a', 'art', 'article 37', 'setup guides',
    'die hat will', 'Hafenstraße', 'Hafenstrasse', 'Seestraße', 'Änderung', 'Aenderung', 'über', 'ueber', 'Rueckerstattung', 'Fahrplan',
    'aktuell', 'Wo ist der Anleger?', 'Hallo, ich möchte bitte mein Fahrrad und Gepäck mitnehmen', 'ich brauche hilfe mit dem Fahrrad']
  const votes = {card: {yes: 500}, account: {no: 500}, history: {no: 100}, bike: {yes: 9}, plan: {no: 3}}
  let compared = 0
  for (const list of [articles, guides, corpus, german, [{title: 'Error 12345'}]]) {
    // German first, on the same objects, so an index kept from a German search cannot answer another language.
    rank(list, 'Änderung', votes, 'de')
    for (const query of queries) {
      for (const signals of [undefined, votes]) {
        const ranked = before.rank(list, query, signals)
        const suggested = before.suggest({articles: list, signals}, query)
        for (const lang of [undefined, 'en', 'es']) {
          assert.deepEqual(rank(list, query, signals, lang), ranked, query)
          assert.deepEqual(suggest({articles: list, signals}, query, undefined, lang), suggested, query)
          assert.equal(JSON.stringify(rank(list, query, signals, lang)), JSON.stringify(ranked), query)
          compared++
        }
      }
    }
  }
  assert.equal(compared, 5 * queries.length * 2 * 3)
})

test('the words in a table are found and its line of dashes is not indexed', () => {
  const fares = {id:'fares', title:'Fares', body:'| Route | Adult |\n| :--- | ---: |\n| Windward Cove | 12 |', updated:1}
  for (const query of ['windward','adult','12']) assert.deepEqual(rank([fares],query),[fares],query)
  for (const query of ['---',':---','|','colspan']) assert.deepEqual(rank([fares],query),[],query)
})

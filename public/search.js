import {withoutAddresses} from './format.js'

// Shared by the public reader and the Worker. No query leaves this process.
const index = new WeakMap()
// English and Spanish share each list. A help center in either language gets questions in both.
// German has its own. Shared, it would take "die", "hat" and "will" out of English questions.
const shared = (list, german, words = new Set(list.split(' '))) => ({en:words, es:words, de:new Set(german.split(' '))})
const noise = shared('a an and are can have should there why t do does for from how i in is my of on the to what where with you your como cual cuando de del donde el en es la las lo los hay mi mis para puedo que se tiene tienen un una y',
  'ab aber als am an auch auf aus bei bin bis da darf darfst das dass dem den der des dich die dir du duerfen durch durfen ein eine einem einen einer eines er es euch fuer fur habe haben hat ich ihm ihn ihnen ihr ihre ihrem ihren ihrer im in ist kann kannst kein keine keinen koennen konnen man mein meine meinem meinen meiner mich mir mit moechte moechten mochte mochten muss muessen mussen musst nach nicht ob oder sich sie sind soll sollen sollte sollten um und uns vom von wann was welche welcher welches wenn wer wie will willst wir wird wo wollen zu zum zur')
const listed = (lists, lang) => lists[lang] ?? lists.en

// "e-mail" is one word, spelled "email". A guide that says it also answers to "mail".
const hyphenMail = /(^|[^\p{L}\p{N}])e[-\u2010\u2011](mail\p{L}*)/giu

// German also reads ß as ss.
export function words(value, lang) {
  const folded = String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(hyphenMail, '$1e$2')
  return (lang === 'de' ? folded.replace(/ß/g, 'ss') : folded).match(/[\p{L}\p{N}]+/gu) ?? []
}

// A German article answers to both spellings of an umlaut: "über" is found as "uber" and as "ueber".
// Questions are left alone, or "aktuell" would turn into another word.
const umlauts = {ä:'ae', ö:'oe', ü:'ue'}
const spelledOut = (value, lang) => words(String(value ?? '').normalize('NFC').replace(/[äöü]/gi, letter => umlauts[letter.toLowerCase()]), lang)
const umlautsKept = (query, tokens, lang) => lang === 'de' ? spelledOut(query, lang) : tokens
function indexed(value, lang) {
  const plain = words(value, lang)
  const mail = words([...String(value ?? '').matchAll(hyphenMail)].map(match => match[2]).join(' '), lang)
  if (lang !== 'de') return [...plain, ...mail]
  return [...plain, ...spelledOut(value, lang).filter((word, i) => word !== plain[i]), ...mail]
}

export function fields(article, lang) {
  const german = lang === 'de'
  const values = [article.title, article.keywords, article.category, article.product, article.slug, article.body]
  const old = index.get(article)
  if (old && old.german === german && values.every((v, i) => old.values[i] === v)) return old
  const [title, keywords, category, product, slug] = values.slice(0, -1).map(value => indexed(value, lang))
  const entry = {
    values, german, title: words(article.title, lang).join(' '),
    // The address names the task. Generated endings contain digits and stay out.
    headings: [title, [...keywords, ...slug.filter(word => !/\d/.test(word))], category, product],
    // A link to another guide does not make this one about its address.
    body: new Set(indexed(withoutAddresses(article.body), lang))
  }
  index.set(article, entry)
  return entry
}

// One insertion, deletion, substitution, or adjacent transposition.
function near(a, b) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) {
    return a.length > b.length
      ? a.slice(i + 1) === b.slice(i)
      : a.slice(i) === b.slice(i + 1)
  }
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
}

const vowel = /[aeiouy]/
const prefixThenConsonants = /^(ver|zer|ent|emp)[^aeiouy]+$/
function startsLaterPart(word, term) {
  for (let at = word.indexOf(term, 2); at > 0; at = word.indexOf(term, at + 1)) {
    const before = word.slice(0, at)
    if (vowel.test(before) && !prefixThenConsonants.test(before)) return true
  }
  return false
}

const sameFirstLetter = (a, b) => a[0] === b[0]

function match(term, entry, typed, topicOnly) {
  // Keep misspellings out of short codes and numeric identifiers.
  const fuzzy = term.length >= 5 && !/\d/.test(term)
  let best = 0
  const limit = topicOnly ? 2 : entry.headings.length
  for (let i = 0; i < limit; i++) {
    for (const word of entry.headings[i]) {
      if (word === term) return 9 - i
      if (word.startsWith(term)) best = Math.max(best, 5 - i)
      // A German compound holds the word asked for: "Fahrplanänderung" answers "Änderung", below any prefix.
      else if (entry.german && fuzzy && i < 2 && startsLaterPart(word, typed)) best = Math.max(best, 1.5)
      else if (!best && fuzzy && !/\d/.test(word) && near(term, word) && (!entry.german || sameFirstLetter(term, word))) best = 1
    }
  }
  if (topicOnly) return best
  if (entry.body.has(term)) return 6
  if (best < 2 && term.length >= 3) {
    for (const word of entry.body) if (word.startsWith(term)) return 2
  }
  return best
}

function helpful({yes = 0, no = 0} = {}) {
  // Four neutral votes dampen the effect of a single click.
  return (yes - no) / (yes + no + 4)
}

// A bare definition question points to the site itself. Use the configured
// name in a definition title so another topic or a similarly named product cannot answer it.
const definition = {
  en: {lead:/^what (?:is|s) /, subject:/^(?:this|that|it)$/, continuation:/ and (?:what|how) /},
  es: {lead:/^que es /, subject:/^(?:esto|eso|aquello)$/, continuation:/ y (?:que|como) /},
  de: {lead:/^was ist /, subject:/^(?:das|dies|es)$/, continuation:/ und (?:was|wie) /}
}

function definitionQuestion(phrase, lang) {
  const rule = listed(definition,lang)
  return rule.lead.test(phrase) && rule.subject.test(phrase.replace(rule.lead,'')) ? rule : null
}

function introduction(articles, siteName, lang, rule) {
  const name = words(siteName, lang).join(' ')
  if (!name) return []
  return articles.filter(article => {
    // A title may continue with a second question or a subtitle.
    const first = article.title.replace(/^[¿¡]+/, '').split(/[?!,:;–—]/,1)[0]
    const title = words(first,lang).join(' ')
    return rule.lead.test(title) && title.replace(rule.lead,'').split(rule.continuation,1)[0] === name
  })
}

/**
 * Pass published articles of one language only. Signals map article ids to {yes, no} counts.
 * Every meaningful query term must match. Empty searches suggest popular articles.
 * A lone public result for one term needs a match in its title, search terms or address.
 */
export function rank(articles, query = '', signals = {}, lang, {publicQuery = false, siteName} = {}) {
  const tokens = words(query, lang)
  if (!tokens.length && String(query).trim()) return []
  const phrase = tokens.join(' ')
  const rule = publicQuery && definitionQuestion(phrase, lang)
  if (rule) {
    return introduction(articles, siteName, lang, rule)
  }
  const terms = [...new Set(tokens.filter(word => !listed(noise,lang).has(word)))]
  if (!terms.length && tokens.length) terms.push(...new Set(tokens))
  const typed = umlautsKept(query, tokens, lang)

  const results = []
  for (const article of articles) {
    let tier = 0
    let score = helpful(signals[article.id])
    if (terms.length) {
      const entry = fields(article, lang)
      if (entry.title === phrase) tier = 4
      else {
        tier = 3
        let weight = 0
        for (const term of terms) {
          const value = match(term, entry, typed[tokens.indexOf(term)])
          if (!value) { tier = 0; break }
          tier = Math.min(tier, value === 1 ? 1 : value < 6 ? 2 : 3)
          weight += value
        }
        if (!tier) continue
        score += weight / terms.length
      }
    }
    results.push({article, tier, score})
  }
  if (publicQuery && terms.length === 1 && results.length === 1) {
    const [term] = terms
    const entry = fields(results[0].article,lang)
    if (entry.title !== phrase && !match(term,entry,typed[tokens.indexOf(term)],true)) return []
  }
  return results.sort((a, b) => b.tier - a.tier || b.score - a.score ||
    b.article.updated - a.article.updated || String(a.article.id).localeCompare(String(b.article.id)))
    .map(result => result.article)
}

// A support question often includes words the article never uses. Keep strict
// search first, then require at least two independent clues for partial matches.
const conversational = shared('me my again please still another asks just want need otra otro otras otros vez pide quiero necesito favor todavia tengo hacer hago ayuda pueden podrias',
  'bitte danke hallo nochmal noch wieder immer schon brauche brauchen moechte mochte wollen wuerde wurde koennte konnte gerne mal einfach leider hilfe helfen mache machen geht')

// Function words say nothing about a guide when one word is all there is. They count as clues elsewhere, so a form
// keeps its answers. Contractions leave the pieces "s", "ll" or "don".
const grammar = shared('when who which it this that these those here he she him her his they them their we us our if or but not no than then so as at by into about after before over under without be am been was were will would could may might must did has had get got much many some any all too very also only just now s m d ll ve re don dont doesn doesnt didn didnt isn isnt cant ' +
  'yo tu tus su sus nos le les te si ni o u e pero por porque con sin sobre entre hasta desde hacia segun al este esta esto estos estas ese esa eso esos esas aqui ahi alli quien quienes cuales cuanto cuanta cuantos cuantas uno unos unas muy mas menos mucho mucha muchos muchas todo toda todos todas algo algun alguna nada ser son era fue estan estoy ha han puede debo debe ya tambien solo cada antes despues usted ustedes',
  'dieser diese dieses diesem diesen jeder jede jedes alle alles etwas nichts jemand sein seine seinen seiner unser unsere euer eure wem wen wessen warum wieso weshalb woher wohin womit wieviel viel viele mehr weniger sehr so nur doch also denn dann weil damit falls hier dort jetzt gibt gab war waren wurden werden hatte hatten seid ohne gegen seit vor unter hinter neben zwischen wegen uber ueber wahrend waehrend bevor nachdem beim ins ans')

// "pets" for "pet", "buses" for "bus", and in Spanish "redes" for "red". German plurals such as "Tage" look too much like other words.
const isPlural = (word, term, lang) => word===term+'s' || (word===term+'es' && (lang==='es' ? /[^aeiou]$/ : /[sxz]$/).test(term))

// The title or the search terms hold the word, whole or as a beginning. Three letters begin too many
// other words to be the only reason for a guide, so only their plural counts: "car" is not "card".
const names = (article, term, lang) => !listed(grammar,lang).has(term) && fields(article,lang).headings.slice(0,2).flat()
  .some(word => word===term || (term.length>=4 ? word.startsWith(term) : term.length===3 && isPlural(word,term,lang)))

// `oneWord` keeps weak one-word matches and also offers guides named by one clue in a longer question.
// The reader asks for it, where the page calls them a guess. A ticket form never does.
export function suggest({articles,signals,site}, query, product, lang = site?.locale, {oneWord = false} = {}) {
  const scope = product===undefined ? articles : articles.filter(a=>a.product===product)
  const tokens = words(query,lang)
  const terms = [...new Set(tokens.filter(t=>!listed(noise,lang).has(t)))]
  const isDefinition = definitionQuestion(tokens.join(' '),lang)
  if (!terms.length && !isDefinition) return []
  const strict = rank(scope,query,signals,lang,{publicQuery:true,siteName:site?.name})
  if (strict.length || isDefinition) return strict.slice(0,3)
  if (terms.length<2) return oneWord ? rank(scope,query,signals,lang).slice(0,3) : []
  const typed = umlautsKept(query,tokens,lang)
  const clues = terms.filter(term=>!listed(conversational,lang).has(term)).slice(0,16)
  const scores = new Map()
  for (const term of clues) {
    rank(scope,typed[tokens.indexOf(term)],signals,lang).forEach((article,i)=>{
      const result = scores.get(article) ?? {article,count:0,score:0,named:false}
      result.count++
      result.score += 1/(i+1)
      result.named ||= oneWord && names(article,term,lang)
      scores.set(article,result)
    })
  }
  const found = [...scores.values()].sort((a,b)=>b.count-a.count || b.score-a.score)
  const several = found.filter(r=>r.count>=2)
  return (several.length || !oneWord ? several : found.filter(r=>r.named)).slice(0,3).map(r=>r.article)
}

// Shared by the public reader and the Worker. No query leaves this process.
const index = new WeakMap()
// English and Spanish share each list. A help center in either language gets questions in both.
const shared = (list, words = new Set(list.split(' '))) => ({en:words, es:words})
const noise = shared('a an and are can do does for from how i in is my of on the to what where with you your como cual cuando de del donde el en es la las los mi mis para puedo que se un una y')
const listed = (lists, lang) => lists[lang] ?? lists.en

function words(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

function fields(article) {
  const values = [article.title, article.keywords, article.category, article.body, article.product, article.slug]
  const old = index.get(article)
  if (old && values.every((v, i) => old.values[i] === v)) return old
  const [title, keywords, category, body, product, slug] = values.map(words)
  const entry = {
    values, title: title.join(' '),
    // The address names the task. Generated endings contain digits and stay out.
    headings: [title, [...keywords, ...slug.filter(word => !/\d/.test(word))], category, product],
    body: new Set(body)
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

function match(term, entry) {
  // Keep misspellings out of short codes and numeric identifiers.
  const fuzzy = term.length >= 5 && !/\d/.test(term)
  let best = 0
  for (let i = 0; i < entry.headings.length; i++) {
    for (const word of entry.headings[i]) {
      if (word === term) return 9 - i
      if (word.startsWith(term)) best = Math.max(best, 5 - i)
      else if (!best && fuzzy && near(term, word)) best = 1
    }
  }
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

/**
 * Pass published articles of one language only. Signals map article ids to {yes, no} counts.
 * Every meaningful query term must match. Empty searches suggest popular articles.
 */
export function rank(articles, query = '', signals = {}, lang) {
  const tokens = words(query)
  if (!tokens.length && String(query).trim()) return []
  const phrase = tokens.join(' ')
  const terms = [...new Set(tokens.filter(word => !listed(noise,lang).has(word)))]
  if (!terms.length && tokens.length) terms.push(...new Set(tokens))

  const results = []
  for (const article of articles) {
    let tier = 0
    let score = helpful(signals[article.id])
    if (terms.length) {
      const entry = fields(article)
      if (entry.title === phrase) tier = 4
      else {
        tier = 3
        let weight = 0
        for (const term of terms) {
          const value = match(term, entry)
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
  return results.sort((a, b) => b.tier - a.tier || b.score - a.score ||
    b.article.updated - a.article.updated || String(a.article.id).localeCompare(String(b.article.id)))
    .map(result => result.article)
}

// A support question often includes words the article never uses. Keep strict
// search first, then require at least two independent clues for partial matches.
const conversational = shared('me my again please still another asks just want need otra otro otras otros vez pide quiero necesito favor todavia tengo hacer hago ayuda pueden podrias')

export function suggest({articles,signals}, query, product, lang) {
  const scope = product===undefined ? articles : articles.filter(a=>a.product===product)
  const terms = [...new Set(words(query).filter(t=>!listed(noise,lang).has(t)))]
  if (!terms.length) return []
  const strict = rank(scope,query,signals,lang)
  if (strict.length || terms.length<2) return strict.slice(0,3)
  const clues = terms.filter(term=>!listed(conversational,lang).has(term)).slice(0,16).map(term=>rank(scope,term,signals,lang))
  const scores = new Map()
  for (const matches of clues) {
    matches.forEach((article,i)=>{
      const result = scores.get(article) ?? {article,count:0,score:0}
      result.count++
      result.score += 1/(i+1)
      scores.set(article,result)
    })
  }
  return [...scores.values()].filter(r=>r.count>=2)
    .sort((a,b)=>b.count-a.count || b.score-a.score)
    .slice(0,3).map(r=>r.article)
}

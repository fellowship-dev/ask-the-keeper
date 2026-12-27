// The list of articles in Studio: its entries, the search in it and the order in which waiting drafts are offered.
import {fields, words} from './search.js'
import {articlePath, languageBase} from './format.js'

// One entry per guide, with its original first. A translation outside a guide's summary keeps an entry of its own.
export function entries(articles) {
  const grouped = new Map(articles.flatMap(a => Object.values(a.languages ?? {}).slice(1).map(entry => [entry.id,a.id])))
  return articles.filter(a => !grouped.has(a.id)).map(a => a.languages ? [a,...articles.filter(row => row !== a && grouped.get(row.id) === a.id)] : [a])
}

// A draft for a reviewer to read. One a reviewer sent back is still a draft, and waits for a corrected text instead.
export const drafted = row => row.version !== row.publishedVersion
export const waits = row => drafted(row) && !row.sentBack

// Every word has to be in one text of the guide, whole or as a part of a word, read as the reader's search reads it.
// All of them in the title comes first, then in the title, topic or product, then anywhere in the guide.
export function find(guides, query, locale) {
  if (!query.trim()) return guides
  const found = [[],[],[]]
  for (const rows of guides) {
    const place = Math.min(...rows.map(row => {
      const lang = row.lang ?? locale, asked = words(query,lang)
      const {headings:[title,terms,topic,product],body} = fields(row,lang)
      const has = (word, ...places) => places.some(place => [...place].some(one => one.includes(word)))
      return !asked.length ? 3 : Math.max(...asked.map(word => has(word,title) ? 0 : has(word,topic,product) ? 1 : has(word,terms,body) ? 2 : 3))
    }))
    found[place]?.push(rows)
  }
  return found.flat()
}

// After a publish or a draft sent back: the next waiting draft and how many guides have one. The order is the list as it was before,
// from that guide on and round, so a draft left for later is not offered again at once. One that was not in the list yet comes last.
export function following(before, after, id) {
  const order = before.map(([guide]) => guide.id), at = Math.max(0,order.indexOf(id))
  const turn = [...order.slice(at),...order.slice(0,at)], place = ([guide]) => (turn.indexOf(guide.id)+1 || turn.length+1)
  const left = after.filter(rows => rows.some(waits)).sort((a,b) => place(a)-place(b))
  return left.length ? {article:left[0].find(waits),count:left.length} : null
}

// The guides of this help center that these links lead to and no reader could open once guide `id` is published.
// Each by its title, or by its address when no guide has it. Where a reader's language swaps a link for a published
// translation, the original is published too, so the address as written decides.
export function closedLinks(hrefs, articles, {id, langs = [], origin}) {
  const [first] = langs, guides = new Map(articles.map(a => [a.id,a])), at = new Map()
  const live = a => !!a && (a.id === id || a.publishedVersion != null)
  for (const a of articles) {
    const guide = {title:a.title,open:live(a) && (!a.translates || langs.includes(a.lang) && live(guides.get(a.translates)))}
    at.set(articlePath(a.slug,a.translates ? languageBase(a.lang,first) : ''),guide)
    // With several languages the Worker sends these two on to the guide's own address.
    if (langs.length > 1) for (const base of ['','/'+first]) at.set(articlePath(a.slug,base),guide)
  }
  const closed = new Set()
  for (const href of hrefs) {
    if (!URL.canParse(href,origin)) continue
    const url = new URL(href,origin), path = url.pathname.replace(/\.md$/,'')
    if (url.origin !== origin || !/^(\/[a-z]{2})?\/a\//.test(path)) continue
    const guide = at.get(path)
    if (!guide?.open) closed.add(guide?.title || url.pathname)
  }
  return [...closed]
}

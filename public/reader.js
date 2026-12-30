import {topicFor} from './topics.js'
import {rank, suggest as closest} from './search.js'
import {directory, selectedProduct, articlePath, languageLinks, excerpt} from './format.js'
import {articleHTML} from './article.js'
import {text} from './strings.js'

const get = id => document.getElementById(id)
const input = get('query')
const content = get('content')
const results = get('results')
const status = get('status')
const search = document.querySelector('search')
// The Worker chose the language from the address and wrote it on the page. Only a language
// under its own prefix is asked for by name, so the default language loads the catalog as it always did.
const lang = document.documentElement.lang
const named = location.pathname.startsWith('/' + lang + '/') ? '?lang=' + lang : ''
let t = text(lang)
let catalog

// Temporary interaction state only. Browser history gets an ordinal, never
// the search string. A fresh load starts with no visitor or query history.
const searches = new Map()
// A reload keeps the browser history but not the searches, so its numbers must not start again.
let sequence = Date.now()
let interaction
let settleTimer
let readTimer
function track(data) {
  return fetch('/api/events', {
    method:'POST', credentials:'omit', referrerPolicy:'no-referrer', keepalive:true,
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
    signal:AbortSignal.timeout(10000)
  })
}
function emit(data) {
  track(data).catch(()=>{}) // A failed count should never interrupt a reader.
}
function settle() {
  clearTimeout(settleTimer)
  if (!interaction || interaction.sent) return
  interaction.sent = true
  const {locale,default:first} = catalog.site
  // Only another language names itself, so the default language's counters stay as they were.
  emit({event:interaction.found ? 'search' : 'miss',topic:topicFor(interaction.query,locale),...(locale !== first && {lang:locale})})
}
function choose(id) {
  if (!interaction) return
  settle()
  emit({event:interaction.opened ? 'result_open' : 'first_open',id})
  interaction.opened = true
}
function beginReading(id) {
  emit({event:'view',id})
  let seconds = 0
  readTimer = setInterval(()=>{
    if (document.hidden || content.hidden) return
    if (++seconds >= 15) {
      clearInterval(readTimer)
      emit({event:'read',id})
    }
  },1000)
}

function add(parent, tag, text = '', className = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  parent.append(node)
  return node
}

function searchResult(item) {
  const anchor = add(results, 'a', '', 'entry')
  anchor.href = articlePath(item.slug, catalog.site.base)
  const summary = add(anchor, 'div')
  if (item.product) add(summary,'small',[item.product,item.category].filter(Boolean).join(' › '))
  add(summary, 'strong', item.title)
  add(summary, 'p', excerpt(item.body, 150))
  anchor.addEventListener('auxclick', event => {
    if (event.button===1) choose(item.id)
  })
  anchor.addEventListener('click', event => {
    choose(item.id)
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    searches.set(++sequence,interaction)
    if (searches.size>20) searches.delete(searches.keys().next().value)
    history.replaceState({searchIndex:sequence}, '')
    history.pushState({}, '', anchor.href)
    page()
    window.scrollTo(0, 0)
    content.querySelector('h1')?.focus()
  })
}

function vote(parent, id) {
  const box = add(parent, 'div', '', 'vote')
  const message = add(box, 'p', t.helpful)
  message.setAttribute('role', 'status')
  const yes = add(box, 'button', t.yes)
  const no = add(box, 'button', t.no)
  async function send(helpful) {
    yes.disabled = no.disabled = true
    try {
      const response = await track({event:helpful?'yes':'no',id})
      if (!response.ok) throw new Error()
      message.textContent = t.thanks
      yes.remove()
      no.remove()
    } catch {
      message.textContent = t.voteFailed
      yes.disabled = no.disabled = false
    }
  }
  yes.onclick = () => send(true)
  no.onclick = () => send(false)
}

function enhanceArticle(item) {
  const reader = content.querySelector('article')
  reader.querySelector('h1').tabIndex = -1
  const tools = reader.querySelector('.tools')
  const copy = add(tools, 'button', t.copyLink)
  copy.setAttribute('aria-live', 'polite')
  copy.onclick = async () => {
    const hash = location.hash
    const section = /^#section-\d+$/.test(hash) && reader.querySelector(hash)
    const url = location.origin + location.pathname + (section ? hash : '')
    try {
      await navigator.clipboard.writeText(url)
      emit({event:'copy',id:item.id})
      copy.textContent = t.linkCopied
    } catch {
      window.prompt(t.copyPrompt, url)
    }
  }
  vote(reader, item.id)
}

function clearSearch() {
  input.value = ''
  suggest()
  input.focus()
}

// The header's own link, last in the list so the arrow keys reach it. Without a support address there is none.
function offerSupport() {
  const link = document.querySelector('header .contact')?.cloneNode(true)
  if (!link) return false
  link.addEventListener('click', settle)
  results.append(link)
  return true
}

function suggest(restored = null) {
  clearTimeout(settleTimer)
  interaction = restored
  results.replaceChildren()
  const query = input.value.trim()
  content.hidden = !!query
  document.body.classList.toggle('searching', !!query)
  status.textContent = ''
  if (!query) return
  const scope = selectedProduct(catalog.articles,location.hash)
  const articles = scope===null ? catalog.articles : catalog.articles.filter(a=>(a.product || '')===scope)
  const {signals, site} = catalog
  const scopedCatalog = {articles, signals, site}
  const exact = rank(articles, query, signals, site.locale, {publicQuery:true,siteName:site.name})
  // A question with a word no guide uses still gets the guides a support form would suggest.
  const near = exact.length ? exact : closest(scopedCatalog, query)
  // The reader also shows weaker matches, including a lone guide with the search word in its text.
  const matches = near.length ? near : closest(scopedCatalog, query, undefined, site.locale, {oneWord:true})
  // The topics, or the guide being read, stay in view below a guess and when nothing matches.
  if (!near.length) content.hidden = false
  if (!interaction) {
    // Closest guides stay a miss in the report because there was no full match.
    interaction = {query,found:exact.length>0}
    settleTimer = setTimeout(settle,1500)
  }
  if (!matches.length) {
    status.textContent = t.noMatches
    add(results, 'button', t.clearSearch).onclick = clearSearch
    if (!offerSupport() && location.pathname !== homePath()) {
      const browse = add(results, 'a', t.allTopics, 'browse-guides')
      browse.href = homePath()
      browse.addEventListener('click', settle)
    }
    return
  }
  status.textContent = !exact.length ? t.closest : matches.length === 1 ? t.oneResult : matches.length + t.results
  for (const match of matches) searchResult(match)
  if (!exact.length) offerSupport()
}

function keyboard(event) {
  if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || search.hidden) return
  if (event.key === '/' && event.target !== input) {
    event.preventDefault()
    input.focus()
    input.select()
    return
  }
  const inField = event.target === input
  if (!inField && !results.contains(event.target)) return
  if (event.key === 'Escape') {
    event.preventDefault()
    clearSearch()
  } else if (event.key === 'Enter' && inField) {
    event.preventDefault()
    settle()
    // Only a full match opens by itself. The reader chooses among the closest.
    if (interaction?.found) results.querySelector('a')?.click()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = event.key === 'ArrowDown'
      ? (inField ? results.firstElementChild : event.target.nextElementSibling)
      : (inField ? results.lastElementChild : event.target.previousElementSibling)
    ;(next || input).focus()
  }
}

// Under a guess and a search with no match the topics stay in view. A guide opened from them ends that search.
content.addEventListener('click', event => {
  if (event.target.closest('a')) settle()
})

// Compare with the original markup. The reader may have opened the contents before this script ran.
let renderedHTML = content.innerHTML.replaceAll('<details open="">','<details>')
let renderedPath
const homePath = () => (catalog.site.base ?? '') + '/'
function page() {
  // Links to other languages in the head describe the guide the Worker rendered.
  const first = renderedPath === undefined
  const moved = !first && renderedPath !== location.pathname
  if (moved) document.querySelectorAll('link[hreflang]').forEach(link => link.remove())
  renderedPath = location.pathname
  const {site, articles, signals} = catalog
  const items = rank(articles, '', signals, site.locale)
  clearInterval(readTimer)
  const restored = searches.get(history.state?.searchIndex)
  input.value = restored?.query || ''
  const home = location.pathname === homePath()
  get('hero').hidden = !home
  const current = items.find(item => articlePath(item.slug, site.base) === location.pathname)
  const heading = home ? get('label').textContent : current?.title || t.unavailable
  document.title = heading + ' · ' + site.name
  const canonical = document.querySelector('link[rel="canonical"]')
  if (canonical) canonical.href = new URL(location.pathname,canonical.href).href
  const product = home && selectedProduct(items, location.hash)
  input.placeholder = product ? t.searchIn+product : t.searchGuides
  input.setAttribute('aria-label', input.placeholder)
  const html = home ? directory(items,site,location.hash) : articleHTML(current, articles, site, new URL(canonical?.href ?? location.href).origin)
  if (first) {
    // The Worker markup has already been parsed, so compare the browser's serialization.
    const template = document.createElement('template')
    template.innerHTML = html
    if (renderedHTML === template.innerHTML) renderedHTML = html
  }
  const changed = moved || renderedHTML !== html
  if (changed) content.innerHTML = html
  renderedHTML = html
  const switcher = document.querySelector('.languages')
  const links = languageLinks(site, current?.alternates)
  if (switcher && switcher.outerHTML !== links) switcher.outerHTML = links
  if (current && (first || changed)) enhanceArticle(current)
  suggest(restored)
  if (current && !restored) beginReading(current.id)
  if (!items.length && home) status.textContent = t.noGuides
}

async function start() {
  try {
    const response = await fetch('/api/public' + named, {signal: AbortSignal.timeout(12000)})
    if (!response.ok) throw new Error()
    catalog = await response.json()
    const {site, articles} = catalog
    t = text(site.locale)
    document.documentElement.lang = site.locale
    get('name').textContent = site.name
    get('label').textContent = t.helpCenter
    get('question').textContent = t.question
    get('description').textContent = site.description

    page()
    search.hidden = !articles.length
    input.addEventListener('input', ()=>suggest())
    document.addEventListener('keydown', keyboard)
    window.addEventListener('popstate', () => {
      // A search on a guide that opened the same guide leaves its words in the field. The entry of that guide has a state,
      // the entry of a section link has none and keeps the search.
      if (location.pathname !== renderedPath || location.pathname === homePath() || history.state?.searchIndex || (history.state && input.value)) page()
    })
    if (/^#section-\d+$/.test(location.hash)) get(location.hash.slice(1))?.scrollIntoView()
  } catch {
    status.textContent = t.loadFailed
    add(status, 'button', t.retry).onclick = () => location.reload()
  }
}

start()

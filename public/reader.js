import {topicFor} from './topics.js'
import {rank} from './search.js'
import {render, directory, topicPath, productPath, selectedProduct} from './format.js'

const get = id => document.getElementById(id)
const input = get('query')
const content = get('content')
const results = get('results')
const status = get('status')
const search = document.querySelector('search')
let spanish = navigator.language.startsWith('es')
const t = (en, es) => spanish ? es : en
let catalog

// Temporary interaction state only. Browser history gets an ordinal, never
// the search string. A fresh load starts with no visitor or query history.
const searches = new Map()
let sequence = 0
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
  emit({event:interaction.found ? 'search' : 'miss',topic:topicFor(interaction.query)})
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

function link(parent, item, preview = false) {
  const anchor = add(parent, 'a', preview ? '' : item.title, 'entry')
  anchor.href = '/a/' + encodeURIComponent(item.slug)
  if (!preview) return
  const summary = add(anchor, 'div')
  if (item.product) add(summary,'small',[item.product,item.category].filter(Boolean).join(' › '))
  add(summary, 'strong', item.title)
  const plain = item.body.split(/\n\s*\n/)[0].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*>_`]/g, '').replace(/\s+/g, ' ').trim()
  add(summary, 'p', plain.length > 150 ? plain.slice(0, 147).replace(/\s+\S*$/, '') + '…' : plain)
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
  const message = add(box, 'p', t('Was this helpful?', '¿Te sirvió esta guía?'))
  message.setAttribute('role', 'status')
  const yes = add(box, 'button', t('Yes', 'Sí'))
  const no = add(box, 'button', 'No')
  async function send(helpful) {
    yes.disabled = no.disabled = true
    try {
      const response = await track({event:helpful?'yes':'no',id})
      if (!response.ok) throw new Error()
      message.textContent = t('Thanks for your feedback!', '¡Gracias por tu opinión!')
      yes.remove()
      no.remove()
    } catch {
      message.textContent = t('Vote failed. Try again.', 'No se pudo enviar. Inténtalo de nuevo.')
      yes.disabled = no.disabled = false
    }
  }
  yes.onclick = () => send(true)
  no.onclick = () => send(false)
}

function article(item, items) {
  const crumbs = add(content, 'div', '', 'crumbs')
  const back = add(crumbs, 'a', t('← All guides', '← Todas las guías'), 'back')
  back.href = '/'
  if (!item) {
    add(content, 'h1', t('Guide unavailable', 'Guía no disponible'))
    add(content, 'p', t('Try searching for the topic above.', 'Busca el tema en el buscador.'))
    return
  }
  if (item.product) {
    add(crumbs,'span','›')
    add(crumbs,'a',item.product).href = '/'+productPath(item.product)
  }
  if (item.category) {
    add(crumbs,'span','›')
    add(crumbs,'a',item.category).href = '/'+topicPath(item.category,item.product || (items.some(a=>a.product)?'':undefined))
  }
  const columns = add(content, 'div', '', 'columns')
  const reader = add(columns, 'article')
  const tools = add(reader, 'div', '', 'tools')
  const date = new Date(item.updated).toLocaleDateString(document.documentElement.lang, {dateStyle: 'medium'})
  add(tools, 'small', t('Updated ', 'Actualizado el ') + date)
  const copy = add(tools, 'button', t('Copy link', 'Copiar enlace'))
  copy.setAttribute('aria-live', 'polite')
  copy.onclick = async () => {
    const hash = location.hash
    const section = /^#section-\d+$/.test(hash) && reader.querySelector(hash)
    const url = location.origin + location.pathname + (section ? hash : '')
    try {
      await navigator.clipboard.writeText(url)
      emit({event:'copy',id:item.id})
      copy.textContent = t('Link copied', 'Enlace copiado')
    } catch {
      window.prompt(t('Copy this link', 'Copia este enlace'), url)
    }
  }
  add(reader, 'h1', item.title).tabIndex = -1
  render(add(reader, 'div', '', 'prose'), item.body)
  vote(reader, item.id)
  const related = items.filter(a => (a.product || '') === (item.product || '') && a.category === item.category && a.id !== item.id).slice(0, 4)
  const sections = [...reader.querySelectorAll('.prose h2')]
  if (!sections.length && !related.length) return
  const aside = add(columns, 'aside', '', 'related')
  if (sections.length) {
    const index = add(aside,'div','','outline')
    add(index,'h2',t('On this page','En esta guía'))
    sections.forEach((section,i)=>{
      section.id = 'section-'+(i+1)
      add(index,'a',section.textContent).href = '#'+section.id
    })
    const mobile = document.createElement('details')
    add(mobile,'summary',t('On this page','En esta guía'))
    for (const a of index.querySelectorAll('a')) mobile.append(a.cloneNode(true))
    reader.querySelector('.prose').before(mobile)
  }
  if (related.length) {
    add(aside, 'h2', t('Related guides', 'Guías relacionadas'))
    for (const other of related) link(aside, other)
  }
}

function clearSearch() {
  input.value = ''
  suggest()
  input.focus()
}

function suggest(restored = null) {
  clearTimeout(settleTimer)
  interaction = restored
  results.replaceChildren()
  const query = input.value.trim()
  content.hidden = !!query
  status.textContent = ''
  if (!query) return
  const scope = selectedProduct(catalog.articles,location.hash)
  const articles = scope===null ? catalog.articles : catalog.articles.filter(a=>(a.product || '')===scope)
  const matches = rank(articles, query, catalog.signals)
  if (!interaction) {
    interaction = {query,found:matches.length>0}
    settleTimer = setTimeout(settle,1500)
  }
  if (!matches.length) {
    status.textContent = t('No matches. Try fewer words.', 'Sin resultados. Prueba con menos palabras.')
    add(results, 'button', t('Clear search', 'Borrar búsqueda')).onclick = clearSearch
    return
  }
  status.textContent = matches.length === 1 ? t('1 result', '1 resultado')
    : matches.length + t(' results', ' resultados')
  for (const match of matches) link(results, match, true)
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
    results.querySelector('a')?.click()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = event.key === 'ArrowDown'
      ? (inField ? results.firstElementChild : event.target.nextElementSibling)
      : (inField ? results.lastElementChild : event.target.previousElementSibling)
    ;(next || input).focus()
  }
}

let renderedPath
function page() {
  renderedPath = location.pathname
  const {site, articles, signals} = catalog
  const items = rank(articles, '', signals)
  content.replaceChildren()
  clearInterval(readTimer)
  const restored = searches.get(history.state?.searchIndex)
  input.value = restored?.query || ''
  const home = location.pathname === '/'
  get('hero').hidden = !home
  const current = items.find(item => '/a/' + encodeURIComponent(item.slug) === location.pathname)
  const heading = home ? get('label').textContent : current?.title || t('Guide unavailable', 'Guía no disponible')
  document.title = heading + ' · ' + site.name
  const canonical = document.querySelector('link[rel="canonical"]')
  if (canonical) canonical.href = new URL(location.pathname,canonical.href).href
  const product = home && selectedProduct(items, location.hash)
  input.placeholder = product ? t('Search in ', 'Buscar en ')+product : t('Search the guides', 'Buscar en las guías')
  input.setAttribute('aria-label', input.placeholder)
  if (home) content.innerHTML = directory(items,spanish,location.hash)
  else article(current, items)
  suggest(restored)
  if (current && !restored) beginReading(current.id)
  if (!items.length && home) status.textContent = t('No guides have been published yet.', 'Aún no hay guías publicadas.')
}

async function start() {
  try {
    const response = await fetch('/api/public', {signal: AbortSignal.timeout(12000)})
    if (!response.ok) throw new Error()
    catalog = await response.json()
    const {site, articles} = catalog
    spanish = site.locale.startsWith('es')
    document.documentElement.lang = spanish ? 'es' : 'en'
    get('name').textContent = site.name
    get('label').textContent = t('Help center', 'Centro de ayuda')
    get('question').textContent = t('How can we help?', '¿En qué te ayudamos?')
    get('description').textContent = site.description

    page()
    search.hidden = !articles.length
    input.addEventListener('input', ()=>suggest())
    document.addEventListener('keydown', keyboard)
    window.addEventListener('popstate', () => {
      if (location.pathname !== renderedPath || location.pathname === '/' || history.state?.searchIndex) page()
    })
    if (/^#section-\d+$/.test(location.hash)) get(location.hash.slice(1))?.scrollIntoView()
  } catch {
    status.textContent = t('Couldn’t load the guides.', 'No se pudieron cargar las guías.')
    add(status, 'button', t('Try again', 'Reintentar')).onclick = () => location.reload()
  }
}

start()

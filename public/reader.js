import {rank} from './search.js'
import {render} from './format.js'

const get = id => document.getElementById(id)
const input = get('query')
const content = get('content')
const results = get('results')
const status = get('status')
const search = document.querySelector('search')
let spanish = navigator.language.startsWith('es')
const t = (en, es) => spanish ? es : en
let catalog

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
  add(summary, 'strong', item.title)
  const plain = item.body.split(/\n\s*\n/)[0].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*>_`]/g, '').replace(/\s+/g, ' ').trim()
  add(summary, 'p', plain.length > 150 ? plain.slice(0, 147).replace(/\s+\S*$/, '') + '…' : plain)
  anchor.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.replaceState({...history.state, search: input.value}, '')
    history.pushState({}, '', anchor.href)
    page()
    window.scrollTo(0, 0)
    content.querySelector('h1')?.focus()
  })
}

function directory(items) {
  const groups = new Map()
  const grid = add(content, 'div', '', 'grid')
  for (const item of items) {
    const category = item.category || t('General', 'General')
    if (!groups.has(category)) {
      const group = add(grid, 'section', '', 'group')
      add(group, 'h2', category)
      groups.set(category, group)
    }
    link(groups.get(category), item)
  }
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
      const response = await fetch('/api/feedback', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({id, helpful}), signal: AbortSignal.timeout(10000)
      })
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
  const back = add(content, 'a', t('← All guides', '← Todas las guías'), 'back')
  back.href = '/'
  if (!item) {
    add(content, 'h1', t('Guide unavailable', 'Guía no disponible'))
    add(content, 'p', t('Try searching for the topic above.', 'Busca el tema en el buscador.'))
    return
  }
  const columns = add(content, 'div', '', 'columns')
  const reader = add(columns, 'article')
  const tools = add(reader, 'div', '', 'tools')
  const date = new Date(item.updated).toLocaleDateString(document.documentElement.lang, {dateStyle: 'medium'})
  add(tools, 'small', [item.category, t('Updated ', 'Actualizado el ') + date].filter(Boolean).join(' · '))
  const copy = add(tools, 'button', t('Copy link', 'Copiar enlace'))
  copy.setAttribute('aria-live', 'polite')
  const url = location.origin + location.pathname
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url)
      copy.textContent = t('Link copied', 'Enlace copiado')
    } catch {
      window.prompt(t('Copy this link', 'Copia este enlace'), url)
    }
  }
  add(reader, 'h1', item.title).tabIndex = -1
  render(add(reader, 'div', '', 'prose'), item.body)
  vote(reader, item.id)
  const related = items.filter(a => a.category === item.category && a.id !== item.id).slice(0, 4)
  if (related.length) {
    const aside = add(columns, 'aside', '', 'related')
    add(aside, 'h2', t('Related guides', 'Guías relacionadas'))
    for (const other of related) link(aside, other)
  }
}

function clearSearch() {
  input.value = ''
  suggest()
  input.focus()
}

function suggest() {
  results.replaceChildren()
  const query = input.value.trim()
  content.hidden = !!query
  status.textContent = ''
  if (!query) return
  const matches = rank(catalog.articles, query, catalog.signals)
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
    results.querySelector('a')?.click()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = event.key === 'ArrowDown'
      ? (inField ? results.firstElementChild : event.target.nextElementSibling)
      : (inField ? results.lastElementChild : event.target.previousElementSibling)
    ;(next || input).focus()
  }
}

function page() {
  const {site, articles, signals} = catalog
  const items = rank(articles, '', signals)
  content.replaceChildren()
  input.value = history.state?.search || ''
  const home = location.pathname === '/'
  get('hero').hidden = !home
  const current = items.find(item => '/a/' + encodeURIComponent(item.slug) === location.pathname)
  const heading = home ? get('label').textContent : current?.title || t('Guide unavailable', 'Guía no disponible')
  document.title = heading + ' · ' + site.name
  if (home) directory(items)
  else article(current, items)
  suggest()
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
    get('studio').textContent = t('Editor sign in', 'Acceso para editores')
    input.placeholder = t('Search the guides', 'Buscar en las guías')
    input.setAttribute('aria-label', input.placeholder)
    page()
    search.hidden = !articles.length
    input.addEventListener('input', suggest)
    document.addEventListener('keydown', keyboard)
    window.addEventListener('popstate', page)
  } catch {
    status.textContent = t('Couldn’t load the guides.', 'No se pudieron cargar las guías.')
    content.replaceChildren()
    add(content, 'button', t('Try again', 'Reintentar')).onclick = () => location.reload()
  }
}

start()

import { render } from './format.js'

const $ = id => document.getElementById(id)
const copy = {
  studio:['Article studio','Editor de artículos'],site:['Help center ↗','Centro de ayuda ↗'],
  logout:['Sign out','Salir'],key:['Editor token','Clave de edición'],
  access:['Use the editor token from your site administrator.','Usa la clave que te entregó quien administra el sitio.'],
  enter:['Sign in','Entrar'],library:['Articles','Artículos'],new:['+ New article','+ Nuevo artículo'],
  filter:['Find an article','Buscar un artículo'],empty:['No matching articles','Sin coincidencias'],
  draft:['Draft','Borrador'],published:['Published','Publicado'],revision:['Draft · previous version live','Borrador · versión anterior publicada'],
  unsaved:['Unsaved edits','Cambios sin guardar'],refresh:['Reload','Recargar'],
  question:['Question','Pregunta'],answer:['Answer','Respuesta'],category:['Category','Categoría'],
  heading:['Heading','Título'],bold:['Bold','Negrita'],list:['List','Lista'],code:['Code','Código'],link:['Link','Enlace'],
  address:['Enter the web address','Ingresa la dirección web'],
  invalid:['Use an https:// or http:// address.','Usa una dirección https:// o http://.'],
  general:['General','General'],keywords:['Search terms (optional)','Términos de búsqueda (opcional)'],
  terms:['Search terms','Términos de búsqueda'],
  example:['Separate with commas','Separa con comas'],save:['Save draft','Guardar borrador'],
  preview:['Preview','Vista previa'],review:['Article preview','Vista previa'],back:['Back to editing','Volver a editar'],
  reviewPublish:['Review & publish','Revisar y publicar'],
  publicNote:['Anyone will be able to read this answer and its search terms.','Cualquier persona podrá ver esta respuesta y sus términos de búsqueda.'],
  publish:['Publish','Publicar'],live:['Open public article ↗','Ver artículo público ↗'],
  unpublish:['Unpublish','Retirar'],withdraw:['Remove the public article? Your saved draft will remain.','¿Retirar el artículo público? Conservarás el borrador guardado.'],
  saved:['Draft saved','Borrador guardado'],removed:['Article unpublished','Artículo retirado'],
  copy:['Copy link','Copiar enlace'],copied:['Link copied','Enlace copiado'],
  discard:['Discard your unsaved edits?','¿Descartar los cambios sin guardar?'],
  wait:['Working…','Procesando…'],verify:['Checking public access…','Verificando acceso público…'],
  verified:['Public article verified','Artículo público verificado'],
  failed:['Could not verify the public version. Reload to check again.','No pudimos verificar la versión pública. Recarga para volver a comprobar.'],
  offline:['Could not connect. Try again.','No pudimos conectar. Intenta de nuevo.'],
  denied:['Check your editor token.','Revisa tu clave de edición.'],
  stale:['Another edit was saved. Copy your changes before reloading.','Alguien guardó otros cambios. Copia tus cambios antes de recargar.'],
  missing:['Enter a question, answer and category.','Escribe una pregunta, una respuesta y una categoría.']
}
let language = 0, token = '', articles = [], current = null, initial = '', busy = false
const t = key => copy[key][language]
const fields = { title:160, body:24000, category:64, keywords:300 }
for (const [id, limit] of Object.entries(fields)) $(id).maxLength = limit
const narrow = matchMedia('(max-width:730px)')
function localize(site) {
  language = site.locale?.startsWith('es') ? 1 : 0
  document.documentElement.lang = language ? 'es' : 'en'
  document.title = t('studio')
  $('name').textContent = site.name || t('studio')
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = t(el.dataset.t))
  $('filter').placeholder = t('filter')
  $('filter').setAttribute('aria-label', t('filter'))
  $('keywords').placeholder = t('example')
  $('publicNote').textContent = t('publicNote')
}
localize({locale:navigator.language})
function notice(text = '', error = false) {
  $('message').textContent = text
  $('message').classList.toggle('error', error)
}
async function request(path, body) {
  const headers = {}
  if (path === '/api/manage') headers.Authorization = 'Bearer ' + token
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {
    method:body ? 'POST' : 'GET', headers, credentials:'omit', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(15000), body:JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw new Error(response.status === 409 ? t('stale') :
    [401,403].includes(response.status) ? t('denied') : data.error || t('offline'))
  return data
}
request('/api/public').then(({site}) => {
  if (!token) localize(site)
}).catch(() => {}) // Browser language remains available while offline.

async function run(task) {
  if (busy) return
  busy = true
  $('out').disabled = true
  document.querySelector('main').inert = true
  notice(t('wait'))
  try {
    notice(await task())
  } catch (error) {
    notice(error.constructor === Error ? error.message : t('offline'), true)
  } finally {
    document.querySelector('main').inert = false
    $('out').disabled = busy = false
  }
}

function values() {
  return Object.fromEntries(Object.keys(fields).map(k => [k,$(k).value]))
}
const dirty = () => !$('workspace').hidden && initial !== JSON.stringify(values())
const canLeave = () => !dirty() || confirm(t('discard'))
window.addEventListener('beforeunload', event => {
  if (dirty() || busy) { event.preventDefault(); event.returnValue = true }
})
const hasLive = a => a?.publishedVersion != null
const state = a => t(!hasLive(a) ? 'draft' : a.publishedVersion === a.version ? 'published' : 'revision')
function changed() {
  $('unsaved').hidden = !dirty()
  $('save').disabled = !!current && !dirty()
  $('withdraw').disabled = dirty()
  $('publish').hidden = hasLive(current) && current.version === current.publishedVersion && !dirty()
  $('preview').textContent = t($('publish').hidden ? 'preview' : 'reviewPublish')
}
$('edit').oninput = () => { changed(); notice() }

function list() {
  const query = $('filter').value.trim().toLowerCase()
  const nav = $('articles')
  nav.replaceChildren()
  for (const a of articles) {
    if (!(a.title + ' ' + a.category).toLowerCase().includes(query)) continue
    const b = document.createElement('button')
    b.textContent = a.title
    const status = document.createElement('small')
    status.textContent = state(a)
    b.append(status)
    if (current?.id === a.id) b.setAttribute('aria-current','page')
    b.onclick = () => {
      if (canLeave()) { notice(); openArticle(a) }
    }
    nav.append(b)
  }
  if (!nav.childElementCount && query) nav.textContent = t('empty')
}
$('filter').oninput = list

async function verify(article) {
  $('copy').disabled = true
  $('check').textContent = t('verify')
  let ok = false
  try {
    const [data, page] = await Promise.all([
      request('/api/public'),
      fetch($('live').href, {credentials:'omit', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000)})
    ])
    ok = page.ok && page.headers.get('content-type')?.includes('text/html') &&
      data.articles.some(a => a.id === article.id && a.slug === article.slug &&
        (article.version !== article.publishedVersion || Object.keys(fields).every(k => a[k] === article[k])))
  } catch { /* Leave the editor available and offer a fresh check. */ }
  if (current !== article) return
  $('copy').disabled = !ok
  $('check').textContent = t(ok ? 'verified' : 'failed')
}

function openArticle(article) {
  current = article
  if (narrow.matches) $('library').open = false
  for (const k of Object.keys(fields)) $(k).value = article?.[k] ?? (k === 'category' ? t('general') : '')
  initial = JSON.stringify(values())
  $('state').textContent = state(article)
  $('sharing').hidden = !hasLive(article)
  if (hasLive(article)) {
    $('live').href = '/a/' + encodeURIComponent(article.slug)
    verify(article)
  }
  $('groups').replaceChildren(...Array.from(new Set(articles.map(a => a.category)), x => new Option(x,x)))
  list()
  changed()
  scrollTo(0,0)
}

async function load() {
  const data = await request('/api/manage')
  localize(data.site)
  articles = data.articles
  $('key').value = ''
  $('login').hidden = true
  $('workspace').hidden = $('out').hidden = false
  openArticle(articles.find(a => a.id === current?.id) || articles[0] || null)
}
$('login').onsubmit = event => {
  event.preventDefault()
  run(async () => {
    token = $('key').value.trim()
    try { await load() } catch (error) { token = ''; throw error }
  })
}
$('out').onclick = () => {
  if (!canLeave()) return
  token = ''
  articles = []
  $('workspace').hidden = $('out').hidden = true
  $('login').hidden = false
  $('filter').value = ''
  openArticle(null)
  $('reviewBody').replaceChildren()
  $('reviewTitle').textContent = $('reviewCategory').textContent = $('reviewTerms').textContent = $('check').textContent = ''
  $('live').removeAttribute('href')
  notice()
  $('key').focus()
}
$('new').onclick = () => {
  if (canLeave()) { notice(); $('filter').value = ''; openArticle(null); $('title').focus() }
}
$('reload').onclick = () => { if (canLeave()) run(load) }

function accept(article) {
  articles = [article,...articles.filter(a => a.id !== article.id)]
  $('filter').value = ''
  openArticle(article)
}
function valid() {
  if (!$('edit').reportValidity()) return false
  for (const id of ['title','body','category']) {
    if (!$(id).value.trim()) { $(id).focus(); notice(t('missing'),true); return false }
  }
  return true
}
async function save() {
  if (current && !dirty()) return
  const article = values()
  if (current) Object.assign(article,{id:current.id,version:current.version,slug:current.slug})
  accept((await request('/api/manage',{action:'save',article})).article)
}
$('edit').onsubmit = event => {
  event.preventDefault()
  if (valid()) run(async () => { await save(); return t('saved') })
}
window.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' || $('workspace').hidden) return
  event.preventDefault()
  if (!busy && !$('review').open && !$('save').disabled) $('edit').requestSubmit()
})
$('preview').onclick = () => {
  if (!valid()) return
  $('reviewTitle').textContent = $('title').value
  $('reviewCategory').textContent = $('category').value
  const terms = $('keywords').value.trim()
  $('reviewTerms').textContent = terms ? t('terms') + ' · ' + terms : ''
  $('reviewBody').replaceChildren()
  render($('reviewBody'),$('body').value)
  for (const a of $('reviewBody').querySelectorAll('a')) a.target = '_blank'
  $('publicNote').hidden = $('publish').hidden
  $('review').showModal()
  $('review').scrollTop = 0
}
$('back').onclick = () => $('review').close()
function transition(action) {
  run(async () => {
    if (action === 'publish') await save()
    const {id,version} = current
    accept((await request('/api/manage',{action,id,version})).article)
    if (action === 'publish') $('sharing').scrollIntoView({block:'nearest'})
    return t(action === 'publish' ? 'published' : 'removed')
  })
}
$('publish').onclick = () => { $('review').close(); transition('publish') }
$('withdraw').onclick = () => { if (confirm(t('withdraw'))) transition('unpublish') }
$('copy').onclick = async () => {
  const url = $('live').href
  try { await navigator.clipboard.writeText(url); notice(t('copied')) }
  catch { $('check').textContent = url }
}

for (const button of document.querySelectorAll('[data-format]')) {
  button.onclick = () => {
    const area = $('body')
    const from = area.selectionStart, to = area.selectionEnd, kind = button.dataset.format
    const selection = area.value.slice(from,to) || t(kind)
    const newline = from && area.value[from-1] !== '\n' ? '\n' : ''
    const tick = String.fromCharCode(96)
    const marks = {heading:[newline+'## ',''],list:[newline+'- ',''],bold:['**','**'],code:[tick,tick]}
    if (kind === 'link') {
      const url = prompt(t('address'),'https://')
      if (!url) return
      if (!/^https?:\/\/[^\s()]+$/i.test(url)) { notice(t('invalid'),true); return }
      marks.link = ['[',']('+url+')']
    }
    const [before,after] = marks[kind]
    area.setRangeText(before+selection+after,from,to,'end')
    area.focus()
    area.setSelectionRange(from+before.length,from+before.length+selection.length)
    changed()
  }
}

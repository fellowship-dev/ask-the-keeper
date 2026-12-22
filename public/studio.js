import { render } from './format.js'

const $ = id => document.getElementById(id)
const copy = {
  google:['Continue with Google','Continuar con Google'],
  restricted:['Use an invited Google account.','Usa una cuenta de Google invitada.'],
  appearance:['Branding','Identidad visual'],cancel:['Cancel','Cancelar'],
  studioTab:['Help center','Centro de ayuda'],brandName:['Company name','Nombre de la empresa'],
  description:['Welcome message','Mensaje de bienvenida'],logo:['Logo','Logotipo'],
  favicon:['Browser icon','Ícono de pestaña'],clearLogo:['Remove logo','Quitar logo'],clearIcon:['Remove icon','Quitar ícono'],
  accent:['Brand color','Color de marca'],support:['Contact support URL (optional)','Enlace de soporte (opcional)'],
  attribution:['Show “Powered by Ask the Keeper”','Mostrar “Creado con Ask the Keeper”'],
  credit:['Powered by Ask the Keeper','Creado con Ask the Keeper'],
  applyBrand:['Publish branding','Publicar cambios de marca'],brandSaved:['Branding published','Marca actualizada'],
  badImage:['Select a PNG, JPEG or WebP up to 5 MB.','Selecciona un PNG, JPEG o WebP de hasta 5 MB.'],
  studio:['Article studio','Editor de artículos'],site:['Help center ↗','Centro de ayuda ↗'],
  logout:['Sign out','Salir'],key:['Editor token','Clave de edición'],
  access:['Use the editor token from your site administrator.','Usa la clave que te entregó quien administra el sitio.'],
  enter:['Sign in','Entrar'],library:['Articles','Artículos'],new:['+ New article','+ Nuevo artículo'],
  filter:['Find an article','Buscar un artículo'],empty:['No matching articles','Sin coincidencias'],
  draft:['Draft','Borrador'],published:['Published','Publicado'],revision:['Draft · previous version live','Borrador · versión anterior publicada'],
  unsaved:['Unsaved edits','Cambios sin guardar'],refresh:['Reload','Recargar'],
  question:['Question','Pregunta'],answer:['Answer','Respuesta'],product:['Product (optional)','Producto (opcional)'],category:['Topic','Tema'],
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
const fields = { title:160, body:24000, product:64, category:64, keywords:300 }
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
  if (token && path === '/api/manage') headers.Authorization = 'Bearer ' + token
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {
    method:body ? 'POST' : 'GET', headers, credentials:token || path==='/api/public'?'omit':'same-origin', cache:'no-store',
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
  $('appearance').disabled = $('out').disabled = true
  document.querySelector('main').inert = true
  notice(t('wait'))
  try {
    notice(await task())
  } catch (error) {
    notice(error.constructor === Error ? error.message : t('offline'), true)
  } finally {
    document.querySelector('main').inert = false
    $('appearance').disabled = $('out').disabled = busy = false
  }
}

function values() {
  return Object.fromEntries(Object.keys(fields).map(k => [k,$(k).value]))
}
const dirty = () => !$('workspace').hidden && initial !== JSON.stringify(values())
const canLeave = () => !dirty() || confirm(t('discard'))
window.addEventListener('beforeunload', event => {
  if (dirty() || busy || $('branding').open) { event.preventDefault(); event.returnValue = true }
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
    if (![a.title,a.product,a.category].join(' ').toLowerCase().includes(query)) continue
    const b = document.createElement('button')
    b.textContent = a.title
    const status = document.createElement('small')
    status.textContent = [a.product,state(a)].filter(Boolean).join(' · ')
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
  const products = new Set(articles.map(a=>a.product || ''))
  if (!article && products.size===1) $('product').value = articles[0].product || ''
  initial = JSON.stringify(values())
  $('state').textContent = state(article)
  $('sharing').hidden = !hasLive(article)
  if (hasLive(article)) {
    $('live').href = '/a/' + encodeURIComponent(article.slug)
    verify(article)
  }
  $('products').replaceChildren(...Array.from(products).filter(Boolean).map(x => new Option(x,x)))
  $('groups').replaceChildren(...Array.from(new Set(articles.map(a => a.category)), x => new Option(x,x)))
  list()
  changed()
  scrollTo(0,0)
}

async function load() {
  const data = await request('/api/manage')
  brand = data.site
  localize(data.site)
  articles = data.articles
  $('key').value = ''
  $('connection').hidden = !!token
  $('connection').textContent = 'MCP · '+location.origin+'/mcp'
  $('login').hidden = true
  $('appearance').hidden = $('workspace').hidden = $('out').hidden = false
  openArticle(articles.find(a => a.id === current?.id) || articles[0] || null)
}
$('login').onsubmit = event => {
  event.preventDefault()
  run(async () => {
    token = $('key').value.trim()
    try { await load() } catch (error) { token = ''; throw error }
  })
}
let googleEnabled = false
const params = new URLSearchParams(location.search)
$('google').onclick = () => run(async () => {
  const {url} = await request('/api/auth/sign-in/social',{connect:params.get('connect')})
  location.assign(url)
})
request('/api/access').then(access => {
  if (!access.google || token) return
  googleEnabled = true
  $('google').hidden = false
  document.querySelector('#login [data-t=enter]').classList.remove('primary')
  if (access.denied || params.has('error')) notice(t('restricted'),true)
  if (access.editor) run(load)
}).catch(() => {})

$('out').onclick = async () => {
  if (!canLeave()) return
  if (googleEnabled && !token) {
    try { await request('/api/auth/sign-out',{}) } catch { notice(t('offline'),true); return }
    location.replace('/studio')
    return
  }
  token = ''
  articles = []
  $('appearance').hidden = $('workspace').hidden = $('out').hidden = true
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
  if (!busy && !$('review').open && !$('branding').open && !$('save').disabled) $('edit').requestSubmit()
})
$('preview').onclick = () => {
  if (!valid()) return
  $('reviewTitle').textContent = $('title').value
  $('reviewCategory').textContent = [$('product').value,$('category').value].filter(Boolean).join(' › ')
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

let brand, images, customColor
const brandDialog = $('branding')
const imageKeys = ['logo','favicon']

function previewBrand() {
  $('sampleName').textContent = $('brandName').value
  $('sampleDescription').textContent = $('description').value
  $('sampleCredit').hidden = !$('attribution').checked
  $('brandPreview').style.borderColor = $('accent').value
  for (const key of imageKeys) {
    $('old'+key).hidden = !images[key] || images[key]!==brand[key]
    $('new'+key).hidden = !images[key] || images[key]===brand[key]
    $('clear'+key).hidden = !images[key]
  }
}

$('appearance').onclick = () => {
  $('brandForm').reset()
  images = {}
  for (const key of imageKeys) {
    images[key] = brand[key]
    if (brand[key]) $('old'+key).src = brand[key]
    else $('old'+key).removeAttribute('src')
  }
  customColor = !!brand.revision
  $('brandName').value = brand.name
  for (const key of ['description','support','accent']) $(key).value = brand[key]
  $('attribution').checked = brand.attribution
  $('brandError').textContent = ''
  previewBrand()
  brandDialog.showModal()
  brandDialog.scrollTop = 0
}
$('brandForm').oninput = previewBrand
$('accent').oninput = () => { customColor = true }
$('cancelBrand').onclick = () => brandDialog.close()
brandDialog.oncancel = e => { if ($('applyBrand').disabled) e.preventDefault() }

function suggestColor(ctx,w,h) {
  const pixels = ctx.getImageData(0,0,w,h).data
  const colors = new Map()
  for (let i=0; i<pixels.length; i+=4) {
    if (pixels[i+3]<220) continue
    const r=pixels[i], g=pixels[i+1], b=pixels[i+2]
    if (Math.max(r,g,b)-Math.min(r,g,b)<30) continue
    const rgb = (r<<16)+(g<<8)+b
    colors.set(rgb,(colors.get(rgb)||0)+1)
  }
  let count = 0
  let best
  for (const [rgb,n] of colors) {
    if (n>count) {
      count = n
      best = rgb
    }
  }
  if (count) $('accent').value = '#'+best.toString(16).padStart(6,'0')
}

function lockBrand(locked) {
  for (const field of $('brandForm').elements) field.disabled = locked
}
for (const key of imageKeys) {
  $('clear'+key).onclick = () => {
    images[key] = $(key).value = ''
    previewBrand()
  }
  $(key).onchange = async () => {
    const file = $(key).files[0]
    if (!file) return
    lockBrand(true)
    $('brandError').textContent = ''
    let bitmap
    try {
      if (file.size>5000000 || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error()
      bitmap = await createImageBitmap(file)
      const canvas = $('new'+key)
      const ctx = canvas.getContext('2d')
      const icon = key==='favicon'
      let scale = Math.min(1,(icon?96:640)/bitmap.width,(icon?96:200)/bitmap.height)
      while (true) {
        canvas.width = Math.max(1,Math.round(bitmap.width*scale))
        canvas.height = Math.max(1,Math.round(bitmap.height*scale))
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
        const data = canvas.toDataURL('image/png')
        if (data.length <= (icon?32000:135000)) {
          images[key] = data
          break
        }
        scale *= .8
      }
      if (!icon && !customColor) suggestColor(ctx,canvas.width,canvas.height)
      previewBrand()
    } catch {
      $(key).value = ''
      $('brandError').textContent = t('badImage')
    } finally {
      bitmap?.close()
      lockBrand(false)
    }
  }
}
$('brandForm').onsubmit = async event => {
  event.preventDefault()
  const site = {...brand,...images,name:$('brandName').value.trim(),attribution:$('attribution').checked}
  for (const key of ['description','support','accent']) site[key] = $(key).value.trim()
  lockBrand(true)
  $('brandError').textContent = t('wait')
  try {
    brand = (await request('/api/manage',{action:'branding',site})).site
    $('name').textContent = brand.name
    brandDialog.close()
    notice(t('brandSaved'))
  } catch (error) {
    $('brandError').textContent = error.constructor===Error ? error.message : t('offline')
  } finally {
    lockBrand(false)
  }
}

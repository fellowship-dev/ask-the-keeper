import {previewReader} from './preview.js'
import { render, articlePath, languageBase } from './format.js'
import {strings, text} from './strings.js'

const $ = id => document.getElementById(id)
const copy = {
  coast:['Show lighthouse illustration','Mostrar la ilustración del faro'],
  organize:['Organize this article','Organizar este artículo'],
  welcome:['Sign in with your invited account.','Ingresa con la cuenta que recibió la invitación.'],
  backTeam:['Back to team','Volver al equipo'],shareTitle:['Invitation ready','Invitación lista'],
  team:['Team','Equipo'],options:['Settings','Ajustes'],close:['Close','Cerrar'],
  agent:['Connect an agent','Conectar un agente'],
  agentHelp:['Paste the address into your agent’s MCP settings. Sign in with Google and approve the connection.','Pega la dirección en los ajustes MCP de tu agente. Ingresa con Google y autoriza la conexión.'],
  agentRights:['Agents can search, read reports, save drafts with a reason and record a check of a published article. Only a reviewer can publish, in Studio.','El agente podrá buscar, ver informes, guardar borradores con un motivo y registrar la comprobación de un artículo publicado. Solo un revisor puede publicar, en el editor.'],
  agentRightsLanguages:['Agents can search, read reports, save drafts with a reason, translations included, and record a check of a published article. Only a reviewer can publish, in Studio.','El agente podrá buscar, ver informes, guardar borradores con un motivo, también traducciones, y registrar la comprobación de un artículo publicado. Solo un revisor puede publicar, en el editor.'],
  copyAgent:['Copy MCP address','Copiar dirección MCP'],
  invite:['Create invitation','Crear invitación'],workEmail:['Google account email','Correo de Google'],
  rights:['A reviewer publishes, unpublishes and changes branding. A writer saves drafts for a reviewer to publish. Both can record a check.','Un revisor publica, retira y cambia la marca. Un redactor guarda borradores para que un revisor los publique. Ambos pueden registrar una comprobación.'],
  role:['Role','Rol'],reviewer:['Reviewer','Revisor'],writer:['Writer','Redactor'],
  writerNote:['A reviewer publishes your saved draft.','Un revisor publica tu borrador guardado.'],
  reviewerOnly:['A reviewer has to do this. Reload to see your current role.','Esto lo debe hacer un revisor. Recarga para ver tu rol actual.'],
  history:['History','Historial'],reason:['Reason','Motivo'],sources:['Sources','Fuentes'],
  saveBy:['Draft saved by','Borrador guardado por'],publishBy:['Published by','Publicado por'],
  unpublishBy:['Unpublished by','Retirado por'],checkBy:['Checked by','Comprobado por'],through:['through','mediante'],
  due:['Check due','Comprobación pendiente'],stillCorrect:['Still correct','Sigue correcto'],
  checkHelp:['Record that you compared the published article with the product and it is still correct. Nothing changes for readers.','Registra que comparaste el artículo publicado con el producto y que sigue correcto. Nada cambia para los lectores.'],
  sourceLines:['Sources, one per line (optional)','Fuentes, una por línea (opcional)'],
  recordCheck:['Record check','Registrar comprobación'],checkSaved:['Check recorded','Comprobación registrada'],
  keyHolder:['an access key','una clave de acceso'],
  editorKey:['the editor key','la clave de edición'],agentKey:['the agent key','la clave del agente'],
  invited:['Join the help center team. Use the invited Google account.','Únete al equipo del centro de ayuda. Usa la cuenta de Google invitada.'],
  joining:['Accept the invitation as','Acepta la invitación con'],
  join:['Accept invitation','Aceptar invitación'],switch:['Use another account','Usar otra cuenta'],
  unavailable:['Check the invited account or ask for a new invitation.','Revisa la cuenta invitada o pide una nueva invitación.'],
  expired:['Expired','Vencida'],expires:['Pending · expires','Pendiente · vence el'],
  remove:['Remove access','Quitar acceso'],revoke:['Cancel invitation','Cancelar invitación'],
  emailDraft:['Open email draft','Redactar correo'],
  ready:['Share the link with the invited person. No email has been sent.','Comparte el enlace con la persona invitada. Aún no se envió ningún correo.'],
  accessUpdated:['Access updated.','Acceso actualizado.'],
  conflict:['Check existing invitations and members. Reopen Team to refresh.','Revisa las invitaciones y los miembros. Vuelve a abrir Equipo para actualizar.'],
  google:['Continue with Google','Continuar con Google'],
  restricted:['Use an invited Google account.','Usa una cuenta de Google invitada.'],
  appearance:['Branding','Identidad visual'],cancel:['Cancel','Cancelar'],
  studioTab:['Help center','Centro de ayuda'],brandName:['Company name','Nombre de la empresa'],
  description:['Welcome message','Mensaje de bienvenida'],logo:['Logo','Logotipo'],
  favicon:['Browser icon','Ícono de pestaña'],clearLogo:['Remove logo','Quitar logo'],clearIcon:['Remove icon','Quitar ícono'],
  accent:['Brand color','Color de marca'],support:['Contact support URL (optional)','Enlace de soporte (opcional)'],
  attribution:['Show “Powered by Ask the Keeper”','Mostrar “Creado con Ask the Keeper”'],
  applyBrand:['Publish branding','Publicar cambios de marca'],brandSaved:['Branding published','Marca actualizada'],
  badImage:['Select a PNG, JPEG or WebP up to 5 MB.','Selecciona un PNG, JPEG o WebP de hasta 5 MB.'],
  studio:['Article studio','Editor de artículos'],site:['Help center ↗','Centro de ayuda ↗'],
  logout:['Sign out','Salir'],key:['Editor key','Clave de edición'],
  keyNote:['Studio does not store this key. Enter it again after you reload or close this page.','El editor no guarda esta clave. Vuelve a ingresarla después de recargar o cerrar esta página.'],
  enter:['Sign in','Entrar'],library:['Articles','Artículos'],new:['+ New article','+ Nuevo artículo'],
  filter:['Find an article','Buscar un artículo'],empty:['No matching articles','Sin coincidencias'],
  draft:['Draft','Borrador'],published:['Published','Publicado'],revision:['Draft · previous version live','Borrador · versión anterior publicada'],
  unsaved:['Unsaved edits','Cambios sin guardar'],refresh:['Reload','Recargar'],
  question:['Question','Pregunta'],answer:['Answer','Respuesta'],product:['Product (optional)','Producto (opcional)'],category:['Topic','Tema'],
  heading:['Heading','Título'],bold:['Bold','Negrita'],list:['List','Lista'],code:['Code','Código'],link:['Link','Enlace'],
  address:['Enter the web address','Ingresa la dirección web'],
  invalid:['Use an https:// or http:// address.','Usa una dirección https:// o http://.'],
  keywords:['Search terms (optional)','Términos de búsqueda (opcional)'],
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
  expiredSession:['Keep your changes here. Sign in again in another tab.','Conserva tus cambios aquí. Ingresa de nuevo en otra pestaña.'],
  denied:['Check your editor key.','Revisa tu clave de edición.'],
  stale:['Another edit was saved. Copy your changes before reloading.','Alguien guardó otros cambios. Copia tus cambios antes de recargar.'],
  incomplete:['Enter a question, answer and category.','Escribe una pregunta, una respuesta y una categoría.'],
  languages:['Languages','Idiomas'],original:['Original','Original'],newTranslation:['New translation','Nueva traducción'],
  behind:['Behind','Atrasado'],missing:['Missing','Falta'],updateWaiting:['Update waiting','Actualización pendiente'],
  behindOriginal:['Behind the original','Atrasado respecto al original'],
  translateHelp:['Write the translation beside the original. Saving creates its draft.','Escribe la traducción junto al original. Al guardar se crea su borrador.'],
  behindHelp:['The original changed after this translation was published. Update the translation, tick the box above Save draft and publish it. Or choose Matches the original if the meaning did not change.','El original cambió después de publicar esta traducción. Actualiza la traducción, marca la casilla sobre Guardar borrador y publícala. O elige Coincide con el original si el significado no cambió.'],
  writerBehind:['The original changed after this translation was published. Update the translation, tick the box above Save draft and save it for a reviewer.','El original cambió después de publicar esta traducción. Actualiza la traducción, marca la casilla sobre Guardar borrador y guárdala para un revisor.'],
  follows:['This translation now says what the original beside it says','Esta traducción ya dice lo mismo que el original de al lado'],
  changedIn:['Changed in the original: ','Cambió en el original: '],removedIn:['Removed: ','Se quitó: '],
  productName:['Product','Producto'],opening:['Opening text','Texto inicial'],order:['Order of sections','Orden de las secciones'],
  waitingHelp:['A saved draft follows the current original. It is waiting for a reviewer to publish it.','Un borrador guardado sigue al original actual. Espera a que un revisor lo publique.'],
  originalHidden:['The original is not published, so readers cannot see this translation.','El original no está publicado, así que los lectores no ven esta traducción.'],
  matches:['Matches the original','Coincide con el original'],
  matchHelp:['For a change to the original that left its meaning as it was, such as a corrected typo. The translation is published again with the same text, as following the current original.','Para un cambio en el original que no alteró su significado, como una errata corregida. La traducción se publica de nuevo con el mismo texto, al día con el original actual.'],
  confirmMatch:['Publish as matching','Publicar como coincidente'],matchSaved:['Translation published as matching','Traducción publicada como coincidente'],
  behindNote:['After you publish, these translations are behind until someone updates them: ','Al publicar, estas traducciones quedan atrasadas hasta que alguien las actualice: '],
  originalFirst:['Publish the original first. A translation goes public only after its original.','Publica primero el original. Una traducción solo se hace pública después de su original.'],
  originalMoved:['The original was published again. Reload to read it before you save this translation.','El original se volvió a publicar. Recarga para leerlo antes de guardar esta traducción.'],
  translationExists:['This guide already has that translation. Reload to open it.','Esta guía ya tiene esa traducción. Recarga para abrirla.'],
  wrongLanguage:['This text belongs to another language of the guide. Reload before retrying.','Este texto pertenece a otro idioma de la guía. Recarga antes de reintentar.']
}
// The messages the Worker names by code, so a translation problem never reads as a conflicting edit.
const coded = ['originalFirst','originalMoved','translationExists','wrongLanguage']
let language = 0, token = '', articles = [], current = null, initial = '', busy = false
// The site's languages when it has several, and the translation being started: {guide,lang}.
let langs = [], pending = null
const t = key => copy[key][language]
const fields = { title:160, body:24000, product:64, category:64, keywords:300 }
for (const [id, limit] of Object.entries(fields)) $(id).maxLength = limit
const narrow = matchMedia('(max-width:730px)')
function localize(site) {
  language = site.locale?.startsWith('es') ? 1 : 0
  document.documentElement.lang = language ? 'es' : 'en'
  document.title = t('studio')
  applyIdentity(site)
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = t(el.dataset.t))
  $('filter').placeholder = t('filter')
  $('filter').setAttribute('aria-label', t('filter'))
  $('keywords').placeholder = t('example')
  $('role').setAttribute('aria-label', t('role'))
}
function applyIdentity(site) {
  $('mark').hidden = !site.logo
  if (site.logo) $('mark').src = site.logo
  document.querySelector('.keeper-mark').hidden = !!site.logo
  document.querySelector('.entry-mark').src = site.logo || '/mark.svg'
  $('name').hidden = !!(site.logo && site.wordmark)
  $('mark').alt = $('name').hidden ? site.name : ''
  $('name').textContent = site.name || t('studio')
}
localize({locale:navigator.language})
function notice(text = '', error = false) {
  $('message').textContent = text
  $('message').classList.toggle('error', error)
}
async function request(path, body) {
  const headers = {}
  if (token && path.startsWith('/api/manage')) headers.Authorization = 'Bearer ' + token
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {
    method:body ? 'POST' : 'GET', headers, credentials:token || path.startsWith('/api/public')?'omit':'same-origin', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(15000), body:JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(coded.includes(data.code) ? t(data.code) : response.status === 409 ? t('stale') :
    response.status === 403 && path === '/api/manage' && !token ? t('reviewerOnly') :
    [401,403].includes(response.status) ? t(token?'denied':'expiredSession') : data.error || t('offline')),{status:response.status})
  return data
}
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
const dirty = () => !$('workspace').hidden && (initial !== JSON.stringify(values()) || $('follows').checked)
const canLeave = () => !dirty() || confirm(t('discard'))
window.addEventListener('beforeunload', event => {
  if (dirty() || busy || $('branding').open) { event.preventDefault(); event.returnValue = true }
})
const hasLive = a => a?.publishedVersion != null
const writer = () => access.role === 'writer'
const state = a => t(!hasLive(a) ? 'draft' : a.publishedVersion === a.version ? 'published' : 'revision')
const several = () => langs.length > 1
const speaks = () => current?.lang ?? pending?.lang ?? langs[0]
const named = () => langs.includes(speaks()) ? {lang:speaks()} : {}
// The original whose summary lists this article, or the article itself.
const guideOf = a => a && (articles.find(o => o.languages && Object.values(o.languages).some(entry => entry.id === a.id)) ?? a)
const standing = entry => t(entry.updateWaiting ? 'updateWaiting' : entry.status)
function changed() {
  $('unsaved').hidden = !dirty()
  $('save').disabled = !!current && !dirty()
  $('withdraw').disabled = $('correct').disabled = $('match').disabled = dirty()
  $('publish').hidden = writer() || hasLive(current) && current.version === current.publishedVersion && !dirty()
  $('preview').textContent = t($('publish').hidden ? 'preview' : 'reviewPublish')
}
$('edit').oninput = () => { changed(); notice() }

function list() {
  const query = $('filter').value.trim().toLowerCase()
  const nav = $('articles')
  nav.replaceChildren()
  // One entry per guide. A translation outside a guide's summary keeps its own entry and a language tag.
  const grouped = new Set(articles.flatMap(a => Object.values(a.languages ?? {}).slice(1).map(entry => entry.id)))
  const tagged = articles.some(a => a.translates && !grouped.has(a.id))
  const open = pending?.guide ?? guideOf(current)
  for (const a of articles) {
    if (grouped.has(a.id)) continue
    const rows = a.languages ? articles.filter(row => guideOf(row) === a) : [a]
    if (!rows.flatMap(row => [row.title,row.product,row.category]).join(' ').toLowerCase().includes(query)) continue
    const b = document.createElement('button')
    b.textContent = a.title
    const status = document.createElement('small')
    status.textContent = [tagged && !a.languages && (a.lang ?? brand.default).toUpperCase(),a.product,!a.languages && state(a)].filter(Boolean).join(' · ')
    if (rows.some(row => row.due)) status.append(status.textContent && ' · ',element('strong',t('due')))
    if (status.textContent) b.append(status)
    if (a.languages) {
      const chips = element('span','')
      chips.className = 'chips'
      chips.append(...langs.map(code => {
        const chip = element('span',code.toUpperCase()+' · '+standing(a.languages[code]))
        chip.className = 'chip'
        chip.dataset.status = a.languages[code].status
        return chip
      }))
      b.append(chips)
    }
    if (open?.id === a.id) b.setAttribute('aria-current','page')
    b.onclick = () => {
      if (canLeave()) { notice(); openArticle(a); $('title').focus({preventScroll:true}) }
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
      request('/api/public'+(article.lang ? '?lang='+article.lang : '')),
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

function tabs(guide) {
  $('tabs').hidden = !guide?.languages
  $('tabs').replaceChildren(...!guide?.languages ? [] : langs.map(code => {
    const entry = guide.languages[code]
    const tab = element('button',strings[code].language)
    tab.type = 'button'
    tab.append(element('small',standing(entry)))
    if (code === speaks()) tab.setAttribute('aria-current','true')
    tab.onclick = () => {
      if (code === speaks() || !canLeave()) return
      const next = articles.find(a => a.id === entry.id)
      if (!next && !hasLive(guide)) return notice(t('originalFirst'),true)
      notice()
      openArticle(next ?? null,next ? null : {guide,lang:code})
      $('title').focus({preventScroll:true})
    }
    return tab
  }))
}
// A translation is edited beside the live text of its original.
async function showOriginal(guide) {
  const article = current, start = pending
  const translation = !!guide?.languages && guide !== article
  $('pair').classList.toggle('split',translation)
  $('original').hidden = !translation
  $('behind').hidden = !article?.behind
  $('match').hidden = true
  // Offered only while the draft follows an older version of the original than the one readers see.
  $('followsLabel').hidden = !(translation && article && hasLive(guide) && (article.basis ?? 0) < guide.publishedVersion)
  $('originalChanges').textContent = ''
  if (!translation) return
  $('behind').textContent = t(article?.updateWaiting ? 'updateWaiting' : 'behindOriginal')
  $('originalLabel').textContent = t('original')+' · '+strings[langs[0]].language
  $('originalTitle').textContent = ''
  $('originalBody').replaceChildren()
  $('originalNote').textContent = t('wait')
  let live
  try { live = (await request('/api/public')).articles.find(a => a.id === guide.id) } catch { /* The note says the original is unavailable. */ }
  if (current !== article || pending !== start) return
  $('originalNote').textContent = !live ? t('originalHidden') : start ? t('translateHelp') : article.updateWaiting ? t('waitingHelp') :
    article.behind ? t(writer() ? 'writerBehind' : 'behindHelp') : ''
  $('match').hidden = writer() || !live || !article?.behind || article.updateWaiting || article.version !== article.publishedVersion
  if (!live) return
  $('originalTitle').textContent = live.title
  render($('originalBody'),live.body)
  for (const a of $('originalBody').querySelectorAll('a')) a.target = '_blank'
  if (!article?.behind) return
  try {
    const {behind} = await request('/api/manage?behind='+encodeURIComponent(article.id))
    if (current !== article || !behind) return
    const names = {title:'question',category:'category',keywords:'terms',product:'productName',opening:'opening',order:'order'}
    const parts = [...behind.changed ?? [],...(behind.fields ?? []).map(name => t(names[name]))]
    $('originalChanges').textContent = [parts.length && t('changedIn')+parts.join(' · '),
      behind.removed?.length && t('removedIn')+behind.removed.join(' · ')].filter(Boolean).join('. ')
  } catch { /* The original is still shown in full. */ }
}

function openArticle(article, start = null) {
  current = article
  pending = article ? null : start
  $('follows').checked = false
  if (narrow.matches) $('library').open = false
  for (const k of Object.keys(fields)) $(k).value = article?.[k] ?? (k === 'category' ? text(speaks() ?? brand.locale).general : '')
  // Suggestions come from the guides in the language being written.
  const peers = several() ? articles.filter(a => (a.lang ?? langs[0]) === speaks()) : articles
  const products = new Set(peers.map(a=>a.product || ''))
  if (!article && products.size===1) $('product').value = peers[0].product || ''
  initial = JSON.stringify(values())
  $('state').textContent = pending ? t('newTranslation') : state(article)
  $('sharing').hidden = !hasLive(article)
  $('due').hidden = !article?.due
  $('title').setAttribute('aria-describedby',article?.due ? 'state due' : 'state')
  const revised = article?.version !== article?.publishedVersion
  const latest = [article?.change,!revised && article?.checked].filter(Boolean).sort((a,b) => b.time-a.time)[0]
  $('trail').hidden = !latest
  $('past').open = false
  $('changes').replaceChildren()
  $('lastChange').replaceChildren(...latest ? [describe(latest)] : [])
  if (hasLive(article)) {
    $('live').href = articlePath(article.slug, article.lang && languageBase(article.lang,brand.default))
    verify(article)
  }
  $('products').replaceChildren(...Array.from(products).filter(Boolean).map(x => new Option(x,x)))
  $('groups').replaceChildren(...Array.from(new Set(peers.map(a => a.category)), x => new Option(x,x)))
  const guide = pending?.guide ?? guideOf(article)
  tabs(guide)
  showOriginal(guide)
  list()
  changed()
  scrollTo(0,0)
}

async function load() {
  const data = await request('/api/manage')
  brand = data.site
  localize(data.site)
  articles = data.articles
  langs = data.languages ?? []
  $('tabs').setAttribute('aria-label',t('languages'))
  $('agentRights').textContent = t(several() ? 'agentRightsLanguages' : 'agentRights')
  if ($('key')) $('key').value = ''
  $('team').hidden = !access.owner
  $('account').hidden = false
  $('agent').hidden = !access.google
  $('accountName').textContent = access.email || ''
  $('login').hidden = true
  $('workspace').hidden = $('out').hidden = false
  $('appearance').hidden = $('withdraw').hidden = writer()
  $('writerNote').hidden = !writer()
  openArticle(articles.find(a => a.id === current?.id) || articles[0] || null)
}
$('login').onsubmit = event => {
  event.preventDefault()
  if (!$('key')) return
  run(async () => {
    token = $('key').value.trim()
    try { await load() } catch (error) { token = ''; throw error }
  })
}
let access = {}
const params = new URLSearchParams(location.search)
const invite = params.get('invite')
$('google').onclick = () => run(async () => {
  const {url} = await request('/api/auth/sign-in/social',{connect:params.get('connect'),invite})
  location.assign(url)
})
$('join').onclick = () => run(async () => {
  try {
    await request('/api/team',{action:'accept',id:invite})
    location.replace('/studio')
  } catch {
    $('welcome').textContent = t('unavailable')
    $('join').hidden = true
    $('google').textContent = t('switch')
  }
})
async function start() {
  const state = await request('/api/access'+(invite?'?invite='+encodeURIComponent(invite):''))
  access = state
  localize(state.site)
  if (state.member && !invite) return run(load)
  if (!state.google) {
    $('welcome').hidden = true
    const label = element('label',t('key'))
    label.htmlFor = 'key'
    const key = document.createElement('input')
    Object.assign(key,{id:'key',type:'password',required:true,autocomplete:'current-password'})
    const enter = element('button',t('enter'))
    enter.dataset.t = 'enter'
    enter.className = 'primary'
    const note = element('p',t('keyNote'))
    note.dataset.t = 'keyNote'
    $('login').append(label,key,enter,note)
  } else {
    $('google').hidden = false
    if (invite) {
      $('welcome').textContent = state.email ? t('joining')+' '+state.email : t('invited')
      if (state.email) {
        $('join').hidden = !state.pending
        if (!state.pending) $('welcome').textContent = state.email+' · '+t('unavailable')
        $('google').classList.toggle('primary',!state.pending)
        $('google').textContent = t('switch')
      }
    } else if (state.denied || params.has('error')) {
      $('welcome').textContent = t('restricted')
    }
  }
  $('login').hidden = false
  notice()
}
notice(t('wait'))
start().catch(()=>notice(t('offline'),true))

function menu(open) {
  $('settings').hidden = !open
  $('options').setAttribute('aria-expanded',String(open))
}
$('options').onclick = ()=>menu($('settings').hidden)
document.addEventListener('click',e=>{ if (e.target!==$('options')) menu(false) })
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !$('settings').hidden) { menu(false); $('options').focus() }
})
$('account').onfocusout = e=>{ if (e.relatedTarget && !$('account').contains(e.relatedTarget)) menu(false) }
for (const dialog of [$('agents'),$('branding')]) {
  dialog.addEventListener('close', ()=>$('options').focus({preventScroll:true}))
}
for (const el of document.querySelectorAll('[data-close]')) el.onclick = ()=>el.closest('dialog').close()
$('agent').onclick = ()=>{
  $('manual').hidden = true
  $('copyAgent').textContent = t('copyAgent')
  $('agents').showModal()
}
async function copyValue(value,button,input) {
  try {
    await navigator.clipboard.writeText(value)
    if (!button) return notice(t('copied'))
    button.textContent = t('copied')
  } catch {
    if (!input) { $('check').textContent = value; return }
    input.hidden = false
    input.value = value
    input.select()
  }
}
$('copyAgent').onclick = ()=>copyValue(location.origin+'/mcp',$('copyAgent'),$('manual'))
$('team').onclick = ()=>{
  $('members').replaceChildren()
  $('inviteForm').hidden = false
  $('backTeam').hidden = true
  $('peopleTitle').textContent = t('team')
  $('people').showModal()
  refreshTeam()
}
$('inviteForm').onsubmit = event=>{
  event.preventDefault()
  refreshTeam({action:'invite',email:$('address').value.trim().toLowerCase(),role:$('role').value})
}
function element(tag,text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function describe(change) {
  const el = element('div','')
  el.className = 'change'
  const holder = {key:'keyHolder','editor-key':'editorKey','agent-key':'agentKey'}[change.person]
  const who = holder ? t(holder) : change.person
  el.append(element('strong',t(change.action+'By')+' '+who+(change.agent ? ' '+t('through')+' '+change.agent : '')),
    element('small',new Date(change.time).toLocaleString(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'})))
  if (change.reason) el.append(element('p',t('reason')+' · '+change.reason))
  if (change.sources.length) {
    const list = element('ul','')
    list.append(...change.sources.map(source=>element('li',source)))
    el.append(element('p',t('sources')),list)
  }
  return el
}
async function listChanges(list,since,limit) {
  const article = current
  list.replaceChildren()
  if (!article) return
  try {
    const {history} = await request('/api/manage?history='+encodeURIComponent(article.id))
    if (current!==article) return
    list.replaceChildren(...history.filter(change=>change.version>since).slice(0,limit).map(change=>{
      const item = element('li','')
      item.append(describe(change))
      return item
    }))
  } catch (error) {
    notice(error.constructor === Error ? error.message : t('offline'), true)
  }
}
$('past').ontoggle = async () => {
  if ($('past').open) await listChanges($('changes'),0,50)
  $('lastChange').hidden = $('past').open && !!$('changes').childElementCount
}
$('backTeam').onclick = ()=>refreshTeam()
function memberRow(person,sharing) {
  const active = !!person.accepted
  const expired = !active && person.expires<=Date.now()
  const row = element('section','')
  const title = element('strong',person.email)
  const label = active ? '' : expired ? t('expired') :
    t('expires')+' '+new Date(person.expires).toLocaleDateString(document.documentElement.lang,{day:'numeric',month:'short'})
  row.append(title,element('small',[sharing && t(person.role),label].filter(Boolean).join(' · ')))
  const actions = element('div','')
  if (!active && !expired) {
    const link = location.origin+'/studio?invite='+person.id
    const copy = element('button',t('copy'))
    if (sharing) copy.className = 'primary'
    const input = element('input','')
    input.hidden = input.readOnly = true
    input.setAttribute('aria-label',t('copy'))
    copy.onclick = ()=>copyValue(link,copy,input)
    const mail = element('a',t('emailDraft'))
    mail.href = 'mailto:'+encodeURIComponent(person.email)+'?subject='+encodeURIComponent(t('invited'))+
      '&body='+encodeURIComponent(t('invited')+'\n\n'+link)
    actions.append(copy,mail,input)
  }
  const remove = element('button',active?t('remove'):t('revoke'))
  remove.className = 'remove'
  remove.onclick = ()=>{
    if (confirm(remove.textContent+' · '+person.email+'?')) refreshTeam({action:'remove',id:person.id,active})
  }
  const role = $('role').cloneNode(true)
  role.removeAttribute('id')
  role.value = person.role
  role.onchange = ()=>refreshTeam({action:'role',id:person.id,role:role.value})
  if (!sharing) actions.append(role,remove)
  row.append(actions)
  return row
}
async function refreshTeam(data) {
  if ($('people').getAttribute('aria-busy')==='true') return
  $('people').setAttribute('aria-busy','true')
  $('feedback').textContent = t('wait')
  $('inviteForm').inert = $('members').inert = true
  try {
    const {members} = await request('/api/team',data)
    const sharing = data?.action==='invite'
    const visible = sharing ? members.filter(m=>m.email===data.email) : members
    $('members').replaceChildren(...visible.map(m=>memberRow(m,sharing)))
    $('peopleTitle').textContent = t(sharing?'shareTitle':'team')
    $('inviteForm').hidden = sharing
    $('backTeam').hidden = !sharing
    if (sharing) $('inviteForm').reset()
    $('feedback').textContent = data?.action==='invite'?t('ready'):data?t('accessUpdated'):''
  } catch (err) {
    $('feedback').textContent = err.status===409?t('conflict'):t('offline')
  } finally {
    $('people').setAttribute('aria-busy','false')
    $('inviteForm').inert = $('members').inert = false
    if ($('people').open) {
      $('people').scrollTop = 0
      if ($('inviteForm').hidden) $('members').querySelector('button')?.focus()
      else $('address').focus()
    }
  }
}
$('out').onclick = async () => {
  if (!canLeave()) return
  if (access.google && !token) {
    try { await request('/api/auth/sign-out',{}) } catch { notice(t('offline'),true); return }
    location.replace('/studio')
    return
  }
  $('account').hidden = true
  token = ''
  articles = langs = []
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

// With several languages a change to one text can move another's standing, so the list is read again.
async function accept(article, front = true) {
  articles = several() ? (await request('/api/manage')).articles :
    front ? [article,...articles.filter(a => a.id !== article.id)] : articles.map(a => a.id === article.id ? article : a)
  if (front) $('filter').value = ''
  openArticle(articles.find(a => a.id === article.id) ?? article)
}
function valid() {
  if (!$('edit').reportValidity()) return false
  for (const id of ['title','body','category']) {
    if (!$(id).value.trim()) { $(id).focus(); notice(t('incomplete'),true); return false }
  }
  return true
}
async function save() {
  if (current && !dirty()) return
  const article = values()
  if (current) Object.assign(article,{id:current.id,version:current.version,slug:current.slug})
  const guide = pending?.guide ?? guideOf(current)
  Object.assign(article,named())
  if (pending) article.translates = guide.id
  // A new translation follows the original shown beside it. A later save does only when the editor says so.
  if (guide?.languages && hasLive(guide) && (pending || $('follows').checked)) article.basis = guide.publishedVersion
  await accept((await request('/api/manage',{action:'save',article})).article)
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
  listChanges($('reviewChanges'),current?.publishedVersion ?? 0,10)
  render($('reviewBody'),$('body').value)
  for (const a of $('reviewBody').querySelectorAll('a')) a.target = '_blank'
  const left = !writer() && current?.languages ? langs.slice(1).filter(code => ['published','behind'].includes(current.languages[code].status)) : []
  $('publicNote').textContent = t(writer() ? 'writerNote' : 'publicNote')+
    (left.length ? ' '+t('behindNote')+left.map(code => strings[code].language).join(', ')+'.' : '')
  $('publicNote').hidden = !writer() && $('publish').hidden
  $('review').showModal()
  $('review').scrollTop = 0
}
$('back').onclick = () => $('review').close()
function transition(action) {
  run(async () => {
    if (action === 'publish') await save()
    const {id,version} = current
    await accept((await request('/api/manage',{action,id,version,...named()})).article)
    if (action === 'publish') $('sharing').scrollIntoView({block:'nearest'})
    return t(action === 'publish' ? 'published' : 'removed')
  })
}
$('publish').onclick = () => { $('review').close(); transition('publish') }
$('withdraw').onclick = () => { if (confirm(t('withdraw'))) transition('unpublish') }
// One form takes the reason for a check and for a translation that still matches its original.
function ask(action) {
  const match = action === 'match'
  $('correctForm').reset()
  $('correctForm').dataset.action = action
  $('correctTitle').textContent = t(match ? 'matches' : 'stillCorrect')
  $('correctHelp').textContent = t(match ? 'matchHelp' : 'checkHelp')
  $('correctSubmit').textContent = t(match ? 'confirmMatch' : 'recordCheck')
  $('correctDialog').showModal()
}
$('correct').onclick = () => ask('check')
$('match').onclick = () => ask('match')
$('correctForm').onsubmit = event => {
  event.preventDefault()
  const {id,version} = current
  const {action} = $('correctForm').dataset
  const reason = $('correctReason').value
  const sources = $('correctSources').value.split('\n').map(line => line.trim()).filter(Boolean)
  $('correctDialog').close()
  run(async () => {
    const {article} = await request('/api/manage',{action,id,version,reason,sources,...named()})
    await accept(article,false)
    return t(action === 'match' ? 'matchSaved' : 'checkSaved')
  })
}
$('copy').onclick = async () => {
  const url = $('live').href
  await copyValue(url)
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
  for (const key of imageKeys) {
    $('old'+key).hidden = !images[key] || images[key]!==brand[key]
    $('new'+key).hidden = !images[key] || images[key]===brand[key]
    $('clear'+key).hidden = !images[key]
  }
  previewReader($('brandPreview'), images, brand)
}

$('seeBrand').onclick = () => { brandDialog.scrollTop = 0 }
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
  $('coast').checked = brand.coast ?? !brand.logo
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
  const {i18n,...shared} = brand
  const site = {...shared,...images,coast:$('coast').checked,name:$('brandName').value.trim(),attribution:$('attribution').checked}
  for (const key of ['description','support','accent']) site[key] = $(key).value.trim()
  lockBrand(true)
  $('brandError').textContent = t('wait')
  try {
    brand = (await request('/api/manage',{action:'branding',site})).site
    applyIdentity(brand)
    brandDialog.close()
    notice(t('brandSaved'))
  } catch (error) {
    $('brandError').textContent = error.constructor===Error ? error.message : t('offline')
  } finally {
    lockBrand(false)
  }
}

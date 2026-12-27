import {previewReader} from './preview.js'
import { blockEnd, render, articlePath, compared, languageBase, slugAt, topicList } from './format.js'
import {rank} from './search.js'
import {strings, text, shipped} from './strings.js'
import {copy, column} from './copy.js'
import {difference} from './difference.js'
import {jobName, longestJobName} from './job.js'
import {closedLinks, drafted, entries, find, following, waits} from './library.js'

const $ = id => document.getElementById(id)
// The messages the Worker names by code: a person reads them in the interface language, and a translation problem never
// reads as a conflicting edit.
const coded = ['originalFirst','originalMoved','translationExists','wrongLanguage','sourceMoved',
  'badArticle','badReason','badSources','badBrand','textGone','pictureGone',
  'keyName','badKeyName','ownerOnly']
let language = 0, token = '', articles = [], current = null, initial = '', busy = false
// The site's languages when it has several, and the translation being started: {guide,lang}.
let langs = [], pending = null
// The published version whose text was put into the editor, until it is saved.
let taken = null
// After a publish or a draft sent back, the draft to read next: {article,count}, with the list before it and that guide's id.
let next = null
// The check of the open guide's public page.
let checking
// The review that is open. A slow answer for an earlier one does not touch its Publish.
let reviewing
const t = key => copy[key][language]
const fields = { title:160, body:24000, product:64, category:64, keywords:300 }
for (const [id, limit] of Object.entries(fields)) $(id).dataset.limit = limit
$('jobName').dataset.limit = longestJobName
// A browser that limits a field cuts a long paste without a word. So no field has a limit of its own: the text stays
// whole, and what would send it asks here first and says what is too long.
// `sent` is what the API counts of a text, where that is not all of it.
function fits(form, say, sent = text => text) {
  const field = [...form.querySelectorAll('[data-limit]')].find(el => sent(el.value).length > el.dataset.limit)
  if (!field) return true
  const {length} = sent(field.value), limit = Number(field.dataset.limit), count = n => n.toLocaleString(document.documentElement.lang)
  const said = {name:form.querySelector('label[for="'+field.id+'"]').textContent.replace(/ \(.*\)$/,''),
    length:count(length),limit:count(limit),over:count(length-limit)}
  say(t('tooLong').replace(/\{(\w+)\}/g,(_,key) => said[key]),field)
  return false
}
const narrow = matchMedia('(max-width:730px)')
// The interface language a person chose on this device, for a site with several languages.
let chosen
try { chosen = localStorage.getItem('studioLanguage') } catch { /* Without storage the choice lasts until the page closes. */ }
$('interface').replaceChildren(...shipped.map(code => new Option(strings[code].language,code)))
const spoken = code => text(shipped[language])[code]
// With one content language Studio speaks it. With several it speaks the person's choice, else the first
// shipped language of their browser, else the site's default. It never follows the language being edited.
function localize(site) {
  const own = langs.length > 1 || site.languages?.length > 1 ? [chosen,...navigator.languages] : []
  language = column([...own,site.locale].map(code => String(code).slice(0,2).toLowerCase()).find(code => shipped.includes(code)))
  document.documentElement.lang = $('interface').value = shipped[language]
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
// The message stays at the top, at any width. What the keyboard reaches next must not end up under it.
new ResizeObserver(() => { document.documentElement.style.scrollPaddingTop = $('message').offsetHeight+'px' }).observe($('message'))
async function request(path, body) {
  const headers = {}
  if (token && /^\/api\/(manage|pictures|keys)/.test(path)) headers.Authorization = 'Bearer ' + token
  const file = body instanceof Blob
  if (body) headers['Content-Type'] = file ? body.type : 'application/json'
  const response = await fetch(path, {
    method:body ? 'POST' : 'GET', headers, credentials:token || path.startsWith('/api/public')?'omit':'same-origin', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(file ? 60000 : 15000), body:file ? body : JSON.stringify(body)
  })
  // What answers for a server that failed need not be JSON.
  const data = response.status < 500 ? await response.json() : {}
  const refused = response.status === 403 && /^\/api\/(manage|pictures)$/.test(path) && !token
  if (refused) demoted()
  if (!response.ok) throw Object.assign(new Error(coded.includes(data.code) ? t(data.code) : response.status === 409 ? t('stale') :
    refused ? t('reviewerOnly') : [401,403].includes(response.status) ? t(token?'denied':'expiredSession') :
    response.status < 500 ? data.error || t('offline') : t('serverFailed')),{status:response.status})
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
  if (dirty() || busy && !$('workspace').hidden || $('branding').open) { event.preventDefault(); event.returnValue = true }
})
const addressOf = article => articlePath(article.slug, article.lang && languageBase(article.lang,brand.default))
const hasLive = a => a?.publishedVersion != null
const writer = () => access.role === 'writer'
// Readers cannot open a published translation while its original is unpublished.
const withheld = a => hasLive(a) && !hasLive(guideOf(a))
const state = a => t(a?.sentBack ? hasLive(a) && !withheld(a) ? 'sentBackLive' : 'sentBack' : !hasLive(a) ? 'draft' : withheld(a) ? 'withheld' : a.publishedVersion === a.version ? 'published' : 'revision')
const several = () => langs.length > 1
const speaks = () => current?.lang ?? pending?.lang ?? langs[0]
const named = () => langs.includes(speaks()) ? {lang:speaks()} : {}
// The original whose summary lists this article, or the article itself.
const guideOf = a => a && (articles.find(o => o.languages && Object.values(o.languages).some(entry => entry.id === a.id)) ?? a)
const standing = (entry,guide) => t(entry.sentBack ? 'sentBack' : !hasLive(guide) && !['draft','missing'].includes(entry.status) ? 'withheld' : entry.updateWaiting ? 'updateWaiting' : entry.status === 'published' && entry.draftWaiting ? 'revision' : entry.status)
function changed() {
  $('unsaved').hidden = !dirty()
  $('save').disabled = !!current && !dirty()
  $('withdraw').disabled = $('delete').disabled = $('correct').disabled = $('match').disabled = dirty()
  $('proposal').hidden = writer() || !current?.neverPublished
  $('publish').hidden = writer() || hasLive(current) && current.version === current.publishedVersion && !dirty()
  // Only a draft as it was saved, so that the reason is about the text its author gets back.
  // One already sent back can get a better reason. A text a reviewer withdrew is no draft to answer.
  $('sendBack').hidden = writer() || !current || !drafted(current) || current.change?.action === 'unpublish' || dirty()
  $('preview').textContent = t($('publish').hidden ? 'preview' : 'reviewPublish')
  $('onward').hidden = writer() || !next || dirty()
  $('preview').classList.toggle('primary',$('onward').hidden)
}
$('edit').oninput = () => { changed(); notice() }
// What happens next with the open draft of a writer.
const writerNote = () => t(current?.sentBack ? 'writerSentBack' : 'writerNote')
function rights() {
  $('appearance').hidden = $('withdraw').hidden = writer()
  $('writerNote').hidden = !writer()
}
// Only a writer is refused what a reviewer may do, so the owner changed the role while Studio was open.
// The controls follow, and the text in the editor stays.
function demoted() {
  access.role = 'writer'
  rights()
  changed()
  showOriginal(pending?.guide ?? guideOf(current))
  for (const button of $('shown').querySelectorAll('button')) button.hidden = true
}

// What needs someone, by guide: a draft in any language, one that was sent back, a check that is due, a translation left behind.
const needs = {
  draft:rows => rows.some(waits),
  sentBack:rows => rows.some(row => row.sentBack),
  due:rows => rows.some(row => row.due),
  behind:([guide]) => Object.values(guide.languages ?? {}).some(entry => entry.status === 'behind')
}
let only = null
function waiting(groups) {
  const counts = Object.entries(needs).map(([key,test]) => [key,groups.filter(test).length]).filter(([,count]) => count)
  // The last one of a kind was settled: show every guide again.
  if (!counts.some(([key]) => key === only)) only = null
  const focused = $('waiting').contains(document.activeElement) && document.activeElement.dataset.need
  $('waiting').hidden = !counts.length
  $('waiting').setAttribute('aria-label',t('library'))
  $('waiting').replaceChildren(...counts.map(([key,count]) => {
    const b = element('button',t(key)+' · '+count)
    b.type = 'button'
    b.dataset.need = key
    b.setAttribute('aria-pressed',String(only === key))
    b.onclick = () => { only = only === key ? null : key; list() }
    return b
  }))
  if (focused) $('waiting').querySelector('[data-need='+focused+']')?.focus()
}

// Leaves the open guide for another one, or for a translation to start.
function visit(article,start) {
  notice()
  openArticle(article,start)
  $('title').focus({preventScroll:true})
}

function list() {
  const nav = $('articles')
  nav.replaceChildren()
  const groups = entries(articles)
  const tagged = groups.some(([a]) => a.translates)
  const open = pending?.guide ?? guideOf(current)
  waiting(groups)
  for (const rows of find(groups,$('filter').value,brand.locale)) {
    const [a] = rows
    if (only && !needs[only](rows)) continue
    const b = document.createElement('button')
    b.textContent = a.title
    const status = document.createElement('small')
    status.textContent = [tagged && !a.languages && (a.lang ?? brand.default).toUpperCase(),a.category,a.product,!a.languages && state(a)].filter(Boolean).join(' · ')
    if (rows.some(row => row.due)) status.append(status.textContent && ' · ',element('strong',t('due')))
    if (status.textContent && !a.languages) b.append(status)
    if (a.languages) {
      const chips = element('span','')
      chips.className = 'chips'
      // On the line of the chips where it fits, so that the topic makes few entries taller.
      if (status.textContent) chips.append(status)
      chips.append(...langs.map(code => {
        const chip = element('span',code.toUpperCase()+' · '+standing(a.languages[code],a))
        chip.className = 'chip'
        chip.dataset.status = a.languages[code].status
        chip.setAttribute('aria-label',spoken(code)+' · '+standing(a.languages[code],a))
        return chip
      }))
      b.append(chips)
    }
    if (open?.id === a.id) b.setAttribute('aria-current','page')
    b.onclick = () => { if (canLeave()) visit(a) }
    nav.append(b)
  }
  if (!nav.childElementCount && $('filter').value.trim()) nav.textContent = t('empty')
}
$('filter').oninput = list

async function verify(article) {
  $('copy').disabled = true
  $('live').hidden = withheld(article)
  if (withheld(article)) { $('check').textContent = t('originalHidden'); return }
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
    tab.append(element('small',standing(entry,guide)))
    if (code === speaks()) tab.setAttribute('aria-current','true')
    tab.onclick = () => {
      if (code === speaks() || !canLeave()) return
      const other = articles.find(a => a.id === entry.id)
      if (!other && !hasLive(guide)) return notice(t('originalFirst'),true)
      visit(other ?? null,other ? null : {guide,lang:code})
    }
    return tab
  }))
  // On the original, each translation that is behind is one step away.
  const late = guide?.languages && guide === current ? langs.slice(1).filter(code => guide.languages[code].status === 'behind') : []
  $('behindTabs').hidden = !late.length
  $('behindTabs').replaceChildren(t('behindTabs'),...late.flatMap((code,i) => {
    const link = element('a',spoken(code))
    link.href = '#tabs'
    link.onclick = event => { event.preventDefault(); $('tabs').children[langs.indexOf(code)].click() }
    return i ? [', ',link] : [link]
  }))
}
// The label of each part of an article a change can be in.
const called = {title:'question',category:'category',keywords:'terms',product:'productName',opening:'opening',order:'order'}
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
    const parts = [...behind.changed ?? [],...(behind.fields ?? []).map(name => t(called[name]))]
    $('originalChanges').textContent = [parts.length && t('changedIn')+parts.join(' · '),
      behind.removed?.length && t('removedIn')+behind.removed.join(' · ')].filter(Boolean).join('. ')
  } catch { /* The original is still shown in full. */ }
}

function openArticle(article, start = null) {
  current = article
  forget()
  taken = next = null
  pending = article ? null : start
  $('follows').checked = false
  if (narrow.matches) $('library').open = false
  // A new guide starts under the general topic of its language, where readers also find a guide without one.
  const {general} = text(speaks() ?? brand.locale)
  for (const k of Object.keys(fields)) $(k).value = article?.[k] ?? (k === 'category' && !pending ? general : '')
  $('category').placeholder = general
  // A translation's topic is translated like its text.
  $('category').required = !!pending?.guide.category
  // Suggestions come from the guides in the language being written.
  const peers = several() ? articles.filter(a => (a.lang ?? langs[0]) === speaks()) : articles
  const products = new Set(peers.map(a=>a.product || ''))
  if (!article && products.size===1) $('product').value = peers[0].product || ''
  initial = JSON.stringify(values())
  $('state').textContent = pending ? t('newTranslation') : state(article)
  $('sharing').hidden = !hasLive(article)
  $('due').hidden = !article?.due
  $('sourceChanges').hidden = !article?.sourceChanges
  $('sourceChanges').textContent = article?.sourceChanges ? t('sourceChanged')+article.sourceChanges.map(({source,reason}) => source+(reason ? ' ('+reason+')' : '')).join(' · ') : ''
  $('writerNote').textContent = writerNote()
  $('answer').hidden = !article?.sentBack
  $('answer').textContent = article?.sentBack ? t('reason')+' · '+article.sentBack.reason : ''
  $('title').setAttribute('aria-describedby',['state',article?.due && 'due',article?.sentBack && 'answer'].filter(Boolean).join(' '))
  const revised = article?.version !== article?.publishedVersion
  const latest = [answered(article) || article?.change,!revised && article?.checked].filter(Boolean).sort((a,b) => b.time-a.time)[0]
  $('trail').hidden = !latest
  $('past').open = false
  $('changes').replaceChildren()
  $('lastChange').replaceChildren(...latest ? [describe(latest)] : [])
  if (hasLive(article)) {
    $('live').href = addressOf(article)
    checking = verify(article)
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
  langs = data.languages ?? []
  localize(data.site)
  articles = data.articles
  $('language').hidden = !several()
  $('tabs').setAttribute('aria-label',t('languages'))
  $('agentRights').textContent = t(several() ? 'agentRightsLanguages' : 'agentRights')
  if ($('key')) $('key').value = ''
  $('team').hidden = !access.owner
  $('account').hidden = false
  $('agent').hidden = !access.google && !token
  $('accountName').textContent = access.email || ''
  $('login').hidden = true
  $('workspace').hidden = $('out').hidden = false
  rights()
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
  try { await request('/api/team',{action:'accept',id:invite}) } catch { throw Error(t('unavailable')) }
  location.replace('/studio')
})
async function start() {
  const state = await request('/api/access'+(invite?'?invite='+encodeURIComponent(invite):''))
  access = state
  localize(state.site)
  if (state.member && !invite) return run(load)
  if (!state.google) {
    $('welcome').hidden = true
    const label = element('label',t('key'))
    label.dataset.t = label.htmlFor = 'key'
    const key = document.createElement('input')
    Object.assign(key,{id:'key',type:'password',required:true,autocomplete:'current-password'})
    const enter = element('button',t('enter'))
    enter.dataset.t = 'enter'
    enter.className = 'primary'
    const note = element('p',t('keyNote'))
    note.dataset.t = 'keyNote'
    $('login').append(label,key,enter,note)
  } else {
    $('google').hidden = $('shares').hidden = false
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
    } else if (params.has('connect')) $('welcome').textContent = t('connecting')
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
document.addEventListener('click',e=>{ if (e.target!==$('options') && !$('language').contains(e.target)) menu(false) })
$('interface').onchange = () => {
  if (!canLeave()) { $('interface').value = shipped[language]; return }
  chosen = $('interface').value
  try { localStorage.setItem('studioLanguage',chosen) } catch { /* The choice still holds for this visit. */ }
  menu(false)
  run(load)
}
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
  $('connected').replaceChildren()
  $('agentHelp').hidden = $('approvals').hidden = !access.google
  $('jobs').hidden = !access.owner && !token
  $('jobName').placeholder = t('jobNameExample')
  $('jobPower').onchange()
  $('agents').showModal()
  if (access.google) showConnections()
  if (!$('jobs').hidden) refreshKeys()
}
const day = time => new Date(time).toLocaleDateString(document.documentElement.lang,{day:'numeric',month:'short'})
let listing = 0
async function showConnections() {
  const turn = ++listing
  $('connectedNote').textContent = t('wait')
  try {
    const {connections} = await request('/api/connections')
    // The dialog was opened again meanwhile, or a connection was ended: this list is an old one.
    if (turn !== listing) return
    $('connected').replaceChildren(...connections.map(one => {
      const row = element('section',''), end = element('button',t('endConnection')), agent = one.agent || t('unnamedAgent')
      end.type = 'button'
      end.className = 'remove'
      end.setAttribute('aria-label',t('endConnection')+' · '+agent+' · '+one.person)
      end.onclick = async () => {
        if (!confirm(t('endConnection')+' · '+agent+'?')) return
        end.disabled = true
        $('connectedNote').textContent = t('wait')
        try {
          await request('/api/connections',{action:'end',id:one.id,person:one.person})
          // The dialog was opened again meanwhile: its list may be from before the end.
          if (!row.isConnected) return showConnections()
          listing++
          row.remove()
          $('connectedNote').textContent = t('connectionEnded')
          $('copyAgent').focus()
        } catch (error) {
          end.disabled = false
          $('connectedNote').textContent = error.constructor === Error ? error.message : t('offline')
        }
      }
      row.append(element('strong',agent),element('small',[one.person,t('approved')+day(one.since),t('endsOn')+day(one.until)].join(' · ')),end)
      return row
    }))
    $('connectedNote').textContent = connections.length ? '' : t('noConnections')
  } catch (error) {
    if (turn === listing) $('connectedNote').textContent = error.constructor === Error ? error.message : t('offline')
  }
}
// Shows a new key until the dialog closes, or until that key is ended. It cannot be read again.
function showKey({id = '',key = ''} = {},name = '') {
  $('made').hidden = !key
  $('made').dataset.id = id
  $('madeKey').value = key
  $('madeName').textContent = t('newKey')+' · '+name
  $('copyKey').textContent = t('copyKey')
}
$('agents').addEventListener('close',() => showKey())
$('copyKey').onclick = () => copyValue($('madeKey').value,$('copyKey'),$('madeKey'),'keyCopied')
$('jobPower').onchange = () => { $('powerHelp').textContent = t($('jobPower').value+'PowerHelp') }
$('jobForm').onsubmit = event => {
  event.preventDefault()
  if (!fits($('jobForm'),(text,field) => { field.focus(); $('jobNote').textContent = text },jobName)) return
  refreshKeys({action:'create',name:$('jobName').value,power:$('jobPower').value})
}
function keyRow(one) {
  const row = element('section',''), end = element('button',t('endKey'))
  end.type = 'button'
  end.className = 'remove'
  end.setAttribute('aria-label',t('endKey')+' · '+one.name)
  end.onclick = () => { if (confirm(t('endKey')+' · '+one.name+'?')) refreshKeys({action:'end',id:one.id}) }
  row.append(element('strong',one.name),element('small',[t(one.power+'Power'),t('madeBy')+whose(one),day(one.created),
    one.used ? t('lastUsed')+day(one.used) : t('neverUsed')].join(' · ')),end)
  return row
}
async function refreshKeys(data) {
  if ($('jobs').getAttribute('aria-busy') === 'true') return
  $('jobs').setAttribute('aria-busy','true')
  $('jobNote').textContent = t('wait')
  $('jobForm').inert = $('keys').inert = true
  let next
  try {
    const {keys,...made} = await request('/api/keys',data)
    $('keys').replaceChildren(...keys.map(keyRow))
    $('jobNote').textContent = data?.action === 'end' ? t('keyEnded') : keys.length ? '' : t('noKeys')
    if (made.key) {
      showKey(made,data.name.trim())
      $('jobForm').reset()
      $('jobPower').onchange()
      next = $('copyKey')
    } else if (data) next = $('jobName')
    if (!keys.some(one => one.id === $('made').dataset.id)) showKey()
  } catch (error) {
    $('jobNote').textContent = error.constructor === Error ? error.message : t('offline')
    if (data) next = $('jobName')
  } finally {
    $('jobs').setAttribute('aria-busy','false')
    $('jobForm').inert = $('keys').inert = false
    next?.focus()
  }
}
async function copyValue(value,button,input,done = 'copied') {
  try {
    await navigator.clipboard.writeText(value)
    if (!button) return notice(t('copied'))
    button.textContent = t(done)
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
// Who made a change. A named key is said to be one, so that its name never reads as a person's.
function whose({person,agent}) {
  const holder = {key:'keyHolder','editor-key':'editorKey','agent-key':'agentKey'}[person]
  if (person === 'agent-key' && agent) return t('namedKey').replace('{name}',() => agent)
  return (holder ? t(holder) : person)+(agent ? ' '+t('through')+' '+agent : '')
}
// The refusal of the open draft, in the shape of its history entry.
const answered = a => a?.sentBack && {...a.sentBack,action:'save',sources:[],sentBack:true}
function describe(change) {
  const el = element('div','')
  el.className = 'change'
  el.append(element('strong',t(change.sentBack ? 'sentBackBy' : change.action+'By')+' '+whose(change)),
    element('small',new Date(change.time).toLocaleString(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'})))
  if (change.reason) el.append(element('p',t('reason')+' · '+change.reason))
  if (change.sources.length) {
    const list = element('ul','')
    list.append(...change.sources.map(source=>element('li',source)))
    el.append(element('p',t('sources')),list)
  }
  return el
}
// Puts a text that was public before into the editor. Saving and publishing it are ordinary steps, with their own review.
function takeUp(article,version) {
  if (!canLeave()) return
  run(async () => {
    const {text} = await request('/api/manage?'+new URLSearchParams({history:article.id,version}))
    for (const key of Object.keys(fields)) $(key).value = text[key]
    // An earlier translation says nothing yet about the original of today.
    $('follows').checked = false
    taken = version
    changed()
    return t(dirty() ? 'textTaken' : 'textThere')
  }).then(() => {
    if (taken !== version) return
    $('title').focus({preventScroll:true})
    scrollTo(0,0)
  })
}
// Nothing when the request fails or another guide was opened meanwhile.
async function historyOf(article) {
  try {
    const {history} = await request('/api/manage?history='+encodeURIComponent(article.id))
    return current === article ? history : null
  } catch (error) {
    notice(error.constructor === Error ? error.message : t('offline'), true)
  }
}
function changeItem(change) {
  const item = element('li','')
  item.append(describe(change))
  return item
}
async function listChanges() {
  const article = current
  $('changes').replaceChildren()
  const history = article && await historyOf(article)
  if (history) $('changes').replaceChildren(...history.slice(0,100).map(change=>{
    const item = changeItem(change)
    if (change.kept && change.version !== article.version) {
      const use = element('button',t('useText'))
      use.setAttribute('aria-label',t('useText')+' · '+item.querySelector('small').textContent)
      use.type = 'button'
      use.onclick = () => takeUp(article,change.version)
      item.append(use)
    }
    return item
  }))
}
// Above the text under review: the newest change and the newest one with a reason, which a reviewer's own edit may have followed.
// The others since the last publish are folded, so that the text stays near, unless one of them gives a reason too.
async function showReasons() {
  const article = current
  const show = changes => {
    // Why the text changed. A refusal has a label of its own and is no reason for the change.
    const reason = changes.find(change => change.reason && !change.sentBack)
    const first = changes.filter((change,i) => !i || change === reason)
    const others = changes.filter(change => !first.includes(change)).slice(0,10-first.length)
    $('reviewChanges').replaceChildren(...first.map(changeItem))
    $('earlierChanges').replaceChildren(...others.map(changeItem))
    $('earlier').open = others.some(change => change.reason)
    $('earlier').hidden = !others.length
  }
  // The newest one is known before the history arrives, and stays if it never does.
  show(article && drafted(article) ? [answered(article),article.change].filter(Boolean) : [])
  const history = article && await historyOf(article)
  if (history) show(history.filter(change => change.version > (article.publishedVersion ?? 0)))
}
$('past').ontoggle = async () => {
  if ($('past').open) await listChanges()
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
  only = null
  openArticle(null)
  for (const id of ['reviewBody','differences','reviewChanges','earlierChanges']) $(id).replaceChildren()
  $('correctForm').reset()
  $('reviewTitle').textContent = $('reviewCategory').textContent = $('reviewTerms').textContent = $('check').textContent = ''
  $('live').removeAttribute('href')
  notice()
  typed.clear()
  $('key').focus()
}
$('new').onclick = () => {
  if (canLeave()) { notice(); $('filter').value = ''; openArticle(null); $('title').focus() }
}
$('reload').onclick = () => { if (canLeave()) run(load) }

const reread = async () => { articles = (await request('/api/manage')).articles }
// With several languages a change to one text can move another's standing, so the list is read again. After a publish it
// is read again on every site, because somebody else may have published the draft offered next.
async function accept(article, front = true, fresh = false) {
  // A guide saved for the first time has to appear in the list.
  if (!articles.some(a => a.id === article.id)) only = null
  const known = front ? [article,...articles.filter(a => a.id !== article.id)] : articles.map(a => a.id === article.id ? article : a)
  if (several()) await reread()
  // The change is made whether or not the list can be read again.
  else if (!fresh || !await reread().then(() => true,() => false)) articles = known
  if (front) $('filter').value = ''
  openArticle(articles.find(a => a.id === article.id) ?? article)
}
function valid() {
  if (!$('edit').reportValidity()) return false
  for (const id of ['title','body','category']) {
    if ($(id).required && !$(id).value.trim()) { $(id).focus(); notice(t('incomplete'),true); return false }
  }
  return fits($('edit'),(text,field) => { field.focus(); notice(text,true) })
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
  await accept((await request('/api/manage',{action:'save',article,...(taken && {taken})})).article)
}
$('edit').onsubmit = event => {
  event.preventDefault()
  if (valid()) run(async () => {
    const waited = hasLive(current) && current.version !== current.publishedVersion
    await save()
    return t(waited && current.version === current.publishedVersion ? 'dropped' : 'saved')
  })
}
window.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' || $('workspace').hidden) return
  event.preventDefault()
  if (!busy && !$('review').open && !$('branding').open && !$('save').disabled) $('edit').requestSubmit()
})
// Beside the finished text, what publishing it changes for readers, word by word.
async function showDifference() {
  const article = current
  $('difference').hidden = !hasLive(article) || article.version === article.publishedVersion && !dirty()
  if ($('difference').hidden) return
  $('difference').open = true
  $('differences').textContent = t('wait')
  let live, reached
  try {
    live = (await request('/api/public?'+new URLSearchParams(named()))).articles.find(a => a.id === article.id)
    reached = true
  } catch { /* The note says so. */ }
  if (current !== article) return
  const found = live ? difference(live,values()) : []
  $('differences').replaceChildren(...found.map(({field,section,parts}) => {
    const entry = element('div')
    const name = field === 'body' ? section : t(called[field])
    if (name) entry.append(element('small',name))
    const text = element('p')
    text.append(...parts.flatMap(({kind,text,pieces = [text],picture}) => {
      const shown = pieces.map((piece,i) => i % 2 ? element('strong',piece) : piece)
      if (kind === 'same') return shown
      const mark = element(kind), said = element('span',t(kind)+' ')
      said.className = 'sr'
      mark.append(said,...shown)
      if (picture) {
        // Its description is the text beside it.
        const image = element('img','')
        image.src = picture
        image.alt = ''
        mark.className = 'pictured'
        mark.append(image)
      }
      return mark
    }))
    entry.append(text)
    return entry
  }))
  // Readers do not see a translation while its original is unpublished, so the catalog leaves it out.
  if (!found.length) $('differences').textContent = t(live ? 'sameText' : reached && article.translates ? 'originalHidden' : 'noPublished')
}
$('preview').onclick = () => {
  if (!valid()) return
  $('reviewTitle').textContent = $('title').value
  // Publishing for the first time fixes the address, which an agent may have chosen.
  $('reviewCategory').textContent = [$('product').value,$('category').value || $('category').placeholder].filter(Boolean).join(' › ')+
    (current && !hasLive(current) ? ' · '+addressOf(current) : '')
  const terms = $('keywords').value.trim()
  $('reviewTerms').textContent = terms ? t('terms') + ' · ' + terms : ''
  $('reviewBody').replaceChildren()
  render($('reviewBody'),$('body').value)
  for (const a of $('reviewBody').querySelectorAll('a')) a.target = '_blank'
  const left = !writer() && current?.languages ? langs.slice(1).filter(code => ['published','behind'].includes(current.languages[code].status)) : []
  const staysBehind = !$('publish').hidden && !$('followsLabel').hidden && !$('follows').checked
  $('publicNote').textContent = (writer() ? writerNote() : t('publicNote'))+
    (left.length ? ' '+t('behindNote')+left.map(spoken).join(', ')+'.' : '')+(staysBehind ? ' '+t('staysBehind') : '')
  const closed = closedLinks([...$('reviewBody').querySelectorAll('a')].map(a => a.getAttribute('href')),articles,{id:current?.id,langs,origin:location.origin})
  if (closed.length) $('publicNote').prepend(element('strong',t('closedLinks')+closed.map(name => t('quoted').replace('{name}',() => name)).join(', ')+'.'),' ')
  $('publicNote').hidden = !writer() && $('publish').hidden
  // What arrives late moves the page, and may be the reason not to publish. Publish waits for it.
  const opened = reviewing = {}
  $('publish').disabled = true
  Promise.allSettled([showReasons(),showDifference()]).then(() => { if (reviewing === opened) $('publish').disabled = false })
  $('review').showModal()
  $('review').scrollTop = 0
}
$('back').onclick = () => $('review').close()
// Offers the next waiting draft. One that is gone by the time the reviewer selects it is passed over then.
function offer(before, id) {
  const found = following(before,entries(articles),id)
  next = found && {...found,before,id}
  if (next) $('next').textContent = t('nextDraft').replace('{count}',next.count)
  changed()
  // A guide no reader ever saw has no links to share.
  for (const id of ['onward','sharing']) $(id).scrollIntoView({block:'nearest'})
}
// The page takes no focus while it works. Then the keyboard goes to the next draft or, when none waits, to the link once the
// public page is checked, unless the person went on meanwhile.
async function settle() {
  if (!$('onward').hidden) return $('next').focus({preventScroll:true})
  const article = current
  if (!hasLive(article)) return $('title').focus({preventScroll:true})
  await checking
  if (current === article && document.activeElement === document.body) $($('copy').disabled ? 'live' : 'copy').focus({preventScroll:true})
}
function transition(action) {
  const before = entries(articles), guide = pending?.guide ?? guideOf(current)
  let done = false
  run(async () => {
    if (action === 'publish') await save()
    const {id,version} = current
    await accept((await request('/api/manage',{action,id,version,...named()})).article,true,action === 'publish')
    if (action === 'publish') {
      offer(before,guide?.id)
      done = true
    }
    // An edit by hand does not say which revision of a changed source it follows.
    return t(action !== 'publish' ? 'removed' : current.sourceChanges ? 'publishedDue' : 'published')
  }).then(() => { if (done) settle() })
}
$('next').onclick = () => {
  const {before,id} = next, {id:open} = current
  run(async () => {
    await reread()
    const found = following(before,entries(articles),id)
    openArticle(found?.article ?? articles.find(a => a.id === open) ?? null)
    if (found) return ''
    $('sharing').scrollIntoView({block:'nearest'})
    return t('noDrafts')
  }).then(() => { if (current?.id === open) settle(); else $('title').focus({preventScroll:true}) })
}
$('publish').onclick = () => { $('review').close(); transition('publish') }
$('withdraw').onclick = () => { if (confirm(t('withdraw'))) transition('unpublish') }
// An agent's proposal nobody wants, or a guide started by mistake. The original of a deleted translation stays open.
$('delete').onclick = () => {
  const {id,version} = current, guide = guideOf(current)
  if (confirm(t('confirmDelete'))) run(async () => {
    await request('/api/manage',{action:'delete',id,version})
    articles = articles.filter(a => a.id !== id)
    openArticle(null)
    // The draft is gone whether or not the list can be read again.
    if (several()) try {
      articles = (await request('/api/manage')).articles
      openArticle(articles.find(a => a.id === guide.id) ?? null)
    } catch { /* The next reload shows the languages as they are. */ }
    return t('deleted')
  // The page takes no focus while it works.
  }).then(() => $(current?.id === id && !writer() ? 'delete' : 'title').focus({preventScroll:true}))
}
// One form takes the reason for a check, for a translation that still matches its original and for a draft sent back.
const asks = {
  check:{title:'stillCorrect',help:'checkHelp',submit:'recordCheck',done:'checkSaved'},
  match:{title:'matches',help:'matchHelp',submit:'confirmMatch',done:'matchSaved'},
  sendBack:{title:'sendBack',help:'sendBackHelp',submit:'confirmSendBack',done:'sentBackDone'}
}
// What was typed for a call that failed, by action and guide, until one succeeds or the text it was about has moved on.
const typed = new Map()
function forget() {
  for (const [key,{id,version}] of typed) if (articles.find(a => a.id === id)?.version !== version) typed.delete(key)
}
function ask(action) {
  const {title,help,submit} = asks[action], kept = typed.get(action+' '+current.id)
  $('correctForm').dataset.action = action
  $('correctReason').value = kept?.reason ?? (action === 'sendBack' && current.sentBack?.reason || '')
  $('correctSources').value = kept?.sources ?? ''
  $('correctOrigin').hidden = action === 'sendBack'
  $('correctTitle').textContent = t(title)
  $('correctHelp').textContent = t(help)
  $('correctSubmit').textContent = t(submit)
  $('correctNote').textContent = ''
  $('correctDialog').showModal()
}
$('correct').onclick = () => ask('check')
$('match').onclick = () => ask('match')
$('sendBack').onclick = () => ask('sendBack')
$('correctForm').onsubmit = event => {
  event.preventDefault()
  if (!fits($('correctForm'),(text,field) => { field.focus(); $('correctNote').textContent = text })) return
  const {id,version} = current
  const {action} = $('correctForm').dataset
  // What this page showed as changed, not what may have been recorded since.
  const relies = action === 'check' && current.sourceChanges ? compared(current.relies,current.sourceChanges) : undefined
  const reason = $('correctReason').value
  const sources = $('correctSources').value.split('\n').map(line => line.trim()).filter(Boolean)
  const back = action === 'sendBack', before = entries(articles), guide = guideOf(current)
  const offered = back ? {before,id:guide.id} : next, key = action+' '+id
  typed.set(key,{id,version,reason,sources:$('correctSources').value})
  $('correctNote').textContent = t('wait')
  $('correctForm').inert = true
  run(async () => {
    const {article} = await request('/api/manage',{action,id,version,reason,...(!back && {sources,relies}),...named()})
    typed.delete(key)
    $('correctDialog').close()
    $('review').close()
    await accept(article,false,back)
    // Studio itself asks for a check after a publish that follows a changed source, so the offer stays.
    if (offered) offer(offered.before,offered.id)
    return t(asks[action].done)
  }).then(() => {
    $('correctForm').inert = false
    if (!typed.has(key)) { if (offered) settle(); return }
    // The form stays open with what was typed. The message of the page is behind it.
    $('correctNote').textContent = $('message').textContent
    $('correctReason').focus()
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

// The picture is drawn again before it leaves the browser. That fits its size and drops the place and device a camera
// writes into a file. A tall screenshot keeps its width, up to the 16 million pixels every browser can draw.
async function fitted(file) {
  if (file.size > 5000000 || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error(t('badImage'))
  const bitmap = await createImageBitmap(file).catch(() => { throw Error(t('badImage')) })
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
  const encoded = type => new Promise(resolve => canvas.toBlob(resolve,type,.88))
  for (let scale = Math.min(1,1600/bitmap.width,Math.sqrt(16e6/bitmap.width/bitmap.height));; scale *= .8) {
    canvas.width = Math.max(1,Math.round(bitmap.width*scale))
    canvas.height = Math.max(1,Math.round(bitmap.height*scale))
    pen.fillStyle = '#fff'
    pen.fillRect(0,0,canvas.width,canvas.height)
    pen.drawImage(bitmap,0,0,canvas.width,canvas.height)
    let blob = await encoded('image/webp')
    // A browser that cannot write WebP answers with a PNG, which is large for a photo.
    if (blob.type !== 'image/webp') blob = await encoded('image/jpeg')
    if (blob.size <= 500000) { bitmap.close(); return blob }
  }
}
// A block on lines of its own, with a blank line on each side. Returns where it starts.
function insertBlock(area,block,at) {
  const before = area.value.slice(0,at), after = area.value.slice(at)
  const gap = (text,edge) => !text || edge.test(text) ? '' : /^\n|\n$/.test(text) ? '\n' : '\n\n'
  const start = gap(before,/\n\n$/), whole = start+block+gap(after,/^\n\n/)
  if (area.value.length+whole.length > fields.body) throw Error(t('answerFull'))
  area.setRangeText(whole,at,at,'end')
  changed()
  return at+start.length
}
$('addTable').onclick = () => {
  const area = $('body'), example = t('tableExample')
  try {
    const start = insertBlock(area,example,blockEnd(area.value,area.selectionEnd))
    area.focus()
    // The first heading is selected, ready to be typed over.
    area.setSelectionRange(start+2,start+example.indexOf(' |',2))
  } catch (error) { notice(error.message,true) }
}
async function addPicture(file) {
  const area = $('body'), at = blockEnd(area.value,area.selectionEnd)
  let ready
  await run(async () => { ready = await fitted(file); return '' })
  const answer = ready && prompt(t('pictureAlt'))
  const said = answer?.replace(/[[\]\s]+/g,' ').trim()
  if (said === '') notice(t('pictureAlt'),true)
  if (said) await run(async () => {
    // The line is the description and an address of 44 characters, with its marks and the blank lines around it.
    if (area.value.length+said.length+53 > fields.body) throw Error(t('answerFull'))
    const {path} = await request('/api/pictures',ready)
    insertBlock(area,'!['+said+']('+path+')',at)
    return t('pictureAdded')
  })
  area.focus()
}
$('addPicture').onclick = () => $('pictureFile').click()
$('pictureFile').onchange = () => {
  const [file] = $('pictureFile').files
  if (file) addPicture(file).then(() => { $('pictureFile').value = '' })
}
// A screenshot in the clipboard is a picture without text. A copied table brings both, and its text is what people want.
$('body').onpaste = event => {
  const file = [...event.clipboardData.files].find(item => item.type.startsWith('image/'))
  if (!file || event.clipboardData.types.includes('text/plain')) return
  event.preventDefault()
  addPicture(file)
}
async function showPictures(change) {
  $('galleryNote').textContent = t('wait')
  try {
    const {pictures} = await request('/api/pictures',change)
    $('galleryNote').textContent = change ? t('pictureRemoved') : pictures.length ? '' : t('noPictures')
    $('shown').replaceChildren(...pictures.map(({path,person,agent,time,guides}) => {
      const row = element('section',''), image = element('img',''), about = element('div','')
      image.src = path
      image.alt = ''
      image.loading = 'lazy'
      const shows = guides.length ? t('shownIn')+guides.join(' · ') : t('shownNowhere')
      const added = t('addedBy')+whose({person,agent})+' · '+new Date(time).toLocaleString(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'})
      about.append(element('strong',shows),element('small',added))
      row.append(image,about)
      if (!writer()) {
        const remove = element('button',t('removePicture'))
        remove.type = 'button'
        remove.setAttribute('aria-label',[remove.textContent,shows,added].join(' · '))
        remove.onclick = () => { if (confirm(t('confirmPicture'))) showPictures({remove:path}) }
        about.append(remove)
      }
      return row
    }))
    // The button that was used is gone.
    if (change) $('gallery').querySelector('[data-close]').focus()
  } catch (error) {
    $('galleryNote').textContent = error.constructor === Error ? error.message : t('offline')
  }
}
// The guides readers voted against come first, as in the agent's report. Each opens in the editor.
$('activity').onclick = async () => {
  $('used').replaceChildren()
  $('usageNote').textContent = t('wait')
  $('usage').showModal()
  try {
    const {report} = await request('/api/manage?report=28')
    const {searches,misses} = report.totals
    const seen = report.articles.map(row => ({...row,article:articles.find(a => a.slug === row.slug)}))
      .filter(({article,view,yes,no}) => article && view+yes+no)
    $('usageNote').textContent = !searches && !seen.length ? t('noActivity') : t('searches')+searches+(misses ? ' · '+t('misses')+misses : '')
    $('used').replaceChildren(...seen.map(({article,view,read,yes,no}) => {
      const row = element('section',''), open = element('button',article.title)
      open.type = 'button'
      open.onclick = () => {
        if (!canLeave()) return
        $('usage').close()
        visit(article)
      }
      row.append(open,element('small',[several() && article.lang?.toUpperCase(),t('views')+view,t('reads')+read,t('yesVotes')+yes,t('noVotes')+no].filter(Boolean).join(' · ')))
      return row
    }))
  } catch (error) {
    $('usageNote').textContent = error.constructor === Error ? error.message : t('offline')
  }
}
$('pictures').onclick = () => {
  $('shown').replaceChildren()
  $('gallery').showModal()
  showPictures()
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
// From what readers see, never from a draft: the names of this list are public.
let listed = '', leading = '', asked = 0, address = null
async function showOrder() {
  const turn = ++asked
  $('topicOrder').hidden = $('guideOrder').hidden = true
  $('orderNote').textContent = ''
  try {
    const {site,articles,signals} = await request('/api/public')
    // The dialog was opened again meanwhile: a late answer must not replace what the owner types.
    if (turn !== asked) return
    const topics = topicList(rank(articles,'',signals,site.locale),site)
    $('topics').value = listed = topics.join('\n')
    $('topicOrder').hidden = topics.length < 2
    address = line => slugAt(line,articles,site.guides)
    $('firstGuides').value = leading = (site.guides ?? []).map(slug => location.origin+articlePath(slug)).join('\n')
    $('guideOrder').hidden = articles.length < 2
  } catch {
    // The order stays as it is, and the other settings can be changed.
    if (turn === asked) $('orderNote').textContent = t('orderFailed')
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
  $('coast').checked = brand.coast ?? !brand.logo
  $('attribution').checked = brand.attribution
  showOrder()
  // One name and welcome message for each other language of the site. An empty one uses the shared text.
  const hint = element('p',t('sharedHint'))
  hint.className = 'hint'
  $('brandLanguages').hidden = !several()
  $('brandLanguages').replaceChildren(...!several() ? [] : [...langs.slice(1).flatMap(code =>
    [['brandName','input',80,'name'],['description','textarea',320,'description']].flatMap(([key,tag,limit,name]) => {
      const field = Object.assign(element(tag,''),{id:key+'-'+code,lang:code,value:brand.i18n?.[code]?.[name] ?? ''})
      field.dataset.limit = limit
      if (tag === 'textarea') field.rows = 2
      const label = element('label',t(key)+' · '+strings[code].language)
      label.htmlFor = field.id
      return [label,field]
    })),hint])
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
        if (data.length <= (icon?32000:60000)) {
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
  if (!fits($('brandForm'),(text,field) => { field.focus(); $('brandError').textContent = text })) return
  const {i18n,topics,guides,...shared} = brand
  const site = {...shared,...images,coast:$('coast').checked,name:$('brandName').value.trim(),attribution:$('attribution').checked}
  for (const key of ['description','support','accent']) site[key] = $(key).value.trim()
  if (several()) site.i18n = Object.fromEntries(langs.slice(1).map(code =>
    [code,{name:$('brandName-'+code).value,description:$('description-'+code).value}]))
  // Only an order the owner touched is sent. Without it the home page keeps the one it has.
  if (!$('topicOrder').hidden && $('topics').value !== listed) site.topics = $('topics').value.split('\n')
  if (!$('guideOrder').hidden && $('firstGuides').value !== leading) {
    const lines = $('firstGuides').value.split('\n').filter(line => line.trim())
    const unknown = lines.find(line => !address(line))
    if (unknown) {
      $('brandError').textContent = t('noSuchGuide')+unknown.trim()
      return $('firstGuides').focus()
    }
    site.guides = lines.map(address)
  }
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

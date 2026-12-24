import {strings, text} from './strings.js'

// Every dynamic value is escaped. Only this module emits guide markup.
const escapes = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}
export function escape(value) {
  return String(value).replace(/[&<>"']/g, c => escapes[c])
}

// A link or media address on this site: one leading slash, no backslash.
const local = String.raw`\/(?![\/\\])[^\s)\\]*`
// Bold and code come first, as in `pattern`: a link written inside them is text.
const address = new RegExp(String.raw`\*\*[^*\n]+\*\*|\`[^\`\n]+\`|\]\((https?:\/\/[^\s)]+|${local})\)`, 'gi')
// The label of a link holds no bracket, so in `[see [prices](…)]` only the inner one is a link. The words of a picture may.
// They are two groups, because Safari before 16.4 cannot load a file that looks behind in a pattern.
const pattern = new RegExp(String.raw`\*\*([^*\n]+)\*\*|\`([^\`\n]+)\`|(?:(!)\[([^\]\n]+)|\[([^\[\]\n]+))\]\((https?:\/\/[^\s)]+|${local})\)`, 'gi')

function inline(line, textOnly = false) {
  let offset = 0, html = ''
  for (const match of line.matchAll(pattern)) {
    html += escape(line.slice(offset, match.index))
    const [, bold, code, media, words, linked, href] = match, label = words ?? linked
    if (textOnly) html += escape(bold || code || label)
    else if (bold) html += '<strong>'+escape(bold)+'</strong>'
    else if (code) html += '<code>'+escape(code)+'</code>'
    else if (media && /^\/media\/[\w.-]+\.(png|jpe?g|webp|avif|gif)$/i.test(href)) {
      html += '<img loading="lazy" src="'+escape(href)+'" alt="'+escape(label)+'">'
    } else if (media && /^\/media\/[\w.-]+\.(mp4|webm)$/i.test(href)) {
      html += '<video controls playsinline preload="metadata" aria-label="'+escape(label)+'" src="'+escape(href)+'"></video>'
    } else html += '<a href="'+escape(href)+'" rel="noreferrer">'+escape(label)+'</a>'
    offset = match.index + match[0].length
  }
  return html + escape(line.slice(offset))
}

// A text cut where its bold begins and ends, without the marks. Every second piece is bold.
// A flow shows its line as typed.
export function boldPieces(text) {
  const pieces = []
  let offset = 0
  for (const match of text.matchAll(pattern)) {
    const start = text.lastIndexOf('\n', match.index) + 1
    if (!match[1] || flow(text.slice(start).split('\n', 1)[0].trim())) continue
    pieces.push(text.slice(offset, match.index), match[1])
    offset = match.index + match[0].length
  }
  return [...pieces, text.slice(offset)]
}

// The words a reader sees: links and pictures without their addresses.
export const withoutAddresses = body => String(body ?? '').replace(address, (text, href) => href ? '] ' : text)

// A caption and at least two steps, or the line is ordinary text.
export function flow(line) {
  if (!line.startsWith('!flow ')) return null
  const [caption,...list] = line.slice(6).split(' | ')
  return caption && list.length>=2 && list.every(s=>s.trim()) ? {caption,list} : null
}

export function headingText(line) {
  return line.startsWith('## ') ? line.slice(3) : null
}

const listItem = line => /^[-*] /.test(line)

// The cells of a line with a pipe. `\|` is a pipe inside a cell. A flow, a heading or a list item is never a row.
function cells(raw) {
  const line = raw?.trim().replaceAll('\\|','\0')
  if (!line?.includes('|') || listItem(line) || headingText(line) !== null || flow(line)) return null
  return line.replace(/^\||\|$/g,'').split('|').map(cell => cell.replaceAll('\0','|').trim())
}

// The lines of a text, with each table as one {head,rows} of cells. A table is a header, a line of dashes with as many
// cells, then every line with a pipe. Without the header and the dashes a line stays ordinary text.
export function withTables(lines) {
  const items = []
  for (let i = 0; i < lines.length; i++) {
    const head = cells(lines[i]), dashes = head && cells(lines[i+1])
    if (dashes?.length === head?.length && dashes?.every(cell => /^:?-+:?$/.test(cell))) {
      const rows = []
      for (i += 2; cells(lines[i]); i++) rows.push(cells(lines[i]))
      i--
      items.push({head,rows})
    } else items.push(lines[i])
  }
  return items
}

// Where a new picture or table goes: after the line this place is in, or after the whole table. It never cuts one in two.
export function blockEnd(text, at) {
  const lines = text.split('\n')
  let end = -1
  for (const {head,rows} of withTables(lines)) {
    end += lines.splice(0,head ? rows.length+2 : 1).join('\n').length+1
    if (end >= at) break
  }
  return end
}

// The first cell of a row names the row, unless it is empty. A short row ends in one empty cell as wide as what is
// missing. A long one widens the table and has no heading there.
// The box scrolls when its table is wider than the text, so the keyboard can reach it. Its first words are its label.
function tableBlock({head,rows}) {
  const width = Math.max(head.length,...rows.map(row => row.length))
  const line = (row,cell) => '<tr>'+row.map(cell).join('')+
    (row.length < width ? '<td colspan="'+(width-row.length)+'"></td>' : '')+'</tr>'
  const label = [head,...rows].map(row => row.filter(Boolean).map(cell => inline(cell,true)).join(', ')).find(Boolean) ?? ''
  return {tag:'div',attr:' class="table" role="group" tabindex="0" aria-label="'+label+'"',lines:['<table><thead>'+
    line(head,cell => cell ? '<th scope="col">'+inline(cell)+'</th>' : '<td></td>')+'</thead><tbody>'+
    rows.map(row => line(row,(cell,i) => i || !cell ? '<td>'+inline(cell)+'</td>' : '<th scope="row">'+inline(cell)+'</th>')).join('')+'</tbody></table>']}
}

// The first paragraph in the words the page shows, cut at a word.
export function excerpt(body, max) {
  const lines = body.trim().split(/\n\s*\n/)[0].split('\n')
  const words = withTables(lines).map(raw => {
    if (raw.head) return [raw.head,...raw.rows].map(row => row.filter(Boolean).join(', ')).filter(Boolean).join('; ')
    const line = raw.trim(), steps = flow(line)
    return steps ? steps.caption+': '+steps.list.map(step => step.trim()).join(', ') : headingText(line) ?? line.replace(/^[-*] /, '')
  })
  const plain = words.join('\n').replace(pattern, (_, bold, code, media, words, label) => bold || code || words || label).replace(/\s+/g, ' ').trim()
  return plain.length > max ? plain.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : plain
}

export function markup(body, sectionIds, onHeading) {
  let index = 0
  const blocks = []
  let group
  for (const raw of withTables(body.split(/\r?\n/))) {
    if (raw.head) { blocks.push(tableBlock(raw)); group = null; continue }
    const line = raw.trim()
    if (!line) { group = null; continue }
    const steps = flow(line)
    if (steps) {
      blocks.push({tag:'figure',lines:['<figcaption>'+escape(steps.caption)+'</figcaption><ol>'+
        steps.list.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ol>']})
      group = null
      continue
    }
    const tag = headingText(line) !== null ? 'h2' : listItem(line) ? 'ul' : 'p'
    if (group?.tag !== tag || tag === 'h2') {
      let attr = ''
      if (tag === 'h2') {
        const id = sectionIds?.[index]
        index++
        const anchor = 'section-'+(Number.isSafeInteger(id) && id > 0 ? id : index)
        attr = ' id="'+anchor+'"'
        onHeading?.(anchor,inline(headingText(line),true))
      }
      group = {tag,attr,lines:[]}
      blocks.push(group)
    }
    group.lines.push(tag === 'ul' ? '<li>'+inline(line.slice(2))+'</li>' : inline(tag === 'h2' ? line.slice(3) : line))
  }
  return blocks.map(({tag,attr='',lines})=>'<'+tag+attr+'>'+lines.join(tag==='p'?'<br>':'')+'</'+tag+'>').join('')
}

export function render(container, body, sectionIds) {
  container.innerHTML = markup(body, sectionIds)
}

// The sources of a live text at their latest revisions: what a check of it states.
export const compared = (relies, changes) => relies.filter(item => item.revision).map(({source,revision}) =>
  ({source,revision:changes.find(change => change.source === source)?.revision ?? revision}))

// The links and pictures of this site with their full address, for a copy that is read elsewhere. A link inside code or bold is text on the page and stays as it is written.
export const fullAddresses = (body, origin) => body.replace(address, (text, href) => href?.startsWith('/') ? '](' + origin + href + ')' : text)

// The default language keeps bare addresses. Every other language lives under its code.
export const languageBase = (lang, first) => lang === first ? '' : '/' + lang
export const articlePath = (slug, base = '') => base + '/a/' + encodeURIComponent(slug)

// A translation keeps the links of its original. Each one opens the guide in the language being read where that is
// published, at its start, because sections are numbered per text. A link to its own original stays: it was put there on purpose.
// Guides that name the site's full address are treated the same.
export function followLanguage(item, articles, site, origin) {
  const own = new Map(articles.filter(a => a.slug !== item.slug && a.alternates?.[site.default])
    .map(a => [a.alternates[site.default], articlePath(a.slug, site.base)]))
  return own.size ? item.body.replace(address, (link, href) => {
    const to = href && own.get((href.startsWith(origin + '/') ? href.slice(origin.length) : href).split('#')[0])
    return to ? '](' + to + ')' : link
  }) : item.body
}

// The other languages as plain links: the same guide where it is published, otherwise that language's home.
export function languageLinks(site, alternates = {}) {
  const {languages = [], locale} = site
  if (languages.length < 2) return ''
  return '<span class="languages">'+languages.map(code => code === locale
    ? '<span lang="'+code+'" aria-current="true">'+strings[code].language+'</span>'
    : '<a href="'+escape(alternates[code] ?? languageBase(code,site.default)+'/')+'" lang="'+code+'" hreflang="'+code+'">'+
      strings[code].language+'</a>').join('')+'</span>'
}

export function productPath(name) {
  return '#product-' + encodeURIComponent(name)
}

export function topicPath(category, product) {
  const prefix = product !== undefined ? productPath(product) + '/' : '#'
  return prefix + 'topic-' + encodeURIComponent(category)
}

export function selectedProduct(articles, hash) {
  if (!hash.startsWith('#product-')) return null
  const key = hash.split('/')[0]
  const match = articles.find(a => productPath(a.product || '') === key)
  return match ? match.product || '' : null
}

export function directory(articles, site, hash = '') {
  const t = text(site.locale)
  const home = (site.base ?? '')+'/'
  const products = new Map()
  for (const article of articles) {
    const name = article.product || ''
    if (!products.has(name)) products.set(name, [])
    products.get(name).push(article)
  }
  const current = selectedProduct(articles, hash)
  const names = [...products.keys()].sort((a,b)=>a.localeCompare(b))
  const label = name => escape(name || t.otherGuides)
  const many = names.length > 1
  const legacyTopic = hash.startsWith('#topic-') && articles.some(a=>topicPath(a.category || t.general)===hash)
  const switcher = many ? '<div class="products"><a href="'+home+'"'+(current===null?' aria-current="page"':'')+'>'+
    t.allProducts+'</a>'+names.map(name=>
    '<a href="'+home+escape(productPath(name))+'"'+(current===name?' aria-current="page"':'')+'>'+label(name)+'</a>').join('')+'</div>' : ''
  // A second language lists only its own guides. The default language has them all, and the line counts
  // the ones this language lacks when the catalog says how many.
  const more = site.untranslated
  const elsewhere = site.default && site.locale !== site.default && more !== 0 ? '<p class="elsewhere">'+
    (more ? more+(more===1?t.moreGuide:t.moreGuides) : t.everyGuide)+
    '<a href="/" hreflang="'+site.default+'">'+t[site.default]+'</a>.</p>' : ''
  return switcher + names.map(name=>{
    if (current!==null && current!==name) return ''
    const items = products.get(name)
    if (legacyTopic && !items.some(a=>topicPath(a.category || t.general)===hash)) return ''
    const title = name || many ? '<div class="product-title"><h2><a href="'+home+escape(productPath(name))+'">'+
      label(name)+'</a></h2><small>'+items.length+(items.length===1?t.guide:t.guides)+'</small></div>' : ''
    return title + topicGrid(items, site, hash, name || many ? name : undefined, !many || current!==null)
  }).join('') + elsewhere
}

// The owner's list for editing: the stored names as they are, in use or not, then the other topics as the home page has them.
export function topicList(articles, site) {
  return [...new Set([...site.topics ?? [],...articles.map(a => a.category || text(site.locale).general)])].slice(0,100)
}

// The original an address leads to, also when it was copied from another language, from another host of this
// help center or with a section at its end. A guide listed before keeps its place while it is not published.
export function slugAt(line, articles, listed = []) {
  const address = line.trim()
  // Two addresses on one line: keeping only the first would lose the other without a word.
  if (/\s/.test(address) || address.split('/a/').length > 2) return null
  const [,slug] = address.replace(/[?#].*$/,'').match(/^(?:[^,]*\/a\/)?([^,/]+?)(?:\.md)?\/?$/) ?? []
  const guide = articles.find(a => a.slug === slug || Object.values(a.alternates ?? {}).some(path => path.split('/').pop() === slug))
  return guide?.slug ?? (listed.includes(slug) ? slug : null)
}

// What the owner listed first, in that order. The rest follows as it comes.
function inOrder(items, listed = [], name) {
  const place = item => listed.includes(name(item)) ? listed.indexOf(name(item)) : listed.length
  return [...items].sort((a,b) => place(a)-place(b))
}

function topicGrid(articles, site, hash, name, showFilters) {
  const t = text(site.locale)
  const home = (site.base ?? '')+'/'
  const groups = new Map()
  for (const item of articles) {
    const category = item.category || t.general
    if (!groups.has(category)) groups.set(category,[])
    groups.get(category).push(item)
  }
  const shown = inOrder(groups, site.topics, ([category]) => category)
  const active = shown.map(([c]) => c).find(c => topicPath(c,name)===hash || topicPath(c)===hash)
  const all = name !== undefined ? productPath(name) : ''
  const filters = '<div class="topics"><a href="'+home+escape(all)+'"'+(!active?' aria-current="page"':'')+'>'+
    t.allTopics+'</a>'+shown.map(([c]) =>
    '<a href="'+home+escape(topicPath(c,name))+'"'+(active===c?' aria-current="page"':'')+'>'+escape(c)+'</a>').join('')+'</div>'
  return (showFilters && groups.size>1?filters:'')+'<div class="grid">'+shown.map(([c,items])=>{
    if (active && c!==active) return ''
    return '<section class="group" id="'+escape(topicPath(c,name).slice(1))+'"><h2>'+escape(c)+'<small>'+items.length+'</small></h2>'+
      inOrder(items, site.guides, item => item.slug).map(item=>'<a class="entry" href="'+escape(articlePath(item.slug,site.base))+'">'+escape(item.title)+'</a>').join('')+'</section>'
  }).join('')+'</div>'
}

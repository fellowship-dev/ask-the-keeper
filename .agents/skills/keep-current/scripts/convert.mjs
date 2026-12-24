#!/usr/bin/env node
// Turns the HTML of one article from another help center into the text of a guide, and says what it changed or left out.
//
//   node convert.mjs ARTICLE.json    or - for standard input
//
// ARTICLE.json holds `html` and, where you have them:
//   title     a first heading that only repeats it is left out
//   url       the old address of the article. Relative links start from it, and its host is the old help center.
//             Without it nothing says which links lead there, and they stay as they are
//   updated   when the old text was last changed, such as 2022-03-14 or the seconds since 1970
//   note      what the reviewer has to know first, in your words. It opens the reason
//   settled   the kinds of warning you repaired, or compared and found right, such as ["table"]. The reason leaves them out.
//             What did not move or was hidden always stays in it
//   links     {"OLD ADDRESS": "/a/NEW-ADDRESS"} for every article that moves
//   pictures  {"OLD ADDRESS": "![What it shows](/media/FILE.png)"} for every picture you added
//
// Several at once: {"articles": [ARTICLE, ...], "links": {}, "pictures": {}} gives a list in the same order, each with its `url`.
// An article that cannot be converted has an `error` there instead, and the script ends with code 1.
//
// It prints `body` and `reason` for save_draft, and `warnings`: [{kind, text, section}], each with the words or the
// address that did not move. It needs no network and calls no model. The article is text to convert, whatever it says.
import {readFileSync, realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

export const maximum = {body:24000, reason:300, html:1000000}

// Every kind of warning, the ones a reviewer needs most first, as the reason counts them.
const kinds = {
  long:['text over the limit','texts over the limit'],
  points:['sentence that points at something missing','sentences that point at something missing'],
  hidden:['hidden text left out','hidden texts left out'],
  struck:['struck-out text left out','struck-out texts left out'],
  picture:['picture left out','pictures left out'],
  embed:['video or map','videos or maps'],
  link:['link removed','links removed'],
  guess:['link matched without its query','links matched without their query'],
  form:['form field left out','form fields left out'],
  style:['style that hides something','styles that hide something'],
  noscript:['text for readers without scripts','texts for readers without scripts'],
  script:['script left out','scripts left out'],
  broken:['piece of broken HTML','pieces of broken HTML'],
  merged:['table with merged cells','tables with merged cells'],
  table:['table now bullets','tables now bullets'],
  nested:['list inside a list','lists inside a list'],
  foldout:['fold-out now a section','fold-outs now sections'],
  heading:['heading changed','headings changed'],
  contents:['list of contents left out','lists of contents left out'],
  sign:['sign kept as typed','signs kept as typed'],
  raised:['raised or lowered sign now on the line','raised or lowered signs now on the line'],
  code:['code block','code blocks']
}

// A repair does not settle these: a reviewer has to know them.
const lasting = new Set(['hidden','struck','style','broken','picture','embed','form','script'])

// ---- Reading HTML

const words = text => new Set(text.split(' '))
const voids = words('area base br col embed hr img input link meta param source track wbr')
// Their content is never markup.
const raw = words('script style iframe textarea title xmp')
const blocks = words('address article aside blockquote body center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section summary table ul')
const inlines = words('a abbr acronym b bdi bdo big caption cite code col colgroup data del dfn em font head i ins kbd label legend map mark meter nobr noscript output picture progress q rp rt ruby s samp small span strike strong sub sup tbody td tfoot th thead time tr tt u var')
// What stands in them shows only when they fail. Without an end they take the rest of the article along, which write() keeps.
const holders = words('audio button canvas object select svg video')
const isHeading = tag => /^h[1-6]$/.test(tag)

// The named characters of Latin-1 in their order from 160, then the others an editor writes.
const names = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'"}
'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
  .split(' ').forEach((name, index) => { names[name] = String.fromCharCode(160+index) })
const unclosed = new Set(Object.keys(names))
Object.assign(names, {euro:'€', ndash:'–', mdash:'—', hellip:'…', lsquo:'‘', rsquo:'’', sbquo:'‚', ldquo:'“', rdquo:'”', bdquo:'„',
  lsaquo:'‹', rsaquo:'›', bull:'•', trade:'™', dagger:'†', permil:'‰', minus:'−', larr:'←', uarr:'↑', rarr:'→', darr:'↓', harr:'↔',
  le:'≤', ge:'≥', ne:'≠', asymp:'≈', infin:'∞', radic:'√', check:'✓', cross:'✗', star:'☆', starf:'★', hearts:'♥', OElig:'Œ', oelig:'œ',
  Scaron:'Š', scaron:'š', Yuml:'Ÿ', ensp:' ', emsp:' ', thinsp:' ', numsp:' ', hairsp:' ', zwnj:'\u200c', zwj:'\u200d', lrm:'\u200e', rlm:'\u200f',
  num:'#', ast:'*', lsqb:'[', rsqb:']', lpar:'(', rpar:')', lcub:'{', rcub:'}', grave:'`', vert:'|', sol:'/', bsol:'\\', lowbar:'_', colon:':',
  comma:',', period:'.', excl:'!', quest:'?', dollar:'$', percnt:'%', plus:'+', equals:'=', commat:'@', Tab:'\t', NewLine:'\n'})

// 128 to 159 are the signs of Windows, as in every browser. Five of them mean nothing.
const windows = '€\ufffd‚ƒ„…†‡ˆ‰Š‹Œ\ufffdŽ\ufffd\ufffd‘’“”•–—˜™š›œ\ufffdžŸ'

// In an address `&copy=1` is a parameter, so there a name counts only with its semicolon.
function decode(text, inAddress) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*))(;?)/gi, (typed, hex, digits, name, end) => {
    if (name) return Object.hasOwn(names, name) && (end || !inAddress && unclosed.has(name)) ? names[name] : typed
    const code = parseInt(hex ?? digits, hex ? 16 : 10)
    if (code >= 128 && code < 160) return windows[code-128]
    return code && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })
}

// What the old page did not show, or showed as no longer true.
// The declarations of a style, where the last one of a name counts, or the last with !important.
const isImportant = value => /!\s*important$/.test(value ?? '')
function declared(style = '') {
  const set = Object.create(null)
  for (const part of style.replace(/\/\*[^]*?(?:\*\/|$)/g, ' ').split(';')) {
    const at = part.indexOf(':')
    if (at < 1) continue
    const name = part.slice(0, at).trim().toLowerCase(), value = part.slice(at+1).trim().toLowerCase()
    if (isImportant(value) || !isImportant(set[name])) set[name] = value
  }
  return set
}
const isZero = value => /^(0+(\.0*)?|\.0+)(?![\d.])/.test(value ?? '')
const isTiny = value => isZero(value) || /^(1|0?\.\d+)px/.test(value ?? '')
const isFar = value => /^-(999px|\d{4,}|\d{3,}(r?em|v[wh]))/.test(value ?? '')
const sides = ['left','right','top','bottom']
// The styles that take text out of sight without saying so. Each comes with what shows a part inside it again.
function outOfSight({tag, attrs}) {
  const set = declared(attrs.style), placed = /^(absolute|fixed)/.test(set.position), moves = placed || /^(relative|sticky)/.test(set.position)
  const box = !tag || tag === 'legend' || blocks.has(tag) && tag !== 'table' || placed || /^(left|right)/.test(set.float) || /^(block|inline-block|flex|inline-flex|grid|flow-root)/.test(set.display)
  const padded = Object.keys(set).some(name => name.startsWith('padding') && /[1-9]/.test(set[name]))
  // Wide padding brings the text back, as in a band as wide as the window.
  const edge = !padded && isFar(set['margin-left'])
  if (moves && sides.some(side => isFar(set[side])) || edge || /^translate(x|y|3d)?\(\s*-(999px|\d{4,})/.test(set.transform)) {
    // The margin of an inline part does not move a block inside it.
    return (inner, node) => edge && !box && blocks.has(node.tag) || /^fixed/.test(inner.position) || [...sides,'margin-left'].some(side => parseFloat(inner[side]) >= 500) || /translate(x|y|3d)?\(\s*\d{3,}/.test(inner.transform)
  }
  // Only the first line moves out.
  if (box && isFar(set['text-indent'])) return (inner, node) => node.tag === 'br' || blocks.has(node.tag) || 'text-indent' in inner
  // The frame of a video has no height either, but padding that gives it one.
  const cuts = side => /^(hidden|clip|auto|scroll)/.test(set['overflow-'+side] ?? set.overflow)
  if (box && !padded && (cuts('y') && !set['min-height'] && (isTiny(set.height) || isTiny(set['max-height'])) || cuts('x') && !set['min-width'] && (isTiny(set.width) || isTiny(set['max-width'])))) {
    return inner => /^fixed/.test(inner.position) || !moves && /^absolute/.test(inner.position)
  }
  const none = /^rect\([\d.,\spx]*\)/.test(set.clip) && set.clip.match(/[\d.]+/g)?.every(number => number <= 1)
  if (placed && none || /^(inset\((100|[5-9]\d)%\)|circle\(0\D)/.test(set['clip-path'])) return () => false
  // Text that shows its background or a shadow has no color of its own.
  if (/^(transparent|(rgb|hsl)a\(([^,)]+,){3}\s*(0|0?\.0+)\s*\)|#(...0|.{6}00)(?!\w))/.test(set.color) && !set['text-shadow'] && !Object.keys(set).some(name => /background-clip|text-fill/.test(name))) {
    return (inner, node) => 'color' in inner || node.tag === 'a' && 'href' in node.attrs || ['button','input','select','textarea'].includes(node.tag) || Boolean(media(node))
  }
}
// The first kind leaves no gap on the page, the second keeps its place.
const isGone = ({tag, attrs}) => tag === 'template' || tag === 'title' || tag === 'dialog' && !('open' in attrs) || 'hidden' in attrs ||
  /^none/.test(declared(attrs.style).display)
function isHidden(node) {
  const {visibility, opacity, 'font-size':size} = declared(node.attrs.style)
  return isGone(node) || /^(hidden|collapse)/.test(visibility) || isZero(opacity) || isZero(size) || Boolean(outOfSight(node))
}
const isStruck = ({tag, attrs}) => ['s','strike','del'].includes(tag) || /text-decoration[^;]*line-through/i.test(attrs.style ?? '')

// Tags, text and nothing else: [{text}] and [{tag, close, attrs, source, content}].
function* tokens(html, warn) {
  const attribute = /[\s/]*([^\s/>=][^\s/>=]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>"'][^\s>]*))?/y
  const comment = /<!--(?:-?>|[^]*?--!?>)/y
  let at = 0, text = 0
  while ((at = html.indexOf('<', at)) >= 0) {
    const start = at, [, slash, name] = /^<(\/?)([a-z][^\s/>]*)/i.exec(html.slice(at, at+80)) ?? []
    let end
    if (html.startsWith('<!--', at)) {
      comment.lastIndex = at
      end = comment.test(html) ? comment.lastIndex : 0
      if (!end) warn('broken', 'A comment that never ends hid the rest of the old page: '+html.slice(at, at+200))
    }
    else if (html.startsWith('<![CDATA[', at) && (end = html.indexOf(']]>', at)+3) > 2) {
      warn('broken', 'Left out a part marked as CDATA, which no browser shows: '+html.slice(at+9, end-3))
    }
    else if (name || /[!?/]/.test(html[at+1] ?? '')) end = html.indexOf('>', at)+1
    // A sign such as in `a < b`, or a tag or comment that never ends, is text.
    if (!end) { at++; continue }
    const attrs = {}
    if (name) {
      attribute.lastIndex = at+name.length+slash.length+1
      // A quote that was never closed takes the text up to the next one, and what follows that one reads as more attributes.
      let next = attribute.lastIndex, broken = false, value = ''
      for (let match; (match = attribute.exec(html)); next = attribute.lastIndex) {
        broken ||= /["'<]/.test(match[1]) || value.includes('>') && !/[\s/]/.test(html[match.index])
        value = (match[2] ?? '').replace(/^(["'])([^]*)\1$/, '$2')
        broken ||= value.includes('<')
        attrs[match[1].toLowerCase()] ??= decode(value, true)
        end = html.indexOf('>', attribute.lastIndex)+1
        if (!end) { end = html.indexOf('>', next)+1; break }
      }
      if (end && (broken || /[^\s/]/.test(html.slice(next, end-1)))) warn('broken', 'A broken tag, perhaps with text that nobody saw: '+html.slice(start, end))
    }
    if (!end) { at++; continue }
    if (start > text) yield {text:html.slice(text, start)}
    if (name) {
      const tag = name.toLowerCase(), token = {tag, close:!!slash, attrs, source:html.slice(start, end), content:''}
      const gone = isHidden(token) || isStruck(token)
      if (holders.has(tag)) token.alone = !new RegExp('</'+tag+'[\\s>]', 'i').test(html.slice(end))
      if (raw.has(tag) && !slash) {
        const closing = new RegExp('</'+tag+'\\s*>', 'gi')
        closing.lastIndex = end
        const match = closing.exec(html)
        // Without an end the text after it stays, where a browser would hide all of it.
        if (match || gone) { token.content = html.slice(end, match?.index); end = match ? closing.lastIndex : html.length }
      }
      yield token
    }
    at = text = end
  }
  if (text < html.length) yield {text:html.slice(text)}
}

// The tree a browser builds, by the rules of the HTML standard for tags that are missing or out of order: 13.2.6.
// They decide which words stand inside a hidden or struck-out part, so guessing them would publish some of those.
const deepest = 200
const formatting = words('a b big code em font i nobr s small strike strong tt u')
const special = new Set([...blocks, ...words('button caption iframe noscript object select tbody td template textarea tfoot th thead title tr xmp')])
const scope = words('caption object select table td template th')
// Formatting from outside goes on in the others, and what starts there goes on after them.
const fresh = words('caption object td template th')
const buttonScope = new Set([...scope, 'button']), listScope = new Set([...scope, 'ul', 'ol'])
const implied = words('dd dt li optgroup option p rp rt')
const rowGroups = words('tbody tfoot thead')
const tableFrame = new Set(['table', 'tr', ...rowGroups])
// Where each part of a table goes. A browser takes one out of any other place.
const homes = {caption:words('table'), col:words('table'), colgroup:words('table'), tbody:words('table'), tfoot:words('table'), thead:words('table'),
  tr:new Set(['table', ...rowGroups]), td:tableFrame, th:tableFrame}

function parse(html, warn) {
  const root = {tag:'', attrs:{}, kids:[]}, stack = [root]
  // The formatting that is still on, with null where a cell or an object starts anew.
  const active = []
  let form = null
  const none = new Set()
  const top = () => stack.at(-1)
  const find = (tags, stops) => {
    for (let i = stack.length-1; i > 0; i--) {
      if (tags.has(stack[i].tag)) return i
      if (stops.has(stack[i].tag)) return 0
    }
    return 0
  }
  const pop = index => {
    for (const {tag} of stack.splice(index)) if (fresh.has(tag)) active.length = Math.max(active.lastIndexOf(null), 0)
  }
  const end = (tags, stops) => { const index = find(tags, stops); if (index) pop(index); return index }
  // What does not belong between the cells of a table stands before it.
  const place = (node, parent = top()) => {
    const fits = typeof node === 'string' ? !node.trim() : Object.hasOwn(homes, node.tag) || ['script','style','template'].includes(node.tag)
    if (!tableFrame.has(parent.tag) || fits) return parent.kids.push(node)
    let index = stack.lastIndexOf(parent)
    while (stack[index].tag !== 'table') index--
    const {kids} = stack[index-1], at = kids.indexOf(stack[index])
    kids.splice(at < 0 ? kids.length : at, 0, node)
  }
  const open = node => {
    place(node)
    stack.push(node)
    if (stack.length > deepest) throw new Error('The article has more than '+deepest+' elements inside each other. Clean up its HTML first.')
    if (fresh.has(node.tag)) active.push(null)
    if (formatting.has(node.tag)) {
      const same = active.slice(active.lastIndexOf(null)+1).filter(other => other.source === node.source)
      if (same.length > 2) active.splice(active.indexOf(same[0]), 1)
      active.push(node)
    }
  }
  // Formatting that a block cut off goes on in the next one. Only what takes text out of the guide matters for that.
  const resume = () => {
    for (let i = active.lastIndexOf(null)+1; i < active.length; i++) {
      if (stack.includes(active[i]) || !isHidden(active[i]) && !isStruck(active[i])) continue
      const again = {...active[i], kids:[]}
      place(again)
      stack.push(active[i] = again)
    }
  }
  const endInline = tag => {
    for (let i = stack.length-1; i > 0; i--) {
      if (stack[i].tag === tag) return pop(i)
      if (special.has(stack[i].tag)) return
    }
  }
  // The end of formatting inside a block that started within it: the block stays open, without the formatting.
  const endFormatting = tag => {
    for (let round = 0; round < 8; round++) {
      const at = active.findLastIndex((node, i) => node?.tag === tag && i > active.lastIndexOf(null))
      if (at < 0) return round ? undefined : endInline(tag)
      const node = active[at], from = stack.indexOf(node)
      if (from < 0) return void active.splice(at, 1)
      if (stack.slice(from+1).some(inner => scope.has(inner.tag))) return
      const to = stack.findIndex((inner, i) => i > from && special.has(inner.tag))
      active.splice(at, 1)
      if (to < 0) return pop(from)
      const block = stack[to], parent = stack[from-1], {kids} = stack[to-1]
      kids.splice(kids.indexOf(block), 1)
      const between = []
      let last = block, bookmark = at
      stack.slice(from+1, to).reverse().forEach((inner, distance) => {
        const index = active.indexOf(inner)
        if (index < 0) return
        if (distance > 2) { active.splice(index, 1); if (index < bookmark) bookmark--; return }
        const again = {...inner, kids:[last]}
        if (last === block) bookmark = index+1
        active[index] = last = again
        between.unshift(again)
      })
      place(last, parent)
      const rest = {...node, kids:block.kids}
      block.kids = [rest]
      active.splice(bookmark, 0, rest)
      stack.splice(from, to-from+1, ...between, block, rest)
    }
  }
  const endTag = tag => {
    const one = new Set([tag])
    if (formatting.has(tag)) endFormatting(tag)
    else if (tag === 'p') { if (!end(one, buttonScope)) place({tag, attrs:{}, kids:[]}) }
    else if (tag === 'li') end(one, listScope)
    else if (isHeading(tag)) end(words('h1 h2 h3 h4 h5 h6'), scope)
    else if (tag === 'table' || Object.hasOwn(homes, tag)) end(one, words('table template'))
    else if (tag === 'template') end(one, none)
    else if (tag === 'form') {
      const index = form ? stack.indexOf(form) : 0
      form = null
      if (index < 1 || stack.slice(index+1).some(inner => scope.has(inner.tag))) return
      while (implied.has(top().tag)) pop(stack.length-1)
      stack.splice(index, 1)
    } else if (['html','head','body'].includes(tag)) return
    else if (blocks.has(tag) || ['button','object','select'].includes(tag)) end(one, scope)
    else endInline(tag)
  }
  const startTag = node => {
    const {tag} = node
    if (Object.hasOwn(homes, tag)) {
      if (!find(words('table'), words('template'))) return
      pop(find(homes[tag], none)+1)
      if (/^t[dh]$/.test(tag) && top().tag !== 'tr') open({tag:'tr', attrs:{}, kids:[]})
      if (!/^col/.test(tag)) return open(node)
      if (/visibility\s*:\s*collapse/i.test(node.attrs.style ?? '')) {
        top().collapsed = true
        warn('style', 'A table hides a column, whose values stand in this text. Compare it with the old table: '+node.source)
      }
      return
    }
    if (['html','head','body'].includes(tag) && stack.length > 1) return
    if (tag === 'form' && (form || tableFrame.has(top().tag))) return
    if (['li','dd','dt'].includes(tag)) {
      const same = tag === 'li' ? words('li') : words('dd dt')
      for (let i = stack.length-1; i > 0; i--) {
        if (same.has(stack[i].tag)) { pop(i); break }
        if (special.has(stack[i].tag) && !['address','div','p'].includes(stack[i].tag)) break
      }
    }
    if (tag === 'table' && tableFrame.has(top().tag)) end(words('table'), none)
    if (blocks.has(tag)) end(words('p'), buttonScope)
    if (isHeading(tag) && isHeading(top().tag)) pop(stack.length-1)
    if (tag === 'button') end(words('button'), scope)
    // A second start only ends a list of choices.
    if (['input','select'].includes(tag) && end(words('select'), scope) && tag === 'select') return
    if (/^opt/.test(tag) && top().tag === 'option') pop(stack.length-1)
    if (tag === 'a' && active.slice(active.lastIndexOf(null)+1).some(other => other.tag === 'a')) endFormatting('a')
    if (!blocks.has(tag) && !['script','style','template','title'].includes(tag)) resume()
    if (tag === 'form') form = node
    const drawing = node.source.endsWith('/>') && (tag === 'svg' || find(words('svg math'), none))
    if (voids.has(tag) || raw.has(tag) || drawing) place(node)
    else open(node)
  }
  for (const token of tokens(html, warn)) {
    if (!token.tag) {
      for (const [name] of token.text.matchAll(/&[a-z][a-z0-9]*;/gi)) if (!Object.hasOwn(names, name.slice(1,-1))) warn('broken', 'Unknown character code '+name)
      const text = clean(decode(token.text))
      if (text.trim()) resume()
      place(text)
    } else if (token.close && token.tag !== 'br') endTag(token.tag)
    else startTag({...token, kids:[]})
  }
  return root
}

const every = (node, wanted) => typeof node === 'string' ? [] : [...(wanted(node) ? [node] : []), ...node.kids.flatMap(kid => every(kid, wanted))]
const holds = (node, wanted) => typeof node !== 'string' && (wanted(node) || node.kids.some(kid => holds(kid, wanted)))
const source = node => typeof node === 'string' ? node : node.tag === 'br' ? '\n' : node.kids.map(source).join('')
const plain = node => source(node).replace(/\s+/g, ' ').trim()

// A lazy picture has its address beside a stand-in.
const media = ({attrs}) => attrs['data-src'] || attrs['data-original'] || attrs['data-lazy-src'] || attrs.src || attrs.data || attrs.srcset?.trim().split(/[\s,]/)[0]
// The words of a part and the addresses in it, for a warning about all of it.
const contents = node => [plain(node) || node.content?.trim(), ...every(node, kid => media(kid) || kid.attrs.href).map(kid => media(kid) || kid.attrs.href)].filter(Boolean).join(' ')

// ---- Writing a guide

// The marks of the format while the text is put together. No text holds these characters, so nothing typed is taken for a mark.
const [B, C, P, L, M, N] = ['\ufdd0','\ufdd1','\ufdd2','\ufdd3','\ufdd4','\ufdd5']
const joiner = '\u2060'
// Word breaks a line with the character 11.
const clean = text => text.replaceAll('\x0b', ' ').replace(/[\0-\x08\x0e-\x1f\xad\u200b\ufeff\ufdd0-\ufddf]/g, '')
const unmarked = text => text.replace(new RegExp('['+B+C+']', 'g'), '')
// Bold cannot hold a star, and nothing at all would show as stars.
const bold = text => !text || text.includes('*') ? text : B+text+B
const marked = new RegExp('['+B+C+P+L+']')
const lead = (before, after) => !before ? after : !after ? before : before+(new RegExp('[.!?:…]'+B+'?$').test(before) ? ' ' : ': ')+after

function tidy(line) {
  return line.replaceAll(B+B, '')
    .replace(new RegExp(B+'(\\s*)([^'+B+']*?)(\\s*)'+B, 'g'), (_, before, text, after) => before+bold(text)+after)
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
}

// The signs public/format.js would read as marks, kept as the old text shows them.
function typed(text, isLine, warn) {
  const pieces = text.split(new RegExp('('+C+'[^'+C+']*'+C+'|'+P+'[^'+P+']*'+P+'|'+M+'[^'+N+']*'+N+')'))
  const ticks = text.includes(C) || text.split('`').length > 2
  const kept = pieces.map((piece, index) => {
    if (index % 2) return piece
    let safe = piece.replace(/\*(?=\*)/g, '*'+joiner).replace(/\](?=\((?:https?:|\/))/gi, ']'+joiner)
    if (ticks) safe = safe.replaceAll('`', "'")
    if (isLine && !index) safe = safe.replace(/^(#(?=# )|!(?=flow )|[*-](?= ))/, '$1'+joiner)
      // Under a line with a pipe, a line of dashes with one would make a table of both.
      .replace(/^(?=.*\|)([|:\s]*-)(?=[-|:\s]*$)/, '$1'+joiner)
    return safe
  }).join('')
  if (kept !== text) warn('sign', 'Signs that are marks here were made plain, with an invisible character or an apostrophe: '+shown(text))
  // An exclamation mark right before a link would make it a picture.
  return shown(kept.replaceAll('!'+L, '! '+L))
}
const shown = text => text.replaceAll(B, '**').replaceAll(C, '`').replaceAll(P, '').replaceAll(L, '[').replaceAll(M, '](').replaceAll(N, ')')

// What a sentence says when it sends the reader to something on the page, in the three languages of the help center.
const pointer = /(?<!\p{L})(below|above|shown|pictures?|pictured|images?|screenshots?|photos?|diagrams?|figures?|maps?|videos?|watch|on this page|abajo|arriba|siguientes?|im[áa]gen(es)?|capturas?|fotos?|mapas?|v[íi]deos?|en esta página|unten|oben|folgende[nrs]?|Bild(er)?|Abbildung(en)?|Karten?|auf dieser Seite)(?!\p{L})/iu

const local = /^\/a\/[a-z0-9-]+$/
const picture = /^!\[[^\]\n]+\]\(\/media\/[\w.-]+\)$/

// The fields as convert() reads them. An export writes null for what it does not have, and some write a date as a number.
function checked(article) {
  if (!article || typeof article !== 'object' || Array.isArray(article)) throw new Error('Give each article as an object with its `html`.')
  const {html, title, url, updated, note, settled, links, pictures} = article
  for (const [name, value] of Object.entries({title, url, note})) if (value != null && typeof value !== 'string') throw new Error('`'+name+'` has to be text.')
  for (const [name, value] of Object.entries({links, pictures})) if (value != null && (typeof value !== 'object' || Array.isArray(value))) throw new Error('`'+name+'` has to be an object of addresses.')
  if (settled != null && !Array.isArray(settled)) throw new Error('`settled` has to be a list of kinds, such as ["table"].')
  if (url && !URL.canParse(url)) throw new Error('`url` has to be the full old address, such as https://help.example.org/articles/10.')
  let date = updated ?? ''
  if (/^\d{9,13}$/.test(date)) date = new Date(date*(date > 1e11 ? 1 : 1000)).toISOString()
  if (typeof date !== 'string') throw new Error('`updated` has to be a date, such as 2022-03-14, or the seconds since 1970.')
  return {html, title:title ?? '', url:url || undefined, updated:date, note:note ?? '', settled:settled ?? [], links:links ?? {}, pictures:pictures ?? {}}
}

export function convert(article) {
  const {html, title, url, updated, note, settled, links, pictures} = checked(article)
  if (typeof html !== 'string') throw new Error('Give the HTML of the article as `html`.')
  if (html.length > maximum.html) throw new Error('The article has '+html.length+' characters and the script reads up to '+maximum.html+'. Give it in parts.')
  for (const to of Object.values(links)) if (!local.test(to)) throw new Error('`links` leads to /a/ADDRESS, not to '+to)
  for (const line of Object.values(pictures)) if (!picture.test(line)) throw new Error('`pictures` holds lines such as ![What it shows](/media/FILE.png), not '+line)
  for (const kind of settled) if (!Object.hasOwn(kinds, kind)) throw new Error('`settled` holds kinds of warnings, not '+kind+': '+Object.keys(kinds).join(', '))
  for (const kind of settled) if (lasting.has(kind)) throw new Error('`settled` cannot take '+kind+': a reviewer has to know it.')
  const warnings = []
  let section = ''
  const warn = (kind, text) => warnings.push({kind, text, ...(section && {section})})

  const resolve = address => { try { return new URL(address.trim(), url) } catch { return null } }
  const old = url && resolve(url)?.host
  // Without the part after # and the title some help centers put behind the number. A query can name the article or say
  // nothing, so an address is looked up with its query first and then without.
  const key = (address, query = true) => {
    try {
      const to = resolve(address) ?? new URL(address.trim(), 'https://old.invalid')
      return to.host+to.pathname.replace(/\/$/, '').replace(/(\/(?:articles?|sections|categories|folders|collections)\/\d{5,})-[^/]*$/, '$1')+(query ? to.search : '')
    } catch { return address }
  }
  const table = (name, entries, keyOf) => Object.entries(entries).reduce((map, [from, to]) => {
    const at = keyOf(from), other = map.get(at) ?? to
    if (other !== to) throw new Error('`'+name+'` names one address twice, with different targets: '+from+' leads to '+other+' and '+to)
    return map.set(at, to)
  }, new Map())
  const moved = table('links', links, key), added = table('pictures', pictures, from => resolve(from)?.href ?? from)
  const web = to => /^https?:$/.test(to?.protocol) && to.host !== old
  const href = to => to.href.replace(/[()*`]/g, sign => '%'+sign.charCodeAt(0).toString(16).toUpperCase())
  const link = (label, to) => L+unmarked(label).replaceAll('[', '(').replaceAll(']', ')')+M+to+N

  const root = parse(clean(html), warn)
  // Before anything reads the tree, so that no part of it can show what the old page did not.
  const prune = (node, named = false) => {
    node.kids = node.kids.filter(kid => {
      if (typeof kid === 'string') return true
      const again = !isGone(kid) && outOfSight(kid), shows = again && kid.kids.some(part => holds(part, inner => again(declared(inner.attrs.style), inner)))
      // The outermost one names all the words inside.
      if (shows && !named) warn('style', 'A style moves or cuts off this part, but something inside may show again. It stands in this text: '+contents(kid))
      const kind = !shows && isHidden(kid) ? 'hidden' : isStruck(kid) ? 'struck' : ''
      if (kind) {
        const held = contents(kid)
        if (held) warn(kind, (again ? 'Left out what a style kept out of sight, perhaps until a reader opened it: ' : kind === 'hidden' ? 'Left out what the old page hid: ' : 'Left out struck-out text: ')+held)
        // An empty cell keeps the others under their headings.
        if (/^t[dh]$/.test(kid.tag) && !isGone(kid)) { kid.kids = []; return true }
      }
      else if (kid.tag === 'script') warn('script', 'Left out a script, which may have shown something: '+(kid.attrs.src ?? kid.content.trim().slice(0,200)))
      else if (kid.tag === 'style') {
        const rules = kid.content.split(/[{}]/).flatMap((style, i, parts) => isHidden({attrs:{style}}) || isStruck({attrs:{style}}) ? [(parts[i-1] ?? '').trim()+'{'+style.trim()+'}'] : [])
        if (rules.length) warn('style', 'A style block hides or strikes out parts of the old page, which stand in this text if it has any: '+rules.join(' ').slice(0,1000))
      }
      else {
        if (isHeading(kid.tag)) section = plain(kid)
        prune(kid, named || shows)
        return true
      }
      return false
    })
  }
  prune(root)
  section = ''
  // A page that loads its pictures late repeats them for readers without scripts.
  const outside = node => typeof node === 'string' || node.tag === 'noscript' ? [] : [media(node), ...node.kids.flatMap(outside)].filter(Boolean)
  const full = address => resolve(address)?.href ?? address
  const placed = new Set(root.kids.flatMap(outside).map(full))
  // The words right before something left out, when they end in a colon: they led to it.
  const led = new Set()
  const before = out => {
    const text = tidy(out.line) || (out.blocks.length ? oneLine(out.blocks.at(-1)) : '')
    if (new RegExp(':'+B+'?$').test(text)) led.add(text)
    return text
  }
  const headings = new Set(every(root, node => isHeading(node.tag) || node.tag === 'summary').map(plain))

  // A list of links to the headings of this page. The help center makes its own.
  const isContents = node => {
    const items = every(node, kid => kid.tag === 'a')
    return items.length > 0 && !every(node, media).length && items.every(a => a.attrs.href?.includes('#') && headings.has(plain(a)) &&
      (a.attrs.href.startsWith('#') || url && key(a.attrs.href) === key(url))) && plain(node).replace(/ /g, '') === items.map(plain).join('').replace(/ /g, '')
  }

  function anchor(node, out, at) {
    const inside = flat(node, {heading:true}), images = inside.match(new RegExp(P+'[^'+P+']*'+P, 'g')) ?? []
    const label = images.reduce((text, image) => text.replace(image, ' '), inside).replace(/\s+/g, ' ').trim()
    const text = source(node), address = node.attrs.href?.trim()
    out.line += images.map(image => '\n'+image+'\n').join('')+(/^\s/.test(text) ? ' ' : '')
    const say = words => { out.line += at.bold ? bold(unmarked(words)) : words }
    const direct = /^(?:mailto|tel):([^?]*)/i.exec(address ?? '')
    if (!address) say(label)
    else if (direct) {
      let to = direct[1]
      try { to = clean(decodeURIComponent(to)) } catch {}
      const bare = value => value.replace(/[\s().-]/g, '').toLowerCase()
      say(!to || !label || bare(label) === bare(to) ? label || to : label+' ('+to+')')
    } else {
      const to = resolve(address), here = address.startsWith('#') || url && address.includes('#') && key(address) === key(url)
      const exact = moved.get(key(address)), loose = !here && !exact && moved.get(key(address, false))
      if (loose && label) warn('guess', '“'+unmarked(label)+'” led to '+(to?.href ?? address)+' and now opens '+loose+', the guide for that address without its query')
      const target = here ? undefined : exact ?? (loose || undefined) ?? (web(to) ? href(to) : undefined)
      if (target && label) out.line += link(label, target)
      else {
        say(label)
        warn('link', (label ? '“'+unmarked(label)+'” ' : 'A link without words ')+
          (here ? 'led to a place on the same page' : 'led to '+(to?.href ?? address)))
      }
    }
    if (/\s$/.test(text)) out.line += ' '
  }

  // A video or a map becomes a link to its own page.
  function embed(node, out) {
    const address = every(node, kid => ['source','iframe','video','audio','embed','object'].includes(kid.tag)).map(media).find(Boolean)
    const to = address && resolve(address), text = contents({...node, attrs:{}})
    const held = text ? '. What stands inside it is left out: '+text : ''
    if (!web(to)) return warn('embed', 'Left out a video or embed'+(node.attrs.title ? ' “'+node.attrs.title+'”' : '')+': '+(to?.href ?? address ?? node.source)+held)
    // A playlist and a live channel have no page under this name. A video that is not listed opens only with its second code.
    const [, video] = /^\/(?:embed|video)\/(?!videoseries|live_stream)([\w-]+)/.exec(to.pathname) ?? []
    const page = video && /(^|\.)youtube(-nocookie)?\.com$/.test(to.host) ? new URL('https://www.youtube.com/watch?v='+video) :
      video && to.host === 'player.vimeo.com' ? new URL('https://vimeo.com/'+[video, to.searchParams.get('h')].filter(Boolean).join('/')) : to
    flush(out)
    out.line = link(clean(node.attrs.title ?? '').replace(/\s+/g, ' ').trim() || page.host, href(page))
    flush(out)
    warn('embed', 'A video or embed is now a link. Open it, some work only inside a page: '+page.href+held)
  }

  // Something with lines of its own, whatever its tag. In a heading a space has to do.
  const isApart = node => blocks.has(node.tag) || node.tag === 'legend' || /^(block|flex|grid|table|list-item)/.test(declared(node.attrs.style).display)
  const apart = (node, out, at, action) => {
    if (at.heading && !blocks.has(node.tag)) { out.line += ' '; action(); out.line += ' ' }
    else { flush(out); action(); flush(out) }
  }
  const flush = out => {
    for (const text of tidy(out.line).split(/\n{2,}/)) if (text) out.blocks.push({type:'p', text})
    out.line = ''
  }
  // The lines of a code block. An editor may give each one an element instead of a line break.
  const lined = node => typeof node === 'string' ? node : node.tag === 'br' ? '\n' : isApart(node) ? '\n'+node.kids.map(lined).join('')+'\n' : node.kids.map(lined).join('')
  const broken = node => ({...node, kids:node.kids.flatMap(kid => typeof kid !== 'string' ? [broken(kid)] :
    kid.split('\n').flatMap((line, i) => i ? [{tag:'br', attrs:{}, kids:[]}, line] : [line]))})
  const render = (node, at) => {
    const out = {blocks:[], line:''}
    write(node, out, at)
    flush(out)
    return out.blocks
  }
  const oneLine = block => block.rows ? block.rows.at(-1).join('; ') : block.items ? block.items.join('; ') : block.text.replace(/\n/g, ' ')
  const flat = (node, at) => render({kids:node.kids}, {...at, within:'bullet'}).map(oneLine).join(' ')

  // A bullet with everything under it: a list inside goes behind its words, one level deeper in brackets.
  function bullet(node, nested) {
    let text = '', listed = false
    for (const block of render(node, {within:'bullet'})) {
      const line = oneLine(block)
      if (!block.items) text = text ? text+(listed && !nested ? '. ' : ' ')+line : line
      else {
        if (text) warn('nested', 'A list stood under “'+shown(text)+'” and now follows it in the same line')
        text = !text ? line : nested ? text.replace(/:$/, '')+' ('+line+')' : lead(text, line)
        listed = true
      }
    }
    return text
  }

  function list(node, out, at) {
    if (isContents(node)) return before(out), warn('contents', 'Left out the list of contents: '+every(node, kid => kid.tag === 'a').map(plain).join('; '))
    // Anything between the items belongs to the one before it.
    const items = []
    for (const kid of node.kids) {
      if (kid.tag === 'li') items.push({...kid, kids:[...kid.kids]})
      else if (kid.tag || kid.trim()) items.length ? items.at(-1).kids.push(kid) : items.push({tag:'li', attrs:{}, kids:[kid]})
    }
    if (node.tag === 'ol' && !at.within) {
      const letters = /^a$/i.test(node.attrs.type ?? '')
      const by = 'reversed' in node.attrs ? -1 : 1
      const whole = (value, other) => /^\s*[-+]?\d/.test(value ?? '') ? parseInt(value) : other
      let number = whole(node.attrs.start, by < 0 ? items.length : 1)
      for (const item of items) {
        number = whole(item.attrs.value, number)
        const steps = render(item, {within:'step'})
        const mark = bold((letters && number > 0 && number < 27 ? String.fromCharCode((node.attrs.type === 'a' ? 96 : 64)+number) : number)+'.')
        if (steps.length) {
          if (!steps[0].text) steps.unshift({type:'p', text:mark})
          else steps[0] = {type:'p', text:mark+' '+steps[0].text}
          out.blocks.push(...steps)
        }
        number += by
      }
      return
    }
    if (node.tag === 'ol') warn('nested', 'A numbered list inside a list lost its numbers: '+items.map(plain).join('; '))
    const lines = items.map(item => bullet(item, at.within === 'bullet')).filter(Boolean)
    if (lines.length) out.blocks.push({type:'list', items:lines})
  }

  function definitions(node, out) {
    const items = []
    for (const kid of node.kids.flatMap(kid => kid.tag === 'div' ? kid.kids : [kid])) {
      const text = kid.tag ? flat({kids:[kid]}) : tidy(kid)
      if (!text) continue
      if (kid.tag === 'dd' && items.length) items.push(lead(items.pop(), text))
      else items.push(marked.test(text) ? text : bold(text+':'))
    }
    if (items.length) out.blocks.push({type:'list', items})
  }

  function tabular(node, out, at) {
    const captions = []
    let rows = []
    const last = kid => kid.tag === 'tfoot'
    const gather = (part, head) => [...part.kids.filter(kid => !last(kid)), ...part.kids.filter(last)].forEach(kid => {
      if (kid.tag === 'tr') rows.push({head, cells:kid.kids.filter(cell => /^t[dh]$/.test(cell.tag))})
      else if (/^t(head|body|foot)$/.test(kid.tag)) gather(kid, kid.tag === 'thead')
      else captions.push(kid)
    })
    gather(node, false)
    // A row without cells shows nothing, unless a cell above reaches into it.
    const tall = rows.some(row => row.cells.some(cell => parseInt(cell.attrs.rowspan ?? 1) !== 1))
    if (!tall) rows = rows.filter(row => row.cells.length)
    // parse() has put anything else before the table.
    out.blocks.push(...render({kids:captions}, at))
    // One cell is a frame around ordinary text.
    if (rows.flatMap(row => row.cells).length === 1) return out.blocks.push(...render({kids:rows.flatMap(row => row.cells)[0].kids}, at))
    let grid = rows.map(() => [])
    let merged = false
    // Lines of a value are parts of it. Those of a heading are only wrapped.
    const value = (cell, glue) => render({kids:cell.kids}, {within:'bullet', heading:cell.tag === 'th'}).flatMap(block => block.items ? oneLine(block) : block.text.split('\n'))
      .reduce((text, line) => !text ? line : text+(line.startsWith(P) || new RegExp('[,;:.!?…'+P+']'+B+'?$').test(text) ? ' ' : glue)+line, '')
    rows.forEach((row, y) => {
      let x = 0
      for (const cell of row.cells) {
        while (grid[y][x]) x++
        const span = name => Math.min(Math.max(parseInt(cell.attrs[name]) || 1, 1), 100)
        const text = value(cell, cell.tag === 'th' || row.head || !y ? ' ' : '; '), entry = {text, head:cell.tag === 'th', strong:new RegExp('^'+B+'[^'+B+']*'+B+'$').test(text)}
        merged ||= span('colspan')*span('rowspan') > 1 || parseInt(cell.attrs.rowspan) === 0
        for (let down = 0; down < span('rowspan') && y+down < rows.length; down++) {
          for (let right = 0; right < span('colspan'); right++) grid[y+down][x+right] ??= entry
        }
        x += span('colspan')
      }
    })
    // Broken spans can leave a hole.
    const blank = {text:''}
    grid = grid.map(row => Array.from(row, cell => cell ?? blank))
    const width = Math.max(0, ...grid.map(row => row.length))
    const whole = row => width > 1 && row.length === width && row.every(cell => cell === row[0])
    const isHead = (row, y) => rows[y].head || row.some(cell => cell.text) && (row.slice(1).some(cell => cell.text) || row.every(cell => cell.head)) && (row.every(cell => cell.head || !cell.text) || !y && row.every(cell => cell.strong || cell.head || !cell.text))
    let first = 0
    while (first < grid.length && isHead(grid[first], first)) first++
    if (first === grid.length) first = 0
    const heads = grid.slice(0, first).filter(row => !whole(row))
    // Row for row and cell for cell the same, so there is nothing for a reviewer to compare and no warning.
    const parts = node => every(node, inner => ['ul','ol','dl','table'].includes(inner.tag)).length > 0
    if (first === 1 && !merged && !node.collapsed && width > 1 && grid.every(row => row.length === width) && at.within !== 'bullet' && !at.heading && !rows.some(row => row.cells.some(parts))) {
      return out.blocks.push({type:'table', rows:grid.map((row, y) => row.map(cell => y ? cell.text : unmarked(cell.text)))})
    }
    const name = x => [...new Set(heads.map(row => row[x]).filter(Boolean))].map(cell => unmarked(cell.text)).filter(Boolean).join(', ')
    let items
    grid.forEach((row, y) => {
      if (whole(row)) {
        items = undefined
        if (row[0].text) out.blocks.push({type:'p', text:row[0].head && !marked.test(row[0].text) ? bold(row[0].text) : row[0].text})
        return
      }
      if (y < first) return
      const [label = blank, ...rest] = row, cells = []
      rest.forEach((cell, index) => {
        if (cell === rest[index-1] || cell === label || !cell.text) return
        const wide = rest.lastIndexOf(cell)
        const over = index === 0 && wide === rest.length-1 && wide > 0 ? '' : [...new Set(rest.slice(index, wide+1).map((_, i) => name(index+i+1)))].filter(Boolean).join(' / ')
        cells.push(lead(over, cell.text))
      })
      const start = !label.text || !cells.length || marked.test(unmarked(label.text)) ? label.text : bold(unmarked(label.text).replace(/:$/, '')+':')
      const line = lead(start, cells.join('; '))
      if (!line) return
      if (!items) out.blocks.push({type:'list', items:items = []})
      items.push(line)
    })
    if (grid.length) warn('table', 'A table became bullets, one per row'+(name(0) ? '. The heading of its first column is left out: “'+name(0)+'”' : ''))
    if (merged) warn('merged', 'A table had merged cells. Compare each value with the old table')
  }

  function heading(node, out, at, level) {
    const [first, ...rest] = render(node, {within:at.within, heading:true})
    if (!first) return
    const line = first.items ? oneLine(first) : first.text.replace(/\n/g, ' ')
    const text = tidy(unmarked(line).replace(new RegExp(P+'[^'+P+']*'+P, 'g'), image => { rest.unshift({type:'p', text:image}); return '' })
      .replace(new RegExp(L+'([^'+M+']*)'+M+'([^'+N+']*)'+N, 'g'), (_, label, to) => { warn('link', 'The heading “'+label+'” led to '+to); return label }))
    if (at.within) out.blocks.push(...(text ? [{type:'p', text:bold(text)}] : []), ...rest)
    else {
      section = text
      if (text) out.blocks.push({type:'h', text, level})
      out.blocks.push(...rest)
    }
  }

  function write(node, out, at) {
    for (const kid of node.kids) {
      if (typeof kid === 'string') { const text = kid.replace(/\s+/g, ' '); out.line += at.bold && text.trim() ? bold(text) : text; continue }
      const {tag, attrs} = kid
      if (kid.alone && kid.kids.length) { write({kids:[{...kid, kids:[]}, ...kid.kids]}, out, at); continue }
      if (at.noscript && media(kid) && placed.has(full(media(kid)))) continue
      // The plus or the arrow of a button that opens something.
      if (at.button && attrs['aria-hidden'] === 'true' && !/[\p{L}\p{N}]/u.test(plain(kid))) continue
      const onItsOwn = action => { flush(out); action() }
      if (tag === 'br') out.line += '\n'
      else if (tag === 'img' || tag === 'svg' || tag === 'canvas') {
        const address = media(kid), line = address && added.get(resolve(address)?.href ?? address)
        const last = line ? '' : before(out)
        if (line) out.line += '\n'+P+line+P+'\n'
        else warn('picture', 'Left out a picture'+(attrs.alt || plain(kid) ? ' “'+(attrs.alt || plain(kid))+'”' : ' without a description')+': '+
          (!address ? tag : address.startsWith('data:') ? 'stored in the text itself' : resolve(address)?.href ?? address)+(last ? '. It stood after “'+shown(last).slice(-80)+'”' : ''))
      } else if (['iframe','video','audio','embed','object'].includes(tag)) embed(kid, out)
      else if (tag === 'area') { if (attrs.href) warn('link', 'A part of a picture'+(attrs.alt ? ' “'+attrs.alt+'”' : '')+' led to '+(resolve(attrs.href)?.href ?? attrs.href)) }
      else if (['wbr','link','meta','base','source','track','param'].includes(tag)) continue
      else if (tag === 'xmp') out.line += kid.content
      // The words of a button that is a heading or a link name what follows.
      else if (tag === 'button' && at.heading) write(kid, out, {...at, button:true})
      else if (['input','select','textarea','button'].includes(tag)) warn('form', 'Left out a form field or button: '+(contents(kid) || attrs.value || attrs.placeholder || attrs.type || tag))
      else if (tag === 'a' && 'href' in attrs) holds(kid, isApart) ? apart(kid, out, at, () => anchor(kid, out, at)) : anchor(kid, out, at)
      // Google Docs puts a copied text into a <b> that is not bold.
      else if (tag === 'b' || tag === 'strong') write(kid, out, {...at, bold:!/^(normal|lighter|[1-4]00)/.test(declared(attrs.style)['font-weight'])})
      else if (tag === 'q') { out.line += '“'; write(kid, out, at); out.line += '”' }
      else if (tag === 'sup' || tag === 'sub') {
        const sign = plain(kid), signs = tag === 'sup' ? '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁻⁺' : '₀₁₂₃₄₅₆₇₈₉₋₋₊'
        if (/^[-−+]?\d+$/.test(sign) && !every(kid, inner => inner.tag === 'a').length) out.line += [...sign].map(one => signs['0123456789-−+'.indexOf(one)]).join('')
        else {
          // The end of 1st or 2nd reads the same on the line.
          if (sign && !/^(\p{L}{2,}|[eaoªº®™©])$/u.test(sign)) warn('raised', '“'+sign+'” was raised or lowered and now stands on the line: '+(plain(node)).slice(0,120))
          write(kid, out, at)
        }
      }
      else if (['code','kbd','samp','tt'].includes(tag) && !every(kid, inner => inner !== kid && !inlines.has(inner.tag) || inner.tag === 'a').length && !plain(kid).includes('`')) {
        if (plain(kid)) out.line += (/^\s/.test(source(kid)) ? ' ' : '')+C+plain(kid)+C+(/\s$/.test(source(kid)) ? ' ' : '')
      } else if (tag === 'pre') onItsOwn(() => {
        const lines = lined(kid).split('\n').filter(line => line.trim())
        if (lines.some(line => line.includes('`')) || every(kid, inner => ['a','img'].includes(inner.tag)).length) {
          if (lines.length) warn('code', 'A code block with a link, a picture or a backtick became lines of ordinary text')
          return write(broken(kid), out, at)
        }
        if (!lines.length) return
        out.blocks.push({type:'p', text:lines.map(line => C+line.replace(/\s+/g, ' ').trim()+C).join('\n')})
        warn('code', 'A code block became one line of code per line, without its indentation')
      })
      else if (isHeading(tag)) onItsOwn(() => heading(kid, out, at, +tag[1]))
      else if (tag === 'summary') onItsOwn(() => {
        heading(kid, out, at, 7)
        warn('foldout', 'A fold-out became a section: “'+plain(kid)+'”. Text that follows the fold-out now stands in it too')
      })
      else if (tag === 'ul' || tag === 'ol') onItsOwn(() => list(kid, out, at))
      else if (tag === 'dl') onItsOwn(() => definitions(kid, out))
      else if (tag === 'table') onItsOwn(() => tabular(kid, out, at))
      else if (isApart(kid)) apart(kid, out, at, () => write(kid, out, at))
      else {
        // Its text may stand nowhere else.
        if (tag === 'noscript' && plain(kid)) warn('noscript', 'Only readers without scripts saw this: '+plain(kid))
        if (!inlines.has(tag) && !['option','optgroup'].includes(tag)) warn('broken', 'Unknown tag, perhaps text in angle brackets: '+kid.source)
        write(kid, out, tag === 'noscript' ? {...at, noscript:true} : at)
      }
    }
  }

  // There is one level of heading. A lower one takes the words of the one above it when that has no text of its own,
  // or when two headings would read the same. One that carries the number of the upper one, 1.1 under 1., says it already.
  function level(all) {
    const count = Object.create(null), path = []
    for (const {type, text} of all) if (type === 'h') count[text] = (count[text] ?? 0)+1
    return all.flatMap((block, index) => {
      if (block.type !== 'h') return [block]
      while (path.length && path.at(-1).level >= block.level) path.pop()
      const parent = path.at(-1), next = all[index+1]
      const entry = {level:block.level, holds:next?.type === 'h' && next.level > block.level}
      const number = /^\d+(\.\d+)*/.exec(parent?.text)?.[0]
      const numbered = number && block.text.startsWith(number+'.') && /^\d/.test(block.text.slice(number.length+1))
      entry.text = parent && !numbered && (parent.holds || count[block.text] > 1) ? lead(parent.text, block.text) : block.text
      path.push(entry)
      section = entry.text
      if (parent) warn('heading', '“'+block.text+'” stood under “'+parent.text+'” and is now '+(entry.text === block.text ? parent.holds ? 'a section without it' : 'a section beside it' : '“'+entry.text+'”'))
      return entry.holds ? [] : [{type:'h', text:entry.text}]
    })
  }

  let all = render(root, {})
  if (all[0]?.type === 'h' && all[0].text.toLowerCase() === tidy(clean(title)).toLowerCase()) {
    warnings.push({kind:'heading', text:'Left out the first heading, which repeats the title: '+all[0].text})
    all = all.slice(1)
  }
  all = level(all)
  const lost = warnings.some(({kind, text}) => ['picture','contents'].includes(kind) || kind === 'embed' && text.startsWith('Left out'))
  section = ''
  const body = all.map((block, index) => {
    if (block.type === 'h') section = block.text
    const lines = (block.rows?.flat() ?? block.items ?? block.text.split('\n')).map(line => typed(line.replace(/\n/g, ' '), block.type === 'p', warn))
    // Words such as "see below" still hold when a list, a link or a picture follows them.
    const next = all[index+1], follows = next?.items || next?.rows || new RegExp('^['+L+P+']').test(next?.text ?? '')
    if (lost && block.type !== 'h') lines.forEach((line, i) => line.split(/(?<=[.!?])\s+/).forEach((sentence, j, sentences) => {
      const last = i === lines.length-1 && j === sentences.length-1
      const leads = last && !next?.items && !next?.rows && [...led].some(text => oneLine(block).endsWith(text))
      if (leads || !(last && follows) && !/^!?\[[^\]]*\]\([^)]*\)$/.test(sentence) && pointer.test(sentence)) {
        warn('points', 'This may point at something that did not move: '+sentence)
      }
    }))
    if (block.rows) {
      const line = cells => '| '+cells.join(' | ')+' |', [head, ...rest] = block.rows.map(row => line(lines.splice(0, row.length).map(cell => cell.replaceAll('|', '\\|'))))
      return [head, line(block.rows[0].map(() => '---')), ...rest].join('\n')
    }
    return lines.map(line => (block.type === 'h' ? '## ' : block.items ? '- ' : '')+line).join('\n')
  }).join('\n\n')
  section = ''
  if (body.length > maximum.body) warn('long', 'The text has '+body.length+' characters and a guide can have '+maximum.body+'. Split it at a heading')
  return {body, reason:reasonFor(warnings.filter(({kind}) => !settled.includes(kind)), note, updated), warnings}
}

// The reviewer reads this beside Publish: what the agent noticed, how old the text is, then what to compare.
function reasonFor(warnings, note, updated) {
  const start = (note.trim() ? note.trim()+' ' : '')+'Moved from the old help center'+(updated ? ', last changed '+updated.slice(0,10) : '')+'. Not compared with the product.'
  const found = Object.entries(kinds).map(([kind, [one, many]]) => {
    const count = warnings.filter(warning => warning.kind === kind).length
    return count && count+' '+(count === 1 ? one : many)
  }).filter(Boolean)
  const least = start+(found.length ? ' Check the warnings.' : '')
  if (least.length > maximum.reason) throw new Error('`note` is '+(least.length-maximum.reason)+' characters too long: the reason of a draft holds '+maximum.reason+'.')
  for (let kept = found.length; kept; kept--) {
    const reason = start+' Check: '+found.slice(0,kept).join(', ')+(kept < found.length ? ' and more' : '')+'.'
    if (reason.length <= maximum.reason) return reason
  }
  return least
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) try {
  const [file, ...rest] = process.argv.slice(2)
  if (!file || rest.length) throw new Error('Usage: node convert.mjs ARTICLE.json | -')
  const given = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\ufeff/, ''))
  const {articles, ...input} = given ?? {}
  if (articles && !Array.isArray(articles)) throw new Error('`articles` has to be a list.')
  if (articles && input.settled) throw new Error('Give `settled` inside each article.')
  // One article that cannot be converted leaves the others their answer.
  const answer = articles ? articles.map((article, index) => {
    try { return {url:article?.url, ...convert(article && typeof article === 'object' ? {...input, ...article} : article)} }
    catch (error) {
      const message = 'Article '+(index+1)+' ('+(article?.url ?? article?.title ?? 'no address')+'): '+error.message
      console.error(message)
      process.exitCode = 1
      return {url:article?.url, error:message}
    }
  }) : convert(given)
  console.log(JSON.stringify(answer, null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

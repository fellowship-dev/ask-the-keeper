// Every dynamic value is escaped. Only this module emits guide markup.
const escapes = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}
export function escape(value) {
  return String(value).replace(/[&<>"']/g, c => escapes[c])
}

function inline(line) {
  const pattern = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|(!?)\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/(?![\/\\])[^\s)\\]*)\)/gi
  let offset = 0, html = ''
  for (const match of line.matchAll(pattern)) {
    html += escape(line.slice(offset, match.index))
    const [, bold, code, media, label, href] = match
    if (bold) html += '<strong>'+escape(bold)+'</strong>'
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

export function markup(body) {
  const blocks = []
  let group
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) { group = null; continue }
    if (line.startsWith('!flow ')) {
      const [caption,...steps] = line.slice(6).split(' | ')
      if (caption && steps.length>=2 && steps.every(s=>s.trim())) {
        blocks.push({tag:'figure',lines:['<figcaption>'+escape(caption)+'</figcaption><ol>'+
          steps.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ol>']})
        group = null
        continue
      }
    }
    const tag = /^## /.test(line) ? 'h2' : /^[-*] /.test(line) ? 'ul' : 'p'
    if (group?.tag !== tag || tag === 'h2') {
      group = {tag,lines:[]}
      blocks.push(group)
    }
    group.lines.push(tag === 'ul' ? '<li>'+inline(line.slice(2))+'</li>' : inline(tag === 'h2' ? line.slice(3) : line))
  }
  return blocks.map(({tag,lines})=>'<'+tag+'>'+lines.join(tag==='p'?'<br>':'')+'</'+tag+'>').join('')
}

export function render(container, body) {
  container.innerHTML = markup(body)
}

export function topic(category) {
  return 'topic-' + encodeURIComponent(category || 'General')
}

export function directory(articles, es, hash = '') {
  const groups = new Map()
  for (const item of articles) {
    const category = item.category || 'General'
    if (!groups.has(category)) groups.set(category,[])
    groups.get(category).push(item)
  }
  const active = [...groups.keys()].find(c => '#' + topic(c) === hash)
  const filters = '<div class="topics"><a href="/" '+(!active?'aria-current="page"':'')+'>'+
    (es?'Todas las guías':'All guides')+'</a>'+[...groups.keys()].map(c =>
    '<a href="/#'+escape(topic(c))+'" '+(active===c?'aria-current="page"':'')+'>'+escape(c)+'</a>').join('')+'</div>'
  return (groups.size>1?filters:'')+'<div class="grid">'+[...groups].map(([c,items])=>{
    if (active && c!==active) return ''
    return '<section class="group" id="topic-'+escape(c)+'"><h2>'+escape(c)+'<small>'+items.length+'</small></h2>'+
      items.map(item=>'<a class="entry" href="/a/'+escape(item.slug)+'">'+escape(item.title)+'</a>').join('')+'</section>'
  }).join('')+'</div>'
}

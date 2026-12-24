import {headingText} from './format.js'

// Runs of items both lists have, and between them what one has and the other does not: {same,was,now}.
function align(was, now) {
  let start = 0, end = 0
  while (start < was.length && start < now.length && was[start] === now[start]) start++
  while (end < was.length-start && end < now.length-start && was[was.length-1-end] === now[now.length-1-end]) end++
  const a = was.slice(start,was.length-end), b = now.slice(start,now.length-end), width = b.length+1
  const runs = []
  const add = (same,item,side) => {
    if (runs.at(-1)?.same !== same) runs.push({same,was:[],now:[]})
    if (side !== 'now') runs.at(-1).was.push(item)
    if (side !== 'was') runs.at(-1).now.push(item)
  }
  for (const item of was.slice(0,start)) add(true,item)
  // Two texts with almost nothing in common are not worth a table this large: all of one gives way to all of the other.
  const small = a.length*b.length <= 25e6
  const longest = small && new Uint16Array((a.length+1)*width)
  if (small) for (let i = a.length-1; i >= 0; i--) for (let j = b.length-1; j >= 0; j--) {
    longest[i*width+j] = a[i] === b[j] ? longest[(i+1)*width+j+1]+1 : Math.max(longest[(i+1)*width+j],longest[i*width+j+1])
  }
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (small && i < a.length && j < b.length && a[i] === b[j]) { add(true,a[i]); i++; j++ }
    else if (i < a.length && (j === b.length || !small || longest[(i+1)*width+j] >= longest[i*width+j+1])) add(false,a[i++],'was')
    else add(false,b[j++],'now')
  }
  for (const item of was.slice(was.length-end)) add(true,item)
  return runs
}

// One text as parts to show: kept, gone or new. A space or a comma alone between two changes joins them, so a
// rewritten sentence reads as one sentence and not as a row of single words.
function words(was, now) {
  // A picture is one piece: its address means nothing to a person, and half of one shows nothing.
  const split = text => text.match(/!\[[^\]\n]*\]\(\/media\/[\w.-]+\)|[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu) ?? []
  const runs = align(split(was),split(now)).map(run => ({same:run.same,was:run.was.join(''),now:run.now.join('')}))
  const joined = []
  runs.forEach((run,i) => {
    const last = joined.at(-1)
    const bridge = run.same && i && i < runs.length-1 && !/[\p{L}\p{N}]/u.test(run.now)
    if (last && !last.same && (!run.same || bridge)) { last.was += run.was; last.now += run.now }
    else joined.push({...run})
  })
  return joined.flatMap(({same,was,now}) => same ? [{kind:'same',text:now}] :
    // A changed space or line end alone would be an empty mark.
    [{kind:'del',text:was},{kind:'ins',text:now}].filter(part => part.text)
      .map(({kind,text}) => ({kind,text:text.trim() ? text : text.includes('\n') ? '¶' : '␣'})).flatMap(illustrated))
}
// A changed picture as a part of its own, with its address under `picture` and what it shows as the text.
function illustrated({kind,text}) {
  return text.split(/(!\[[^\]\n]+\]\(\/media\/[\w.-]+\.(?:png|jpe?g|webp|avif|gif)\))/i).map(piece => {
    const [,shows,picture] = piece.match(/^!\[([^\]\n]+)\]\((\/media\/[\w.-]+\.(?:png|jpe?g|webp|avif|gif))\)$/i) ?? []
    return picture ? {kind,text:shows,picture} : {kind,text:piece}
  }).filter((part,_,all) => part.picture || (all.length > 1 ? part.text.trim() : part.text))
}

const lines = body => body.trim().split(/\r?\n/).map(line => line.trimEnd()).filter((line,i,all) => line || all[i-1])

// What a reader of the published text finds different in the new one, for a person to look at. `changedSections` in
// sections.js answers the shorter question an agent asks: which sections to translate again. Each entry has the `field` it belongs to, for
// the body the heading of its `section`, and `parts` in reading order.
export function difference(before, after) {
  const field = name => {
    const was = before[name] ?? '', now = after[name] ?? ''
    return was === now ? [] : [{field:name,parts:words(was,now)}]
  }
  const body = []
  let section = ''
  for (const {same,was,now} of align(lines(before.body),lines(after.body))) {
    if (!same) {
      // A paragraph that was split or joined changes no word. The mark says where.
      const parts = [...was,...now].some(Boolean) ? words(was.join('\n'),now.join('\n')) : [{kind:now.length ? 'ins' : 'del',text:'¶'}]
      // A run that starts with a heading of its own is not part of the section before it.
      const own = headingText((now.find(Boolean) ?? was.find(Boolean) ?? '').trim()) !== null
      body.push({field:'body',section:own ? '' : section,parts})
    }
    for (const line of now) section = headingText(line.trim()) ?? section
  }
  return [...field('title'),...body,...['product','category','keywords'].flatMap(field)]
}

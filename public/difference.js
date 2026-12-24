import {boldPieces, headingText, withTables} from './format.js'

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

// A word in bold is not the same word without it. It carries this sign until the parts are put together.
const bold = '\0'
// One text as parts to show: kept, gone or new. A space or a comma alone between two changes joins them, so a
// rewritten sentence reads as one sentence and not as a row of single words.
function words(was, now, cut) {
  // A picture is one piece: its address means nothing to a person, and half of one shows nothing.
  const split = text => cut(text).flatMap((piece,i) =>
    (piece.match(/!\[[^\]\n]*\]\(\/media\/[\w.-]+\)|[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu) ?? []).map(token => i % 2 ? bold+token : token))
  const runs = align(split(was),split(now)), joined = []
  runs.forEach((run,i) => {
    const last = joined.at(-1)
    const bridge = run.same && i && i < runs.length-1 && !/[\p{L}\p{N}|]/u.test(run.now.join(''))
    if (last && !last.same && (!run.same || bridge)) { last.was = last.was.concat(run.was); last.now = last.now.concat(run.now) }
    else joined.push({...run})
  })
  return joined.flatMap(({same,was,now}) => same ? [part('same',now)] : [...side('del',was),...side('ins',now)])
}
// The text without the marks of its bold. Where some of it is bold, `pieces` has it cut there: every second one is bold.
function part(kind, tokens) {
  const pieces = ['']
  for (const token of tokens) {
    const strong = token.startsWith(bold)
    if (strong === (pieces.length % 2 === 1)) pieces.push('')
    pieces[pieces.length-1] += strong ? token.slice(1) : token
  }
  return {kind,text:pieces.join(''),...(pieces.length > 1 && {pieces})}
}
// One side of a change. A picture is a part of its own, with its address under `picture` and what it shows as the text.
function side(kind, tokens) {
  const parts = [[]]
  for (const token of tokens) {
    const [,text,picture] = token.match(/^!\[([^\]\n]+)\]\((\/media\/[\w.-]+\.(?:png|jpe?g|webp|avif|gif))\)$/i) ?? []
    if (picture) parts.push({kind,text,picture},[])
    else parts.at(-1).push(token)
  }
  return parts.flatMap(item => {
    if (item.picture) return [item]
    const said = part(kind,item)
    if (said.text.trim()) return [said]
    // A changed space or line end alone would be an empty mark.
    return parts.length > 1 || !said.text ? [] : [{kind,text:said.text.includes('\n') ? '¶' : '␣'}]
  })
}

// The rows of a table are written the same way on both sides: spaces that line up its columns are not a change for readers.
const row = cells => '|'+cells.map(cell => cell ? ' '+cell.replaceAll('|','\\|')+' ' : ' ').join('|')+'|'
const lines = body => withTables(body.trim().split(/\r?\n/).map(line => line.trimEnd()).filter((line,i,all) => line || all[i-1]))
  .flatMap(line => line.head ? [row(line.head),row(line.head.map(() => '---')),...line.rows.map(row)] : line)

// What a reader of the published text finds different in the new one, for a person to look at. `changedSections` in
// sections.js answers the shorter question an agent asks: which sections to translate again. Each entry has the `field` it belongs to, for
// the body the heading of its `section`, and `parts` in reading order.
export function difference(before, after) {
  const field = name => {
    const was = before[name] ?? '', now = after[name] ?? ''
    return was === now ? [] : [{field:name,parts:words(was,now,text => [text])}]
  }
  const body = []
  let section = ''
  for (const {same,was,now} of align(lines(before.body),lines(after.body))) {
    if (!same) {
      // A paragraph that was split or joined changes no word. The mark says where.
      const parts = [...was,...now].some(Boolean) ? words(was.join('\n'),now.join('\n'),boldPieces) : [{kind:now.length ? 'ins' : 'del',text:'¶'}]
      // A run that starts with a heading of its own is not part of the section before it.
      const own = headingText((now.find(Boolean) ?? was.find(Boolean) ?? '').trim()) !== null
      body.push({field:'body',section:own ? '' : section,parts})
    }
    for (const line of now) section = headingText(line.trim()) ?? section
  }
  return [...field('title'),...body,...['product','category','keywords'].flatMap(field)]
}

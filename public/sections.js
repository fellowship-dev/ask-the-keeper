import {headingText} from './format.js'

function sections(body) {
  const result = []
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    const title = headingText(line)
    if (title !== null) result.push({title, lines:[]})
    else if (line && result.length) result.at(-1).lines.push(line)
  }
  return result
}

// A legacy publication owns its old ordinal links even when a newer draft exists.
// Match whole sections first so repeated titles can move independently. Reuse a
// changed section only when its remaining title has one unambiguous counterpart.
export function identifySections(body, previous) {
  const before = sections(previous?.body || '')
  const after = sections(body)
  let lastSectionId = previous?.lastSectionId ?? before.length
  before.forEach((section,i) => { section.id = previous.sectionIds?.[i] ?? i+1 })
  function groups(items, key) {
    const map = new Map()
    for (const item of items) {
      if (item.matched) continue
      const name = key(item)
      if (!map.has(name)) map.set(name,[])
      map.get(name).push(item)
    }
    return map
  }
  function match(key, exact) {
    const old = groups(before,key)
    for (const [name,items] of groups(after,key)) {
      const candidates = old.get(name)
      if (!candidates || (!exact && (items.length !== 1 || candidates.length !== 1))) continue
      items.forEach((item,i) => {
        const source = candidates[i]
        if (!source) return
        item.id = source.id
        source.matched = item.matched = true
      })
    }
  }
  match(section => JSON.stringify([section.title,section.lines]),true)
  match(section => section.title,false)
  const sectionIds = after.map(section => section.id ?? ++lastSectionId)
  return {sectionIds,lastSectionId}
}

// What a reader of the newer version finds different: the headings of sections that changed or are new,
// the headings that are gone, and the fields outside the sections. `opening` is the text before the first heading.
// `order` means the sections both versions have now come in another sequence.
export function changedSections(before, after) {
  const key = section => JSON.stringify([section.title,section.lines])
  const opening = body => body.split(/\r?\n/).map(line => line.trim()).filter((line,i,lines) =>
    line && !lines.slice(0,i+1).some(earlier => headingText(earlier) !== null)).join('\n')
  const old = new Map(sections(before.body).map((section,i) => [before.sectionIds?.[i] ?? i+1,section]))
  const kept = []
  const changed = sections(after.body).filter((section,i) => {
    const id = after.sectionIds?.[i] ?? i+1
    if (old.has(id)) kept.push(id)
    return !old.has(id) || key(old.get(id)) !== key(section)
  }).map(section => section.title)
  const removed = [...old].filter(([id]) => !kept.includes(id)).map(([,section]) => section.title)
  const fields = ['title','product','category','keywords'].filter(name => (before[name] ?? '') !== (after[name] ?? ''))
  if (opening(before.body) !== opening(after.body)) fields.push('opening')
  if ([...old.keys()].filter(id => kept.includes(id)).join() !== kept.join()) fields.push('order')
  return {changed,removed,fields}
}

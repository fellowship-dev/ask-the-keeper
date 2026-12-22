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

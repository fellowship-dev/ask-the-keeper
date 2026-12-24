// The list of articles in Studio: its entries, the search in it and the order in which waiting drafts are offered.

// One entry per guide, with its original first. A translation outside a guide's summary keeps an entry of its own.
export function entries(articles) {
  const grouped = new Map(articles.flatMap(a => Object.values(a.languages ?? {}).slice(1).map(entry => [entry.id,a.id])))
  return articles.filter(a => !grouped.has(a.id)).map(a => a.languages ? [a,...articles.filter(row => row !== a && grouped.get(row.id) === a.id)] : [a])
}

export const waits = row => row.version !== row.publishedVersion

// The guides that have the words in a title come first, then in a topic or product, then in the text or the search terms.
export function find(guides, words) {
  const query = words.trim().toLowerCase()
  if (!query) return guides
  const places = [['title'],['category','product'],['body','keywords']]
  const found = places.map(() => [])
  for (const rows of guides) {
    const place = places.findIndex(keys => rows.some(row => keys.some(key => row[key]?.toLowerCase().includes(query))))
    if (place >= 0) found[place].push(rows)
  }
  return found.flat()
}

// After a publish: the next waiting draft and how many guides have one. The order is the list as it was before the publish,
// from the published guide on and round, so a draft left for later is not offered again at once.
export function following(before, after, id) {
  const order = before.map(([guide]) => guide.id), at = Math.max(0,order.indexOf(id))
  const turn = [...order.slice(at),...order.slice(0,at)]
  const left = after.filter(rows => rows.some(waits)).sort(([a],[b]) => turn.indexOf(a.id)-turn.indexOf(b.id))
  return left.length ? {article:left[0].find(waits),count:left.length} : null
}

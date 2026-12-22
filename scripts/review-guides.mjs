import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {markup} from '../public/format.js'

export function articleLinks(body) {
  return [...new Set(Array.from(markup(body).matchAll(/href="(\/a\/[^"]*)"/g),
    ([,href])=>new URL(href,'https://preview.invalid').pathname))]
}

// A tenant keeps this input in private storage. Emit only IDs and reasons.
export function review({sources,guides}, {articles}) {
  const live = new Map(articles.map(a=>[a.slug,a]))
  const findings = []
  for (const {slug,body,updated} of articles) {
    const issue = (reason,ref)=>findings.push({slug,reason,ref})
    const entry = Object.hasOwn(guides,slug) && guides[slug]
    const refs = Object.entries(entry?.verified ?? {})
    if (!refs.length) issue('missing-evidence')
    if (entry && entry.updated!==updated) issue('article-changed')
    for (const [id,revision] of refs) {
      const source = Object.hasOwn(sources,id) && sources[id]
      if (!source?.revision) issue('missing-source',id)
      else if (source.supersededBy) issue('superseded',id)
      else if (source.revision!==revision) issue('source-changed',id)
    }
    for (const path of articleLinks(body)) {
      const target = path.slice(3)
      if (!live.has(target)) issue('broken-link',target)
      else if (live.get(target).updated>updated && entry?.reviewedLinks?.[target]!==live.get(target).updated) issue('review-link',target)
    }
  }
  for (const slug of Object.keys(guides)) {
    if (!live.has(slug)) findings.push({slug,reason:'unpublished'})
  }
  return findings
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const load = async path=>JSON.parse(await readFile(path,'utf8'))
  const findings = review(await load(process.argv[2]),await load(process.argv[3]))
  console.log(JSON.stringify(findings,null,2))
  if (findings.length) process.exitCode=1
}

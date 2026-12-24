#!/usr/bin/env node
// Compares every source the guides name with this checkout and records the ones that changed.
//
//   KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node sources.mjs NAME [--dry-run]
//
// Run it in a checkout of the product, at the revision your users have. NAME is the prefix of its sources:
// for `ferry:src/fares.js` it is `ferry`. A revision is the Git hash of the file or folder at HEAD, or `removed`.
// It needs Node.js and git, calls no model, saves no draft and publishes nothing.
import {execFileSync} from 'node:child_process'

const git = (...args) => execFileSync('git', args, {encoding:'utf8', stdio:['ignore','pipe','pipe']}).trim()

function revisionOf(path) {
  // An empty listing is a path HEAD does not have. Any other failure stops the run: it is not a removal.
  if (!path) return git('rev-parse', 'HEAD:')
  const entry = git('ls-tree', '--full-tree', 'HEAD', path.replace(/\/+$/, ''))
  return entry ? entry.split(/\s+/)[2] : 'removed'
}
const lastChange = path => git('log', '-1', '--format=%h %s', 'HEAD', '--', ':(top,literal)'+path)
const message = error => String(error.stderr || error.message).trim()

function connect(address, token) {
  const url = new URL('/mcp', address)
  if (url.protocol !== 'https:' && !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('KEEPER_URL must use https.')
  return async (name, args = {}) => {
    const response = await fetch(url, {method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
      headers:{authorization:'Bearer '+token, 'content-type':'application/json', accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})})
    if (!response.ok) throw new Error(name+' answered HTTP '+response.status+'.')
    const {result, error} = await response.json()
    if (error || result.isError) throw new Error(name+': '+(error?.message ?? result.content[0].text))
    return JSON.parse(result.content[0].text)
  }
}

async function main() {
  const [name, ...rest] = process.argv.slice(2)
  const dry = rest.includes('--dry-run')
  if (!name || name.startsWith('-') || name.includes(':') || rest.some(arg => arg !== '--dry-run')) throw new Error('Usage: node sources.mjs NAME [--dry-run]')
  const {KEEPER_URL, AGENT_TOKEN} = process.env
  if (!KEEPER_URL || !AGENT_TOKEN) throw new Error('Set KEEPER_URL and AGENT_TOKEN.')
  if (/\s/.test(AGENT_TOKEN)) throw new Error('AGENT_TOKEN has a space or a line break in it.')
  const head = git('rev-parse', '--short', '--verify', 'HEAD')
  // A shallow clone knows the right revisions but not which commit changed a file.
  const shallow = git('rev-parse', '--is-shallow-repository') === 'true'
  const call = connect(KEEPER_URL, AGENT_TOKEN)
  const all = await call('list_sources')
  const mine = all.filter(({source}) => source.startsWith(name+':'))
  // A misspelled name would otherwise report that nothing changed.
  if (all.length && !mine.length) throw new Error('No guide names a source that starts with '+name+':')
  const changed = [], failed = []
  const read = mine.map(item => {
    const path = item.source.slice(name.length+1)
    try { return {...item, path, now:revisionOf(path)} } catch (error) { failed.push({source:item.source, error:message(error)}); return null }
  }).filter(Boolean)
  // Another product's checkout has none of them. Recording that every source was removed would be wrong for every guide.
  if (read.some(item => item.revision !== 'removed') && read.every(item => item.now === 'removed')) throw new Error('None of the '+name+': sources exists at HEAD. Run this in the checkout of '+name+'. If they are really gone, call record_source with the revision removed.')
  for (const {source, path, now:revision, revision:before, guides} of read) {
    if (revision === before) continue
    try {
      const reason = ('Source check: '+(shallow ? 'changed at or before '+head : lastChange(path) || 'the path changed')).slice(0,300).toWellFormed()
      const due = dry ? guides.filter(guide => guide.revision && guide.revision !== revision)
        : (await call('record_source', {source, revision, reason})).guides
      changed.push({source, before, revision, reason, guides:due.map(({id, slug, title}) => ({id, slug, title}))})
    } catch (error) { failed.push({source, error:message(error)}) }
  }
  console.log(JSON.stringify({compared:mine.length, otherSources:all.length-mine.length, recorded:!dry, changed, ...(failed.length && {failed})}, null, 2))
  if (failed.length) process.exitCode = 1
}

main().catch(error => { console.error(message(error)); process.exitCode = 1 })

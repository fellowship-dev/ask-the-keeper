#!/usr/bin/env node
// Compares every source the guides name with this checkout and records the ones that changed.
//
//   KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node sources.mjs NAME [--dry-run]
//
// With paths it asks the help center nothing. It prints them as `relies`, each at its revision:
//
//   node sources.mjs NAME src/fares.js 'docs/fares.md#refunds' 'src/limits.js#CUTOFF'
//
// Run it in a checkout of the product, at the revision your users have. NAME is the prefix of its sources:
// for `ferry:src/fares.js` it is `ferry`. A revision is the Git hash of the file or folder at HEAD, or `removed`.
// After a `#` comes a part of a file: in Markdown the section under the heading with that anchor, in any other file
// every line that contains that text. Its revision is the Git hash of the part.
// It needs Node.js and git, calls no model, saves no draft and publishes nothing.
import {execFileSync} from 'node:child_process'

const run = (args, input = '') => execFileSync('git', args, {encoding:'utf8', input, stdio:['pipe','pipe','pipe'], maxBuffer:64*1024*1024})
const git = (...args) => run(args).trim()

function entryAt(commit, path) {
  // An empty listing is a path the commit does not have. Any other failure stops the run: it is not a removal.
  if (!path) return {type:'tree', hash:git('rev-parse', commit+':')}
  const [, type, hash] = git('ls-tree', '--full-tree', commit, path.replace(/\/+$/, '')).split(/\s+/)
  return hash && {type, hash}
}

// The anchor GitHub gives a heading, without the number it adds to a repeated one.
const anchorOf = heading => heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').trim().replaceAll(' ', '-')

function section(lines, anchor) {
  const found = []
  let level = 0, fence = ''
  for (const line of lines) {
    const mark = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (mark && !fence) fence = mark[1]
    else if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = ''
    const heading = !fence && line.match(/^ {0,3}(#{1,6})\s+(.*?)(\s+#+)?\s*$/)
    if (heading && level && heading[1].length <= level) break
    if (heading && !level && anchorOf(heading[2]) === anchor) level = heading[1].length
    if (level) found.push(line)
  }
  return found
}

function revisionOf(path, commit = 'HEAD') {
  const whole = entryAt(commit, path)
  const at = path.indexOf('#')
  if (whole || at < 0) return whole?.hash ?? 'removed'
  const file = path.slice(0, at), part = path.slice(at+1), entry = entryAt(commit, file)
  if (!entry) return 'removed'
  if (!part || entry.type !== 'blob') throw new Error('Name a file before the # and a part of it after.')
  const lines = run(['cat-file', 'blob', entry.hash]).split(/\r?\n/)
  const found = /\.mdx?$/i.test(file) ? section(lines, part) : lines.filter(line => line.includes(part))
  return found.length ? run(['hash-object', '--stdin'], found.join('\n').trimEnd()+'\n').trim() : 'removed'
}

function lastChange(path) {
  const log = (file, ...limit) => git('log', ...limit, '--format=%h %s', 'HEAD', '--', ':(top,literal)'+file)
  const last = log(path, '-1')
  if (last || !path.includes('#')) return last
  // The last commit that changed the file may not have touched the part.
  return log(path.slice(0, path.indexOf('#'))).split('\n').find(line => {
    const commit = line.split(' ')[0]
    const [, parent] = git('rev-list', '--parents', '-1', commit).split(' ')
    return revisionOf(path, commit) !== (parent ? revisionOf(path, parent) : 'removed')
  })
}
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
  if (!name || name.startsWith('-') || name.includes(':') || rest.some(arg => arg.startsWith('-') && arg !== '--dry-run') || dry && rest.length > 1) throw new Error('Usage: node sources.mjs NAME [--dry-run | PATH...]')
  if (rest.length && !dry) {
    const relies = rest.map(path => ({source:name+':'+path, revision:revisionOf(path)}))
    const missing = relies.filter(item => item.revision === 'removed')
    if (missing.length) throw new Error('Not at HEAD: '+missing.map(item => item.source).join(', '))
    return console.log(JSON.stringify(relies))
  }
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

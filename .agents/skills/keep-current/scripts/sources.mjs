#!/usr/bin/env node
// Compares every source the guides name with this checkout and records the ones that changed.
//
//   KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node sources.mjs NAME [--dry-run | --since COMMIT]
//
// --dry-run records nothing. --since records nothing either, and looks only at what changed between that commit and
// HEAD: on a pull request, what the pull request itself makes stale.
//
// With paths it asks the help center nothing. It prints them as `relies`, each at its revision:
//
//   node sources.mjs NAME src/fares.js 'docs/fares.md#refunds' 'src/limits.js#CUTOFF'
//
// The answer lists each source that changed, with what a part covers now, and the published guides no source watches.
//
// Run it in a checkout of the product, at the revision your users have. NAME is the prefix of its sources:
// for `ferry:src/fares.js` it is `ferry`. A revision is the Git hash of the file or folder at HEAD, or `removed`.
// After a `#` comes a part of a file: in Markdown the section under the heading with that anchor, in any other file
// every line that contains that text. Its revision is the Git hash of the part.
// It needs Node.js, git and keeper.mjs beside it, calls no model, saves no draft and publishes nothing.
// On GitHub Actions it also puts a notice on each changed file, with the guides that rely on it.
import {execFileSync} from 'node:child_process'
import {connect} from './keeper.mjs'

const run = (args, input = '') => execFileSync('git', args, {encoding:'utf8', input, stdio:['pipe','pipe','pipe'], maxBuffer:64*1024*1024})
const git = (...args) => run(args).trim()

function entryAt(commit, path) {
  // An empty listing is a path the commit does not have. Any other failure stops the run: it is not a removal.
  if (!path) return {type:'tree', hash:git('rev-parse', commit+':')}
  const [, type, hash] = git('ls-tree', '--full-tree', commit, path.replace(/\/+$/, '')).split(/\s+/)
  return hash && {type, hash}
}

// Text that Markdown leaves alone, from its first line to the one that ends it.
const verbatim = [[/^<!--/, /-->/], [/^\{\/\*/, /\*\/\}/], [/^<(pre|script|style|textarea)\b/i, /<\/(pre|script|style|textarea)>/i]]
// Other HTML goes on to the next blank line: a tag for a block, or any tag alone on its line.
const html = /^<\/?(address|article|aside|blockquote|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)\b|^<\/?[a-z][^<>]*>\s*$/i

// The headings of a Markdown file with the anchors GitHub gives them: [line, level, anchor].
// A `#` line inside code, a comment or HTML is not one: read as a heading, it would end a section early and hide the rest.
function headings(lines) {
  const found = [], seen = new Map()
  let until = null, fence = null, tag = false
  lines.forEach((text, index) => {
    // Markdown counts a tab as up to four columns.
    let line = text
    while (line.includes('\t')) line = line.replace('\t', (_, at) => ' '.repeat(4-at%4))
    if (until) { if (until.test(line)) until = null; return }
    const indent = line.search(/\S/)
    if (fence) {
      const inside = fence.quote ? line.trimStart().startsWith('>') : indent < 0 || indent >= fence.width
      if (inside) {
        const close = line.match(fence.quote ? /^[\s>]*(`{3,}|~{3,})\s*$/ : /^\s*(`{3,}|~{3,})\s*$/)
        if (close?.[1].startsWith(fence.mark) && (fence.quote || indent-fence.width < 4)) fence = null
        return
      }
      // The bullet or quote that held the code is over, and so is the code.
      fence = null
    }
    if (tag) { tag = indent >= 0; return }
    // A bullet, a number or a quote can hold a block on its own line.
    const [prefix] = line.match(/^(?:\s*(?:[-*+]\s|\d+[.)]\s|>\s?))*\s*/), rest = line.slice(prefix.length)
    const block = verbatim.find(([start]) => start.test(rest))
    if (block) { if (!block[1].test(rest)) until = block[1]; return }
    const open = rest.match(/^(`{3,}(?=[^`]*$)|~{3,})/)
    if (open) {
      fence = {mark:open[1], quote:prefix.includes('>'), width:prefix.trim() ? prefix.length : prefix.length > 3 ? 2 : 0}
      return
    }
    if (html.test(rest)) { tag = true; return }
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)(\s+#+)?\s*$/)
    if (!heading) return
    const anchor = heading[2].replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu, '$1')
      .toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replaceAll(' ', '-')
    const times = seen.get(anchor) ?? 0
    seen.set(anchor, times+1)
    found.push([index, heading[1].length, times ? anchor+'-'+times : anchor])
  })
  return found
}

const markdown = file => /\.(md|mdx|markdown)$/i.test(file)

// The lines a part covers, as [number, text]: a section, or every line that contains the text.
function covered(file, lines, part) {
  const numbered = lines.map((line, index) => [index+1, line])
  if (!markdown(file)) return numbered.filter(([, line]) => line.includes(part))
  const all = headings(lines), at = all.findIndex(([,, anchor]) => anchor === part)
  if (at < 0) return []
  const next = all.slice(at+1).find(([, level]) => level <= all[at][1])
  return numbered.slice(all[at][0], next?.[0])
}

function read(path, commit = 'HEAD') {
  const whole = entryAt(commit, path)
  const at = path.indexOf('#')
  if (whole || at < 0) return {revision:whole?.hash ?? 'removed'}
  const file = path.slice(0, at), part = path.slice(at+1), entry = entryAt(commit, file)
  if (!entry) return {revision:'removed'}
  if (!part || entry.type !== 'blob') throw new Error('Name a file before the # and a part of it after.')
  const lines = run(['cat-file', 'blob', entry.hash]).split(/\r?\n/)
  const covers = covered(file, lines, part)
  if (!covers.length) return {revision:'removed', anchors:markdown(file) && headings(lines).map(([,, anchor]) => anchor)}
  return {part, revision:run(['hash-object', '--stdin'], covers.map(([, line]) => line).join('\n').trimEnd()+'\n').trim(), covers, section:markdown(file)}
}
// What a part covers, for whoever has to judge whether it still decides the text.
// A long line is cut around the text that names the part, because what decides it can stand far to the right.
function around(line, part) {
  const text = line.trim(), at = line.indexOf(part)-line.search(/\S/), start = Math.max(0, Math.min(at-60, text.length-160))
  return (start ? '…' : '')+text.slice(start,start+160)+(start+160 < text.length ? '…' : '')
}
const described = ({covers, section, part}) => section ? 'lines '+covers[0][0]+' to '+covers.at(-1)[0]+': '+covers[0][1] :
  covers.slice(0,10).map(([number, line]) => 'line '+number+': '+around(line, part)).join('\n  ')+
  (covers.length > 10 ? '\n  and '+(covers.length-10)+' more' : '')
const revisionOf = (path, commit) => read(path, commit).revision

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

// GitHub reads these lines from a job's log and shows them in the pull request, beside the file.
function notice({path, line = 1, guides}) {
  const text = value => String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  const field = value => text(value).replace(/:/g, '%3A').replace(/,/g, '%2C')
  console.error('::notice file='+field(path.split('#')[0])+',line='+line+',title=Help center::'+
    text('Compare '+(guides.length === 1 ? 'this guide' : 'these guides')+' with the change: '+guides.map(({title}) => title).join(' · ')))
}

async function main() {
  const [name, ...rest] = process.argv.slice(2)
  const since = rest[0] === '--since' && rest.length === 2 && !rest[1].startsWith('-') ? rest[1] : null
  const dry = rest.includes('--dry-run') || since !== null
  if (!name || name.startsWith('-') || name.includes(':') || !since && (rest.some(arg => arg.startsWith('-') && arg !== '--dry-run') || dry && rest.length > 1)) throw new Error('Usage: node sources.mjs NAME [--dry-run | --since COMMIT | PATH...]')
  if (rest.length && !dry) {
    const found = rest.map(path => ({source:name+':'+path, ...read(path)}))
    const missing = found.filter(item => item.revision === 'removed')
    // What a part covers goes beside the answer, so nobody relies on a line that is not in it.
    for (const {source, ...part} of found) if (part.covers) console.error(source+' covers '+described(part))
    // One wrong path among many: the others are described above, and no list is printed that lacks it.
    if (missing.length) throw new Error('Not at HEAD: '+missing.map(({source, anchors}) => source+(anchors ? ' (its sections: '+anchors.join(', ')+')' : '')).join(', '))
    return console.log(JSON.stringify(found.map(({source, revision}) => ({source, revision}))))
  }
  const call = connect()
  const head = git('rev-parse', '--short', '--verify', 'HEAD')
  if (since) git('rev-parse', '--verify', since+'^{commit}')
  // A shallow clone knows the right revisions but not which commit changed a file.
  const shallow = git('rev-parse', '--is-shallow-repository') === 'true'
  const [all, texts] = await Promise.all([call('list_sources'), call('list_drafts')])
  const mine = all.filter(({source}) => source.startsWith(name+':'))
  // A misspelled name would otherwise report that nothing changed.
  if (all.length && !mine.length) throw new Error('No guide names a source that starts with '+name+':')
  const changed = [], failed = []
  const current = mine.map(item => {
    const path = item.source.slice(name.length+1)
    try {
      const {revision:now, ...part} = read(path)
      return {...item, revision:since ? revisionOf(path, since) : item.revision, path, now, ...part, line:part.covers?.[0][0]}
    } catch (error) { failed.push({source:item.source, error:message(error)}); return null }
  }).filter(Boolean)
  // Another product's checkout has none of them. Recording that every source was removed would be wrong for every guide.
  if (current.some(item => item.revision !== 'removed') && current.every(item => item.now === 'removed')) throw new Error('None of the '+name+': sources exists at HEAD. Run this in the checkout of '+name+'. If they are really gone, call record_source with the revision removed.')
  for (const {source, path, line, now:revision, revision:before, guides, ...part} of current) {
    if (revision === before) continue
    try {
      const reason = ('Source check: '+(shallow ? 'changed at or before '+head : lastChange(path) || 'the path changed')).slice(0,300).toWellFormed()
      const due = dry ? guides.filter(guide => guide.revision && guide.revision !== revision)
        : (await call('record_source', {source, revision, reason})).guides
      // The title readers see. A waiting draft may have another one, and a job's log can be public.
      const named = due.map(({id, slug, title}) => ({id, slug, title:guides.find(guide => guide.id === id)?.title ?? title}))
      if (process.env.GITHUB_ACTIONS && named.length) notice({path, line, guides:named})
      changed.push({source, before, revision, reason, ...(part.covers && {covers:described(part)}), guides:named})
    } catch (error) { failed.push({source, error:message(error)}) }
  }
  // Nothing can notice a change for these: they name no source, or only ones that are gone. Their addresses are public, a waiting title is not.
  const watched = new Set(all.flatMap(({guides}) => guides.filter(({revision}) => revision && revision !== 'removed').map(({id}) => id)))
  const withoutSources = texts.filter(({id, publishedVersion, translates}) => publishedVersion != null && !translates && !watched.has(id)).map(({slug}) => slug).sort()
  // GitHub also obeys ##[command] in the middle of a line, and a reason holds a commit's subject.
  console.log(JSON.stringify({compared:mine.length, otherSources:all.length-mine.length, recorded:!dry, changed, withoutSources, ...(failed.length && {failed})}, null, 2).replaceAll('##[', '#\\u0023['))
  if (failed.length) process.exitCode = 1
}

main().catch(error => { console.error(message(error)); process.exitCode = 1 })

#!/usr/bin/env node
// Calls one tool of the help center, for a job that has no MCP client of its own. Without a name it lists the tools.
//
//   KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node keeper.mjs [TOOL [ARGUMENTS.json | -] | picture FILE]
//
// `picture` adds a PNG, JPEG or WebP image of up to 500 KB and prints its address on the help center.
// ARGUMENTS.json holds the tool's arguments, `-` reads them from standard input, and without either it sends none.
// It prints the tool's answer as JSON. An error of the tool goes to standard error and ends with exit code 1.
import {readFileSync, realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

export function connect({KEEPER_URL, AGENT_TOKEN, GITHUB_ACTIONS} = process.env) {
  if (!KEEPER_URL || !AGENT_TOKEN) throw new Error('Set KEEPER_URL and AGENT_TOKEN.'+(GITHUB_ACTIONS ? ' On GitHub: Settings, Secrets and variables, Actions. The first is a variable, the second a secret.' : ''))
  if (/\s/.test(AGENT_TOKEN)) throw new Error('AGENT_TOKEN has a space or a line break in it.')
  const url = new URL('/mcp', KEEPER_URL)
  const send = (to, type, body) => fetch(to, {method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{authorization:'Bearer '+AGENT_TOKEN, 'content-type':type, accept:'application/json, text/event-stream'}, body})
  if (url.protocol !== 'https:' && !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('KEEPER_URL must use https.')
  const ask = async (name, method, params) => {
    const response = await send(url, 'application/json', JSON.stringify({jsonrpc:'2.0', id:1, method, params}))
    if (!response.ok) throw new Error(name+' answered HTTP '+response.status+'.')
    const {result, error} = await response.json()
    if (error || result.isError) throw new Error(name+': '+(error?.message ?? result.content[0].text))
    return result
  }
  const call = async (name, args = {}) => JSON.parse((await ask(name, 'tools/call', {name, arguments:args})).content[0].text)
  call.tools = async () => (await ask('tools/list', 'tools/list', {})).tools.map(({name, description}) => ({name, description}))
  // What readers see in the site's default language, which is every published original. It needs no key.
  call.published = async () => {
    const response = await fetch(new URL('/api/public', KEEPER_URL), {redirect:'error', signal:AbortSignal.timeout(30000)})
    if (!response.ok) throw new Error('The published guides answered HTTP '+response.status+'.')
    return (await response.json()).articles
  }
  call.picture = async bytes => {
    const response = await send(new URL('/api/pictures', KEEPER_URL), 'application/octet-stream', bytes)
    if (response.ok) return response.json()
    const {error} = await response.json().catch(() => ({}))
    throw new Error('picture answered HTTP '+response.status+'.'+(error ? ' '+error : '')+(response.status === 401 ? ' An older version of the help center takes pictures only in Studio.' : ''))
  }
  return call
}

// Run by itself, also through a link to it. Imported by sources.mjs, it does nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) try {
  const [name, file, ...rest] = process.argv.slice(2)
  if (name?.startsWith('-') || rest.length || name === 'picture' && !file) throw new Error('Usage: node keeper.mjs [TOOL [ARGUMENTS.json | -] | picture FILE]')
  const call = connect()
  const answer = async () => {
    if (name === 'picture') return call.picture(readFileSync(file))
    return name ? call(name, file ? JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')) : {}) : call.tools()
  }
  // GitHub obeys ##[command] in the middle of a line of a job's log, and guides hold any text.
  console.log(JSON.stringify(await answer(), null, 2).replaceAll('##[', '#\\u0023['))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

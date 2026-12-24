#!/usr/bin/env node
// Calls one tool of the help center, for a job that has no MCP client of its own.
//
//   KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node keeper.mjs TOOL [ARGUMENTS.json | -]
//
// ARGUMENTS.json holds the tool's arguments, `-` reads them from standard input, and without either it sends none.
// It prints the tool's answer as JSON. An error of the tool goes to standard error and ends with exit code 1.
import {readFileSync, realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

export function connect({KEEPER_URL, AGENT_TOKEN, GITHUB_ACTIONS} = process.env) {
  if (!KEEPER_URL || !AGENT_TOKEN) throw new Error('Set KEEPER_URL and AGENT_TOKEN.'+(GITHUB_ACTIONS ? ' On GitHub: Settings, Secrets and variables, Actions. The first is a variable, the second a secret.' : ''))
  if (/\s/.test(AGENT_TOKEN)) throw new Error('AGENT_TOKEN has a space or a line break in it.')
  const url = new URL('/mcp', KEEPER_URL)
  if (url.protocol !== 'https:' && !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('KEEPER_URL must use https.')
  return async (name, args = {}) => {
    const response = await fetch(url, {method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
      headers:{authorization:'Bearer '+AGENT_TOKEN, 'content-type':'application/json', accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})})
    if (!response.ok) throw new Error(name+' answered HTTP '+response.status+'.')
    const {result, error} = await response.json()
    if (error || result.isError) throw new Error(name+': '+(error?.message ?? result.content[0].text))
    return JSON.parse(result.content[0].text)
  }
}

// Run by itself, also through a link to it. Imported by sources.mjs, it does nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) try {
  const [name, file, ...rest] = process.argv.slice(2)
  if (!name || name.startsWith('-') || rest.length) throw new Error('Usage: node keeper.mjs TOOL [ARGUMENTS.json | -]')
  const args = file ? JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')) : {}
  console.log(JSON.stringify(await connect()(name, args), null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

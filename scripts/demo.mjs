import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

export const guides = [
  ['change-sailing','Tickets & changes','How do I change my sailing?',
    'You can move your ticket to another sailing up to **30 minutes before departure**.\n\n## Choose a new time\n- Open **My trips** and select your ticket.\n- Choose **Change sailing** and pick a time.\n- Review the price difference and confirm.\n\nYour new boarding pass replaces the original. If you saved it to your phone, download the new pass before you travel.', 'reschedule, rebook'],
  ['refund','Tickets & changes','When will I get my refund?', 'Allow three to five business days for your bank to show the refund on your original card.'],
  ['find-ticket','Tickets & changes','Where is my boarding pass?', 'Open **My trips** and choose **Show pass**. Save it to your phone if you expect to be offline.'],
  ['bikes','On board','Can I bring a bicycle?', 'Choose **Add bicycle** when you book. Rack space is limited to six bikes per crossing.'],
  ['pets','On board','Can my dog travel with me?', 'Dogs travel free on the open deck. Please keep your dog on a short leash.'],
  ['accessible','On board','Is the ferry wheelchair accessible?', 'All ferries have a ramp. Ask the gate attendant for priority boarding.'],
  ['arrival','At the pier','How early should I arrive?', 'Arrive at the gate 15 minutes before departure. Boarding closes five minutes before the ferry leaves.'],
  ['parking','At the pier','Where can I park overnight?', 'Use the long-stay car park behind the market. Follow the blue signs to the pier.'],
  ['weather','At the pier','What happens in bad weather?', 'If we cancel a crossing, we email you a choice of a free transfer or a full refund.']
].map(([slug,category,title,body,keywords = '']) => ({slug,category,title,body,keywords}))

export const keys = {editor:'cove-ferry-demo-only-never-use-live', agent:'cove-ferry-agent-demo-never-use-live'}
export const agentDraft = {slug:'bikes', from:'six bikes', to:'eight bikes',
  reason:'The new ferry carries a larger bicycle rack', sources:['Fleet notice 14','https://example.org/fleet/racks']}

const toolCall = (name,args) => JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
const agentHeaders = {'Content-Type':'application/json', Accept:'application/json, text/event-stream'}
export const agentExample = (url,key) => `curl -s ${url} -H "Authorization: Bearer ${key}" ` +
  Object.entries(agentHeaders).map(([name,value]) => `-H '${name}: ${value}' `).join('') +
  `-d '${toolCall('search',{query:'change my sailing'})}'`

function local(base) {
  assert.equal(base.protocol, 'http:')
  assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname))
}

// An agent revises a published guide through the MCP tools, as the printed example call does.
export async function seedAgentDraft(base, key) {
  local(base)
  async function tool(name, args = {}) {
    const response = await fetch(new URL('/mcp',base), {
      headers:{Authorization:'Bearer '+key,...agentHeaders}, method:'POST', body:toolCall(name,args), redirect:'error'
    })
    assert(response.ok, 'Agent request failed ('+response.status+')')
    const {result} = await response.json()
    assert(result && !result.isError, 'Agent tool failed ('+name+')')
    return JSON.parse(result.content[0].text)
  }
  const {from,to,reason,sources} = agentDraft
  const {id,version,title,body,category,keywords} = (await tool('list_drafts')).find(item => item.slug === agentDraft.slug)
  assert(body.includes(from))
  await tool('save_draft', {id,version,title,category,keywords,body:body.replace(from,to),reason,sources})
}

export async function seedFerry(base, token) {
  local(base)
  async function api(data) {
    const response = await fetch(new URL('/api/manage',base), {
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
      method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
    })
    assert(response.ok, 'Fixture request failed ('+response.status+')')
    return response.json()
  }

  const {articles} = await api()
  for (const guide of guides.toReversed()) {
    const existing = articles.find(item => item.slug === guide.slug)
    if (existing) {
      assert(Object.entries(guide).every(([key,value]) => existing[key] === value), 'Use a clean database')
      if (existing.publishedVersion === existing.version) continue
    }
    const {id,version} = existing || (await api({action:'save',article:guide})).article
    await api({action:'publish',id,version})
  }
}

async function demo() {
  const base = new URL('http://127.0.0.1:8787')
  const root = join(import.meta.dirname, '..')
  const cli = join(root, 'node_modules/wrangler/bin/wrangler.js')
  if (!existsSync(cli)) {
    execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--include=dev', '--no-audit', '--no-fund'], {stdio:'inherit'})
  }
  // Refuse to seed an existing development server.
  const probe = createServer().listen(Number(base.port), base.hostname)
  await once(probe, 'listening')
  await new Promise(resolve => probe.close(resolve))

  // Keep Wrangler away from the checkout's deployment bindings, .dev.vars and local D1.
  const dir = mkdtempSync(join(tmpdir(), 'keeper-demo-'))
  const config = {
    name:'keeper-demo', main:join(root,'src/worker.js'),
    compatibility_date:'2026-06-01', compatibility_flags:['nodejs_compat'],
    assets:{directory:join(root,'public'),binding:'ASSETS',html_handling:'none'},
    d1_databases:[{binding:'DB',database_name:'cove-ferry'}],
    vars:{SITE_NAME:'Cove Ferry', DESCRIPTION:'Tickets, boarding and travel around the islands.', LOCALE:'en',
      EDITOR_TOKEN:keys.editor, AGENT_TOKEN:keys.agent, REVIEW_DAYS:1/1440}
  }
  writeFileSync(join(dir,'wrangler.json'), JSON.stringify(config))
  const server = spawn(process.execPath, [cli, 'dev', '--local', '--ip', base.hostname, '--port', base.port], {
    cwd:dir, stdio:['ignore','inherit','inherit'], env:{...process.env,WRANGLER_SEND_METRICS:'false'}
  })
  const exit = once(server, 'exit')
  const stop = () => server.kill('SIGTERM')
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    for (let attempt = 0; ; attempt++) {
      if (server.exitCode !== null || server.signalCode) throw new Error('Wrangler stopped before startup.')
      const response = await fetch(new URL('/api/public',base), {redirect:'error',signal:AbortSignal.timeout(2000)}).catch(()=>null)
      if (response?.ok && (await response.json()).site?.name === 'Cove Ferry') break
      if (attempt >= 120) throw new Error('Could not start the local demo. Check the Wrangler output above.')
      await delay(250)
    }
    await seedFerry(base, keys.editor)
    await seedAgentDraft(base, keys.agent)
    console.log(`
Cove Ferry is ready. Search for “sailng”, typo included.
Reader      ${base}
Studio      ${base}studio
Editor key  ${keys.editor}
Agent key   ${keys.agent}

Studio opens on a draft an agent saved for review, with its reason and sources.
This demo sets REVIEW_DAYS to one minute instead of 90 days. A guide shows “Check due” a minute after its last publish or check.
Call the agent endpoint (MCP) with the agent key from another terminal:

${agentExample(base+'mcp',keys.agent)}

Team, writers and agents that sign in need Google sign-in. This demo has none of them.
Press Ctrl+C to stop and discard this session.
`)
    const [code] = await exit
    if (code) process.exitCode = code
  } finally {
    stop()
    await exit
    rmSync(dir, {recursive:true,force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await demo()

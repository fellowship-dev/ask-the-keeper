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

export async function seedFerry(base, token) {
  assert.equal(base.protocol, 'http:')
  assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname))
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
  const key = 'cove-ferry-demo-only-never-use-live'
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
    vars:{SITE_NAME:'Cove Ferry', DESCRIPTION:'Tickets, boarding and travel around the islands.', LOCALE:'en', EDITOR_TOKEN:key}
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
    await seedFerry(base, key)
    console.log(`\nCove Ferry is ready. Search for “sailing”.\nReader  ${base}\nStudio  ${base}studio\nDemo key  ${key}\nPress Ctrl+C to stop and discard this session.\n`)
    const [code] = await exit
    if (code) process.exitCode = code
  } finally {
    stop()
    await exit
    rmSync(dir, {recursive:true,force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await demo()

import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath, pathToFileURL} from 'node:url'
import util from 'node:util'

const toGuide = ([slug,category,title,body,keywords = '']) => ({slug,category,title,body,keywords})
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
].map(toGuide)

// Some of the guides in Spanish and in German, by the address of the English guide each translates.
export const translations = {
  es: {
    'change-sailing':toGuide(['cambiar-salida','Pasajes y cambios','¿Cómo cambio mi salida?',
      'Puedes mover tu pasaje a otra salida hasta **30 minutos antes de zarpar**.\n\n## Elige un nuevo horario\n- Abre **Mis viajes** y selecciona tu pasaje.\n- Elige **Cambiar salida** y escoge un horario.\n- Revisa la diferencia de precio y confirma.\n\nTu nuevo pase de abordaje reemplaza al original. Si lo guardaste en tu teléfono, descarga el nuevo pase antes de viajar.', 'reprogramar, cambiar']),
    bikes:toGuide(['bicicletas','A bordo','¿Puedo llevar una bicicleta?', 'Elige **Agregar bicicleta** al reservar. Hay espacio para seis bicicletas por cruce.']),
    pets:toGuide(['mascotas','A bordo','¿Puede viajar mi perro conmigo?', 'Los perros viajan gratis en la cubierta abierta. Lleva a tu perro con correa corta.']),
    arrival:toGuide(['llegada','En el muelle','¿Con cuánta anticipación debo llegar?', 'Llega a la puerta 15 minutos antes de zarpar. El embarque cierra cinco minutos antes de la salida.'])
  },
  de: {
    'change-sailing':toGuide(['abfahrt-aendern','Fahrkarten und Umbuchung','Wie ändere ich meine Abfahrt?',
      'Sie können Ihre Fahrkarte bis **30 Minuten vor der Abfahrt** auf eine andere Abfahrt umbuchen.\n\n## Neue Abfahrtszeit wählen\n- Öffnen Sie **Meine Reisen** und wählen Sie Ihre Fahrkarte aus.\n- Wählen Sie **Abfahrt ändern** und dann eine neue Abfahrtszeit.\n- Prüfen Sie den Preisunterschied und bestätigen Sie die Umbuchung.\n\nIhre neue Bordkarte ersetzt die bisherige. Wenn Sie die Bordkarte auf Ihrem Smartphone gespeichert haben, laden Sie vor der Reise die neue herunter.\n\n## Fahrplanänderungsbenachrichtigung\nBei einer Fahrplanänderung oder einem witterungsbedingten Ausfall buchen wir Sie kostenlos um und schicken Ihnen eine neue Bordkarte.', 'umbuchen, verschieben, Fahrplanänderung']),
    bikes:toGuide(['fahrrad','An Bord','Kann ich ein Fahrrad mitnehmen?', 'Wählen Sie bei der Buchung **Fahrrad hinzufügen**. Pro Überfahrt gibt es Platz für sechs Fahrräder.', 'Rad, Fahrradmitnahme'])
  }
}
export const welcomes = {es:'Pasajes, embarque y viajes entre las islas.', de:'Fahrkarten, Boarding und Reisen zwischen den Inseln.'}
// With --languages the dog guide gains a sentence after its Spanish translation was published, which leaves that translation behind.
export const revision = {slug:'pets', from:'short leash.', to:'short leash. Bring water on warm days.'}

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
export function agent(base, key) {
  local(base)
  return async function tool(name, args = {}) {
    const response = await fetch(new URL('/mcp',base), {
      headers:{Authorization:'Bearer '+key,...agentHeaders}, method:'POST', body:toolCall(name,args), redirect:'error'
    })
    assert(response.ok, 'Agent request failed ('+response.status+')')
    const {result} = await response.json()
    assert(result && !result.isError, 'Agent tool failed ('+name+')')
    return JSON.parse(result.content[0].text)
  }
}

export async function seedAgentDraft(base, key) {
  const tool = agent(base, key)
  const {from,to,reason,sources} = agentDraft
  const {id,version,title,body,category,keywords,lang} = (await tool('list_drafts')).find(item => item.slug === agentDraft.slug)
  assert(body.includes(from))
  // A site with several languages wants the language of the text with its id.
  await tool('save_draft', {id,version,title,category,keywords,...(lang && {lang}),body:body.replace(from,to),reason,sources})
}

export function editor(base, token) {
  local(base)
  return async data => {
    const response = await fetch(new URL('/api/manage',base), {
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
      method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
    })
    assert(response.ok, 'Fixture request failed ('+response.status+')')
    return response.json()
  }
}

// Spanish and German through Studio's own requests: published translations, a welcome message for each language,
// then a change to one original that its Spanish translation has not followed. Most guides stay untranslated.
export async function seedLanguages(base, token) {
  const api = editor(base, token)
  const {articles, site} = await api()
  for (const [lang,texts] of Object.entries(translations)) {
    for (const [slug,article] of Object.entries(texts)) {
      const {id:translates,publishedVersion:basis} = articles.find(item => item.slug === slug)
      const {id,version} = (await api({action:'save',article:{...article,translates,lang,basis}})).article
      await api({action:'publish',id,version,lang})
    }
  }
  await api({action:'branding',site:{...site,i18n:Object.fromEntries(Object.entries(welcomes).map(([lang,description]) => [lang,{description}]))}})
  const {id,version,title,body,category,keywords} = articles.find(item => item.slug === revision.slug)
  const saved = (await api({action:'save',article:{id,version,lang:site.default,title,category,keywords,body:body.replace(revision.from,revision.to)}})).article
  await api({action:'publish',id,version:saved.version,lang:site.default})
}

export async function seedFerry(base, token) {
  const api = editor(base, token)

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

// Each of these gives one sentence to a person who cannot start yet.
function olderNode(root) {
  const needed = JSON.parse(readFileSync(join(root,'package.json'),'utf8')).engines.node.replace('>=','')
  const found = process.versions.node
  return found.localeCompare(needed,'en',{numeric:true}) < 0 &&
    `The demo needs Node.js ${needed} or newer, and this is ${found}. Update Node.js, then run npm run demo again.`
}

function options() {
  const {values,positionals} = util.parseArgs({strict:false,options:{
    languages:{type:'boolean'}, port:{type:'string',multiple:true,default:['8787']}
  }})
  const [port] = values.port
  const usable = values.port.length === 1 && !positionals.length && /^\d+$/.test(port) && port >= 1024 && port <= 65535
  return {several:Boolean(values.languages), port:usable && Number(port)}
}

function busyPortSentence(port, several) {
  return `Port ${port} is already in use, perhaps by another demo. Stop that program, or choose another port: ` +
    `npm run demo -- ${several ? '--languages ' : ''}--port ${port < 65535 ? port+1 : port-1}`
}

async function busyPort(host, port) {
  const probe = createServer().listen(port, host)
  try {
    await once(probe, 'listening')
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    return true
  }
  await new Promise(resolve => probe.close(resolve))
}

function refuse(sentence) {
  console.error(sentence)
  process.exitCode = 1
}

async function demo() {
  const host = '127.0.0.1'
  const root = fileURLToPath(new URL('..', import.meta.url))
  const older = olderNode(root)
  if (older) return refuse(older)
  const {several,port} = options()
  if (!port) return refuse('Choose one port from 1024 to 65535, for example: npm run demo -- --port 8788')
  // Before the install, to save the wait. The port can still be taken while it runs.
  if (await busyPort(host, port)) return refuse(busyPortSentence(port, several))
  const base = new URL(`http://${host}:${port}`)
  const cli = join(root, 'node_modules/wrangler/bin/wrangler.js')
  if (!existsSync(cli)) {
    execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--include=dev', '--no-audit', '--no-fund'], {stdio:'inherit'})
  }

  // Keep Wrangler away from the checkout's deployment bindings, .dev.vars and local D1.
  const dir = mkdtempSync(join(tmpdir(), 'keeper-demo-'))
  const config = {
    name:'keeper-demo', main:join(root,'src/worker.js'),
    compatibility_date:'2026-06-01', compatibility_flags:['nodejs_compat'],
    assets:{directory:join(root,'public'),binding:'ASSETS',html_handling:'none'},
    d1_databases:[{binding:'DB',database_name:'cove-ferry'}],
    vars:{SITE_NAME:'Cove Ferry', DESCRIPTION:'Tickets, boarding and travel around the islands.', LOCALE:'en',
      EDITOR_TOKEN:keys.editor, AGENT_TOKEN:keys.agent, REVIEW_DAYS:1/1440, ...(several && {LANGUAGES:'en,es,de'})}
  }
  writeFileSync(join(dir,'wrangler.json'), JSON.stringify(config))
  const server = spawn(process.execPath, [cli, 'dev', '--local', '--ip', base.hostname, '--port', base.port], {
    cwd:dir, stdio:['ignore','pipe','pipe','ipc'], env:{...process.env,WRANGLER_SEND_METRICS:'false'}
  })
  const exit = once(server, 'exit')
  const closed = once(server, 'close')
  // Held back until it is clear whether one sentence about the port says it better.
  let held = []
  for (const name of ['stdout','stderr']) {
    server[name].on('data', data => held ? held.push([name,data]) : process[name].write(data))
  }
  const release = () => {
    for (const [name,data] of held) process[name].write(data)
    held = null
  }
  // Only the Wrangler started here can say this, so another Cove Ferry on the port is never taken for this one.
  const ready = new Promise(resolve => server.on('message', message => {
    if (JSON.parse(message).event === 'DEV_SERVER_READY') resolve(true)
  }))
  const stop = () => server.kill('SIGTERM')
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    if (!await Promise.race([ready, exit.then(() => false), delay(60000, false, {ref:false})])) {
      if (server.exitCode !== null || server.signalCode !== null) {
        await Promise.race([closed, delay(2000, null, {ref:false})])
        // Wrangler's startup diagnostic includes the address it could not bind.
        const bindError = `✘ [ERROR] Address already in use (${host}:${port}). Please check that you are not already running a server on this address or specify a different port with --port.`
        const stderr = Buffer.concat(held.filter(([name]) => name === 'stderr').map(([,data]) => data))
        const lines = util.stripVTControlCharacters(stderr.toString()).split('\n')
        if (lines.some(line => line.trim() === bindError)) return refuse(busyPortSentence(port, several))
      }
      release()
      throw new Error('Could not start the local demo. Check the Wrangler output above.')
    }
    release()
    await seedFerry(base, keys.editor)
    await seedAgentDraft(base, keys.agent)
    if (several) await seedLanguages(base, keys.editor)
    console.log(`
Cove Ferry is ready. Search for “sailng”, typo included.
Reader      ${base}
Studio      ${base}studio
Editor key  ${keys.editor}
Agent key   ${keys.agent}

${several ? 'In Studio, “Can I bring a bicycle?” is' : 'Studio opens on'} a draft an agent saved for review, with its reason and sources.
${several ? `Some guides are also in Spanish at ${base}es/ and in German at ${base}de/. In Studio, “Can my dog travel with me?” has a Spanish translation that is behind and no German one.
` : ''}This demo sets REVIEW_DAYS to one minute instead of 90 days. A guide shows “Check due” a minute after its last publish or check.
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
    // A process Wrangler leaves behind would otherwise keep this one waiting for its output.
    server.stdout.destroy()
    server.stderr.destroy()
    rmSync(dir, {recursive:true,force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await demo()

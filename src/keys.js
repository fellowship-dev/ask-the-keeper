import {Buffer} from 'node:buffer'
import {Problem, database} from './store.js'
import {jobName, longestJobName} from '../public/job.js'

// `sources` can report changed sources and nothing else. `all` can do what AGENT_TOKEN can.
const powers = ['sources','all']
const hour = 3600000
const digest = async key => Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))).toString('hex')

// Why the key set on the Worker is refused whoever sends it, for the log, or an empty text. It never holds a key.
// A named key put there by mistake as the agent's would get every power, so it is not accepted as this one.
export function keyFault({EDITOR_TOKEN,AGENT_TOKEN},agent) {
  const [name,key] = agent ? ['AGENT_TOKEN',AGENT_TOKEN] : ['EDITOR_TOKEN',EDITOR_TOKEN]
  // An installation can do without an AGENT_TOKEN.
  if (!key?.trim()) return agent ? '' : 'EDITOR_TOKEN is not set, so no editor key works.'
  if (key.trim().length<32) return name+' is refused because it has fewer than 32 characters. Set a longer one.'
  if (AGENT_TOKEN===EDITOR_TOKEN) return 'EDITOR_TOKEN and AGENT_TOKEN are refused because they are the same. Set two different ones.'
  return agent && key.trimStart().startsWith('keeper_') ? 'AGENT_TOKEN is refused because it starts with keeper_, like the key of a job.' : ''
}

// Whether a request holds the editor's or the agent's key set on the Worker, and that key is one that works.
export function configuredKey(env,authorization,agent) {
  const key = agent ? env.AGENT_TOKEN : env.EDITOR_TOKEN
  return !!key?.trim() && !keyFault(env,agent) && authorization==='Bearer '+key
}

// The holder of a named key, or null. Its changes are recorded as the agent key's, with the name of the key where an
// approved app has its own. So the name stays after the key has ended, and one limit of pictures counts them all.
export async function namedKey(env,authorization) {
  const [,key] = /^Bearer (keeper_[0-9a-f]{64})$/.exec(authorization ?? '') ?? []
  if (!key) return null
  const db = await database(env.DB)
  const row = await db.prepare('SELECT id,name,power,used FROM keys WHERE hash=?').bind(await digest(key)).first()
  if (!row) return null
  // The list says when a job last came. To the hour is enough, so a busy job does not write on every call.
  const now = Date.now()
  if (!(row.used > now-hour)) await db.prepare('UPDATE keys SET used=? WHERE id=?').bind(now,row.id).run()
  return {mcp:true,person:'agent-key',role:'reviewer',agent:row.name,power:row.power}
}

export async function keys(db) {
  return (await db.prepare('SELECT id,name,power,person,created,used FROM keys ORDER BY created DESC,rowid DESC').all()).results
}

// The answer is the only place the key ever appears. What is stored cannot be turned back into it.
export async function createKey(db,{name,power},person) {
  const called = typeof name === 'string' ? jobName(name) : ''
  if (!called || called.length > longestJobName || /[\p{Cc}\p{Cf}]/u.test(called)) throw new Problem(400,'Give the key a name of 1–'+longestJobName+' characters, none of them invisible.','badKeyName')
  if (!powers.includes(power)) throw new Problem(400,'Choose what the key can do: '+powers.join(' or ')+'.')
  const id = crypto.randomUUID()
  const key = 'keeper_'+Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
  const made = await db.prepare('INSERT INTO keys(id,hash,name,power,person,created) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id')
    .bind(id,await digest(key),called,power,person,Date.now()).first()
  if (!made) throw new Problem(409,'A key with this name exists. Choose another name.','keyName')
  return {id,key}
}

export async function endKey(db,id) {
  if (typeof id !== 'string') throw new Problem(400,'Name the key to end.')
  await db.prepare('DELETE FROM keys WHERE id=?').bind(id).run()
}

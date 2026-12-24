import {database} from './store.js'

function configured(env) {
  return env.EDITOR_EMAILS.toLowerCase().split(',').map(s=>s.trim()).filter(Boolean)
}

export function owner(env,email) {
  return !!email && email===configured(env)[0]
}

// The membership ID changes on re-invitation. Old OAuth grants stay revoked.
export async function membership(env,email) {
  if (!email) return null
  if (configured(env).includes(email)) return {id:'configured',role:'reviewer'}
  const db = await database(env.DB)
  return await db.prepare('SELECT id,role FROM team WHERE email=? AND accepted IS NOT NULL').bind(email).first()
}

const roles = ['reviewer','writer']
const eligible = 'id=? AND email=? AND accepted IS NULL AND expires>?'
export async function pendingInvite(db,id,email) {
  return !!(email && id && await db.prepare('SELECT id FROM team WHERE '+eligible)
    .bind(id,email,Date.now()).first())
}

const reply = (body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
const fail = status=>reply({error:'Unavailable'},status)

function refused(req,env,email) {
  if (!email) return fail(401)
  if (req.method==='GET') return null
  if (req.method!=='POST') return fail(405)
  return req.headers.get('origin')!==env.PUBLIC_ORIGIN ||
    req.headers.get('content-type')?.split(';')[0]!=='application/json' ? fail(403) : null
}

// An approval lasts this long, however often the app renews its token.
export const connected = 30*86400000

// The apps people approved with Google sign-in. A person sees and ends their own, the owner everyone's.
export async function connections(req,env,email,oauth) {
  const no = refused(req,env,email)
  if (no) return no
  const member = await membership(env,email)
  if (!member) return fail(403)
  const db = await database(env.DB)
  let people = [{email,id:member.id}]
  if (owner(env,email)) {
    const {results} = await db.prepare('SELECT id,email FROM team WHERE accepted IS NOT NULL').all()
    const fixed = [...new Set(configured(env))]
    people = [...fixed.map(email=>({email,id:'configured'})),...results.filter(person=>!fixed.includes(person.email))]
  }
  if (req.method==='POST') {
    const {action,id,person} = await req.json()
    if (action!=='end' || typeof id!=='string' || !/^[\w-]{1,100}$/.test(id)) return fail(400)
    if (!people.some(p=>p.email===person)) return fail(403)
    // KV answers from a cache, and a token renewed at this moment writes its approval back. This row is what ends the connection.
    await db.batch([db.prepare('INSERT OR IGNORE INTO ended(person,connection,time) VALUES(?,?,?)').bind(person,id,Date.now()),
      db.prepare('DELETE FROM ended WHERE time<?').bind(Date.now()-connected)])
    // Only the clean-up of what no longer works. What stays there ends by itself.
    await oauth.revokeGrant(id,person).catch(error=>console.warn('An ended connection was not removed from OAUTH_KV: '+error.name))
    return reply({ended:true})
  }
  const {results} = await db.prepare('SELECT person,connection FROM ended').all()
  const over = new Set(results.map(row=>row.person+' '+row.connection))
  const lists = await Promise.all(people.map(async person=>{
    const {items} = await oauth.listUserGrants(person.email)
    // An approval from before the person was removed and invited again no longer works.
    const working = items.filter(grant=>!over.has(person.email+' '+grant.id) &&
      (grant.metadata?.member ?? person.id)===person.id && grant.createdAt*1000+connected>Date.now())
    return Promise.all(working.map(async grant=>({id:grant.id,person:person.email,since:grant.createdAt*1000,until:grant.createdAt*1000+connected,
      agent:(await oauth.lookupClient(grant.clientId))?.clientName?.slice(0,120) ?? ''})))
  }))
  return reply({connections:lists.flat().sort((a,b)=>b.since-a.since)})
}

// An access token is `person:connection:secret`.
export async function ended(env,person,token) {
  const db = await database(env.DB)
  return !!await db.prepare('SELECT 1 FROM ended WHERE person=? AND connection=?').bind(person,token.split(':').at(-2)).first()
}

export async function team(req,env,email) {
  const no = refused(req,env,email)
  if (no) return no
  const post = req.method==='POST'
  const data = post ? await req.json() : {}
  const now = Date.now()
  const db = await database(env.DB)
  if (data.action==='accept') {
    const result = await db.prepare('UPDATE team SET accepted=? WHERE '+eligible)
      .bind(now,data.id,email,now).run()
    return result.meta.changes ? reply({joined:true}) : fail(409)
  }
  if (!owner(env,email)) return fail(403)
  const role = data.role ?? 'reviewer'
  if (!roles.includes(role)) return fail(400)
  if (data.action==='invite') {
    const address = typeof data.email==='string' && data.email.trim().toLowerCase()
    if (!address || address.length>254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(address)) return fail(400)
    if (configured(env).includes(address)) return fail(409)
    const id = crypto.randomUUID()
    const result = await db.prepare(`INSERT INTO team(id,email,expires,invitedBy,role) VALUES(?,?,?,?,?)
      ON CONFLICT(email) DO UPDATE SET id=excluded.id,expires=excluded.expires,invitedBy=excluded.invitedBy,role=excluded.role
      WHERE accepted IS NULL AND expires<=?`).bind(id,address,now+7*86400000,email,role,now).run()
    if (!result.meta.changes) return fail(409)
  } else if (data.action==='role' && data.role) {
    const result = await db.prepare('UPDATE team SET role=? WHERE id=?').bind(role,data.id).run()
    if (!result.meta.changes) return fail(409)
  } else if (data.action==='remove') {
    const result = await db.prepare('DELETE FROM team WHERE id=? AND (accepted IS NOT NULL)=?')
      .bind(data.id,data.active===true?1:0).run()
    if (!result.meta.changes) return fail(409)
  } else if (post) return fail(400)
  const {results} = await db.prepare('SELECT id,email,accepted,expires,role FROM team ORDER BY rowid DESC').all()
  return reply({members:results})
}

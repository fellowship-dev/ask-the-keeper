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

export async function team(req,env,email) {
  const reply = (body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
  const fail = status=>reply({error:'Unavailable'},status)
  if (!email) return fail(401)
  const post = req.method==='POST'
  if (post && (req.headers.get('origin')!==env.PUBLIC_ORIGIN ||
      req.headers.get('content-type')?.split(';')[0]!=='application/json')) return fail(403)
  if (!post && req.method!=='GET') return fail(405)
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

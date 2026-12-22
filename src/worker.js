import {Problem, database, drafts, published, mutate} from './store.js'
import {rpc} from './mcp.js'

function check(ok,status,message) {
  if (!ok) throw new Problem(status,message)
}
async function payload(request) {
  check(request.headers.get('content-type')?.split(';')[0]==='application/json',415,'JSON required.')
  const reader = request.body?.getReader()
  check(reader,400,'Missing body.')
  let text = '', size = 0
  const decoder = new TextDecoder()
  while (true) {
    const {value,done} = await reader.read()
    if (done) break
    size += value.length
    check(size <= 200000,413,'Request too large.')
    text += decoder.decode(value,{stream:true})
  }
  let data
  try { data = JSON.parse(text+decoder.decode()) } catch {}
  check(data && typeof data==='object' && !Array.isArray(data),400,'Invalid JSON.')
  return data
}
async function feedback(db,request) {
  const {id,helpful} = await payload(request)
  check(typeof id==='string' && id.length<=64 && typeof helpful==='boolean',400,'Invalid feedback.')
  const voter = request.headers.get('cookie')?.match(/(?:^|; *)fh_vote=([a-f0-9-]{36})(?:;|$)/)?.[1] || crypto.randomUUID()
  const row = await db.prepare(`INSERT INTO votes(article,voter,helpful)
    SELECT id,?,? FROM answers WHERE id=? AND live IS NOT NULL
    ON CONFLICT(article,voter) DO UPDATE SET helpful=excluded.helpful RETURNING article`)
    .bind(voter,Number(helpful),id).first()
  check(row,404,'Article unavailable.')
  return Response.json({ok:true},{headers:{'Set-Cookie':'fh_vote='+voter+'; HttpOnly; Secure; SameSite=Strict; Path=/api/feedback; Max-Age=7776000'}})
}
async function route(req,env) {
  const url = new URL(req.url)
  const path = url.pathname
  const read = req.method==='GET'
  const site = {name:env.SITE_NAME || 'Fellowship Help',locale:env.LOCALE==='es'?'es':'en',description:env.DESCRIPTION||''}
  if (read && (path==='/' || path==='/studio' || path.startsWith('/a/'))) {
    let missing = false
    if (path.startsWith('/a/')) {
      const db = await database(env.DB)
      missing = !await db.prepare('SELECT id FROM answers WHERE slug=? AND live IS NOT NULL').bind(path.slice(3)).first()
    }
    const page = await env.ASSETS.fetch(new Request(new URL(path==='/studio'?'/studio.html':'/index.html',url)))
    return missing ? new Response(page.body,{status:404,headers:page.headers}) : page
  }
  if (read && path==='/api/public') return Response.json({site,...await published(await database(env.DB))})
  const agent = path==='/mcp'
  check(agent || path==='/api/manage' || path==='/api/feedback',404,'Page unavailable.')
  check(req.method==='POST' || (read && path==='/api/manage'),405,'Method not allowed.')
  const origin = req.headers.get('origin')
  check(!origin || origin===url.origin,403,'Unexpected origin.')
  if (path==='/api/feedback') return feedback(await database(env.DB),req)
  const key = agent ? env.AGENT_TOKEN : env.EDITOR_TOKEN
  check(key?.trim().length>=32 && env.AGENT_TOKEN!==env.EDITOR_TOKEN &&
    req.headers.get('authorization')==='Bearer '+key,401,'Check your access key.')
  const db = await database(env.DB)
  if (read) return Response.json({site,articles:await drafts(db)})
  const data = await payload(req)
  if (agent) return rpc(db,data,url.origin)
  return Response.json({article:await mutate(db,data)})
}

export default {
  async fetch(req,env) {
    let res
    try { res = await route(req,env) }
    catch (e) {
      res = e instanceof Problem ? Response.json({error:e.message},{status:e.status}) :
        Response.json({error:'Service temporarily unavailable.'},{status:500})
    }
    const out = new Response(res.body,res)
    out.headers.set('Cache-Control','no-store')
    out.headers.set('X-Content-Type-Options','nosniff')
    if (res.status===405) out.headers.set('Allow','POST')
    return out
  }
}

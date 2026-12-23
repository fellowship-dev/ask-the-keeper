import {branding, saveBranding, brandImage, brandCSS} from './branding.js'
import {page, discovery, agentText} from './pages.js'
import {suggest} from '../public/search.js'
import {record} from './analytics.js'
import {Problem, database, drafts, evidence, history, published, mutate, recordCheck, checkDays} from './store.js'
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
async function route(req,env,access) {
  const url = new URL(req.url)
  const path = url.pathname
  const read = req.method==='GET'
  const publicOrigin = env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN).origin : url.origin
  const readerPath = path==='/' || path.startsWith('/a/') || path==='/sitemap.xml' || path==='/robots.txt' || path==='/llms.txt'
  const pageRead = read || req.method==='HEAD'
  if (pageRead && (readerPath || path==='/studio') &&
      url.hostname===env.LEGACY_HOST && publicOrigin!==url.origin) {
    return Response.redirect(publicOrigin + path + url.search, 301)
  }
  if (read && (path==='/brand/logo.png' || path==='/brand/favicon.png')) return brandImage(await database(env.DB),path)
  if (read && path==='/brand.css') return brandCSS(await branding(await database(env.DB),env))
  if (pageRead && path==='/studio') return env.ASSETS.fetch(new Request(new URL('/studio.html',url)))
  if (pageRead && readerPath) {
    const {articles,signals} = path==='/robots.txt' ? {articles:[]} : await published(await database(env.DB))
    if (path==='/sitemap.xml' || path==='/robots.txt') return discovery(path,publicOrigin,articles)
    const site = await branding(env.DB,env)
    if (path==='/llms.txt' || /^\/a\/[^/]+\.md$/.test(path)) return agentText(path,publicOrigin,site,articles)
    return page(env.ASSETS,new URL(path,publicOrigin),site,articles,signals)
  }
  if (read && path==='/api/public') {
    const db = await database(env.DB)
    return Response.json({site:await branding(db,env),...await published(db)})
  }
  const agent = path==='/mcp'
  check(agent || path==='/api/suggest' || path==='/api/manage' || path==='/api/events',404,'Page unavailable.')
  check(req.method==='POST' || (read && path==='/api/manage'),405,'Method not allowed.')
  const origin = req.headers.get('origin')
  check(!origin || origin===url.origin,403,'Unexpected origin.')
  if (path==='/api/events') return Response.json(await record(await database(env.DB),await payload(req)))
  if (path==='/api/suggest') {
    const {query,product} = await payload(req)
    check(typeof query==='string' && query.trim() && query.length<=160,400,'Enter a question of 1–160 characters.')
    check(product===undefined || (typeof product==='string' && product.length<=64),400,'Invalid product.')
    const matches = suggest(await published(await database(env.DB)),query,product)
    return Response.json({articles:matches.map(({title,slug})=>({title,url:publicOrigin+'/a/'+slug}))})
  }
  const key = agent ? env.AGENT_TOKEN : env.EDITOR_TOKEN
  const by = access?.mcp===agent ? access : {person:agent ? 'agent-key' : 'editor-key',role:'reviewer'}
  check(by===access || key?.trim().length>=32 && env.AGENT_TOKEN!==env.EDITOR_TOKEN &&
    req.headers.get('authorization')==='Bearer '+key,401,'Check your access key.')
  const db = await database(env.DB)
  const days = checkDays(env.REVIEW_DAYS)
  if (read) {
    const article = url.searchParams.get('history')
    return Response.json(article ? {history:await history(db,article)} : {site:await branding(db,env),articles:await drafts(db,days)})
  }
  const data = await payload(req)
  if (agent) return rpc(db,data,publicOrigin,by,days)
  check(by.role==='reviewer' || data.action==='save' || data.action==='check',403,'Only a reviewer can publish, unpublish or change branding.')
  if (data.action==='branding') return Response.json({site:await saveBranding(db,env,data.site)})
  if (data.action==='check') return Response.json({article:await recordCheck(db,data.id,{...by,...evidence(data.reason,data.sources)},days)})
  return Response.json({article:await mutate(db,data,by,days)})
}

export default {
  // access comes from the Google and OAuth entry: {mcp,person,role,agent}. Without it the keys decide.
  async fetch(req,env,access) {
    let res
    try { res = await route(req,env,access) }
    catch (e) {
      res = e instanceof Problem ? Response.json({error:e.message},{status:e.status}) :
        Response.json({error:'Service temporarily unavailable.'},{status:500})
    }
    const out = new Response(req.method==='HEAD' ? null : res.body,res)
    out.headers.set('Cache-Control','no-store')
    out.headers.set('X-Content-Type-Options','nosniff')
    if (/^\/(studio|api|mcp)\b/.test(new URL(req.url).pathname)) out.headers.set('X-Robots-Tag','noindex')
    if (res.status===405) out.headers.set('Allow','POST')
    return out
  }
}

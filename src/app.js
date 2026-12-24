import {branding, languages, saveBranding, brandImage, brandCSS} from './branding.js'
import {page, discovery, agentText} from './pages.js'
import {suggest} from '../public/search.js'
import {articlePath, languageBase} from '../public/format.js'
import {record, report} from './analytics.js'
import {Problem, database, behindTranslations, discard, drafts, evidence, firstDraft, history, publishedText, published, pairs, mutate, matchOriginal, recordCheck, sendBack, checkDays} from './store.js'
import {rpc} from './mcp.js'
import {notice} from './notice.js'
import {agentToken, createKey, endKey, keyFault, keys, namedKey} from './keys.js'
import {failed} from './log.js'
import {siteOrigin} from './origin.js'
import {largest, picture, pictures, removePicture, savePicture} from './pictures.js'

function check(ok,status,message) {
  if (!ok) throw new Problem(status,message)
}
async function received(request,most) {
  const reader = request.body?.getReader()
  check(reader,400,'Missing body.')
  const parts = []
  let size = 0
  while (true) {
    const {value,done} = await reader.read()
    if (done) break
    size += value.length
    check(size <= most,413,'Request too large.')
    parts.push(value)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
const json = request => request.headers.get('content-type')?.split(';')[0]==='application/json'
async function payload(request) {
  check(json(request),415,'JSON required.')
  const body = await received(request,200000)
  let data
  try { data = JSON.parse(new TextDecoder().decode(body)) } catch {}
  check(data && typeof data==='object' && !Array.isArray(data),400,'Invalid JSON.')
  return data
}
// The one place that reads a language from an address. Only a site with several languages has prefixes,
// and only its home, guides and llms.txt take one. `to` is the single address the request should have used.
async function locate(env,path,langs) {
  const [first] = langs
  const [,prefix,rest='/'] = langs.length>1 && /^\/([a-z]{2})(\/.*)?$/.exec(path) || []
  const localized = langs.includes(prefix) && (rest==='/' || rest.startsWith('/a/') || rest==='/llms.txt')
  const lang = localized ? prefix : first
  const inner = localized ? rest : path
  let to = languageBase(lang,first)+inner
  if (langs.length>1 && lang===first && inner.startsWith('/a/')) {
    // A translation's bare address moves under its language.
    const slug = inner.slice(3).replace(/\.md$/,'')
    const moved = (await pairs(await database(env.DB),langs)).find(pair=>pair.slug===slug)
    if (moved) to = languageBase(moved.lang,first)+inner
  }
  return {lang,inner,to}
}

async function route(req,env,access,ctx) {
  const url = new URL(req.url)
  const path = url.pathname
  const read = req.method==='GET'
  const publicOrigin = siteOrigin(env) ?? url.origin
  const langs = languages(env)
  const {lang,inner,to} = await locate(env,path,langs)
  const readerPath = inner==='/' || inner.startsWith('/a/') || path==='/sitemap.xml' || path==='/robots.txt' || inner==='/llms.txt'
  const pageRead = read || req.method==='HEAD'
  const legacy = url.hostname===env.LEGACY_HOST && publicOrigin!==url.origin
  if (pageRead && (readerPath || path==='/studio') && (legacy || to!==path)) {
    return Response.redirect((legacy ? publicOrigin : url.origin) + to + url.search, 301)
  }
  if (read && (path==='/brand/logo.png' || path==='/brand/favicon.png')) return brandImage(await database(env.DB),path)
  // Files deployed under public/media are served before the Worker runs. What reaches it was added in Studio.
  if (pageRead && path.startsWith('/media/')) return picture(await database(env.DB),path)
  if (read && path==='/brand.css') return brandCSS(await branding(await database(env.DB),env))
  if (pageRead && path==='/studio') return env.ASSETS.fetch(new Request(new URL('/studio.html',url)))
  if (pageRead && readerPath) {
    if (path==='/robots.txt') return discovery(path,publicOrigin)
    const db = await database(env.DB)
    const site = await branding(db,env,lang)
    // A language with nothing published answers its addresses with the default language's missing page.
    const {articles,signals} = await published(db,langs,site.locale)
    if (path==='/sitemap.xml') {
      const translated = []
      for (const code of site.languages.slice(1)) {
        translated.push([await branding(db,env,code),(await published(db,langs,code)).articles])
      }
      return discovery(path,publicOrigin,articles,site,translated)
    }
    if (inner==='/llms.txt' || /^\/a\/[^/]+\.md$/.test(inner)) return agentText(path,publicOrigin,site,articles)
    return page(env.ASSETS,new URL(path,publicOrigin),site,articles,signals)
  }
  // An API caller may name a language. One the site cannot serve gets the default.
  const catalog = async (db,code) => {
    const site = await branding(db,env,code)
    return {site,...await published(db,langs,site.locale)}
  }
  if (read && path==='/api/public') return Response.json(await catalog(await database(env.DB),url.searchParams.get('lang')))
  const authorization = req.headers.get('authorization')
  const named = !access && (path==='/mcp' || path==='/api/pictures') ? await namedKey(env,authorization) : null
  // An agent key also adds pictures, which a job sends as files. A tool call would put them through the model as text.
  const agent = path==='/mcp' || path==='/api/pictures' && (!!named || agentToken(env,authorization))
  check(agent || path==='/api/suggest' || path==='/api/manage' || path==='/api/pictures' || path==='/api/keys' || path==='/api/events',404,'Page unavailable.')
  check(req.method==='POST' || (read && (path==='/api/manage' || path==='/api/pictures' || path==='/api/keys')),405,'Method not allowed.')
  const origin = req.headers.get('origin')
  check(!origin || origin===url.origin,403,'Unexpected origin.')
  if (path==='/api/events') return Response.json(await record(await database(env.DB),await payload(req),langs))
  if (path==='/api/suggest') {
    const {query,product,lang} = await payload(req)
    check(typeof query==='string' && query.trim() && query.length<=160,400,'Enter a question of 1–160 characters.')
    check(product===undefined || (typeof product==='string' && product.length<=64),400,'Invalid product.')
    check(lang===undefined || typeof lang==='string',400,'Invalid language.')
    const {site,...found} = await catalog(await database(env.DB),lang)
    const matches = suggest(found,query,product,site.locale)
    return Response.json({articles:matches.map(({title,slug})=>({title,url:publicOrigin+articlePath(slug,site.base)}))})
  }
  const key = agent ? env.AGENT_TOKEN : env.EDITOR_TOKEN
  const by = named ?? (access?.mcp===agent ? access : {person:agent ? 'agent-key' : 'editor-key',role:'reviewer',owner:!agent})
  const allowed = by===named || by===access || key?.trim().length>=32 && env.AGENT_TOKEN!==env.EDITOR_TOKEN &&
    (agent ? agentToken(env,authorization) : authorization==='Bearer '+key)
  // The answer stays the same for everyone. Only the owner's log says when no key could have worked.
  const fault = !allowed && authorization && keyFault(env,agent)
  if (fault) console.warn(fault)
  check(allowed,401,'Check your access key.')
  const db = await database(env.DB)
  if (path==='/api/keys') {
    if (!by.owner) throw new Problem(403,'Only the owner can see, create and end keys.','ownerOnly')
    const {action,id,...asked} = read ? {} : await payload(req)
    check(read || action==='create' || action==='end',400,'Unknown action.')
    const made = action==='create' ? await createKey(db,asked,by.person) : null
    if (action==='end') await endKey(db,id)
    return Response.json({...made,keys:await keys(db)})
  }
  if (path==='/api/pictures') {
    check((by.power ?? 'all')==='all',403,'This key can only report changed sources.')
    check(!agent || !read && !json(req),403,'The agent key can only add pictures.')
    if (read) return Response.json({pictures:await pictures(db)})
    // A picture arrives as it is. JSON names one to remove, which changes public pages.
    if (!json(req)) return Response.json({path:await savePicture(db,await received(req,largest),by)})
    check(by.role==='reviewer',403,'Only a reviewer can remove a picture.')
    await removePicture(db,(await payload(req)).remove)
    return Response.json({pictures:await pictures(db)})
  }
  const days = checkDays(env.REVIEW_DAYS)
  if (read) {
    const article = url.searchParams.get('history')
    const behind = url.searchParams.get('behind')
    const period = url.searchParams.get('report')
    if (period) return Response.json({report:await report(db,Number(period))})
    const version = url.searchParams.get('version')
    if (article && version) return Response.json({text:await publishedText(db,article,Number(version))})
    // What changed in the original of one behind translation, from the list the agent tool returns.
    if (behind) return Response.json({behind:(await behindTranslations(db,days,langs)).find(item=>item.translation?.id===behind) ?? null})
    // A site with several languages also learns which ones it is configured for, offered to readers yet or not.
    return Response.json(article ? {history:await history(db,article)} :
      {site:await branding(db,env),articles:await drafts(db,days,langs),...(langs.length>1 ? {languages:langs} : {})})
  }
  const data = await payload(req)
  // Without NOTICE_URL there is no `tell`, and nothing is looked up for it. The answer does not wait for the message.
  const tell = env.NOTICE_URL && (find => {
    const sent = notice(env,publicOrigin+'/studio',langs[0],find)
    return ctx ? ctx.waitUntil(sent) : sent
  })
  if (agent) return rpc(db,data,publicOrigin,by,days,langs,tell)
  check(by.role==='reviewer' || data.action==='save' || data.action==='check',403,'Only a reviewer can publish, unpublish, send back or delete a draft or change branding.')
  if (data.action==='branding') return Response.json({site:await saveBranding(db,env,data.site)})
  if (data.action==='delete') {
    await discard(db,data)
    return Response.json({deleted:data.id})
  }
  if (data.action==='sendBack') {
    return Response.json({article:await sendBack(db,data,{...by,...evidence(data.reason)},days,langs)})
  }
  if (data.action==='check' || data.action==='match') {
    const actor = {...by,...evidence(data.reason,data.sources)}
    return Response.json({article:data.action==='check' ? await recordCheck(db,data.id,actor,days,langs,data.lang,data.relies) :
      await matchOriginal(db,data,actor,days,langs)})
  }
  const article = await mutate(db,data,by,days,langs)
  if (tell && data.action==='save' && by.role!=='reviewer') await tell(async ()=>await firstDraft(db,article) && {draft:article})
  return Response.json({article})
}

export default {
  // access comes from the Google and OAuth entry: {mcp,person,role,agent,owner,power}. Without it the keys decide.
  async fetch(req,env,access,ctx) {
    let res
    try { res = await route(req,env,access,ctx) }
    catch (e) {
      if (!(e instanceof Problem)) failed(e)
      else if (e.status>=500) console.error(e.message)
      res = e instanceof Problem ? Response.json({error:e.message,...(e.code && {code:e.code})},{status:e.status}) :
        Response.json({error:'Service temporarily unavailable.'},{status:500})
    }
    const out = new Response(req.method==='HEAD' ? null : res.body,res)
    // An address of a picture never gets other content, but a removed one has to disappear.
    const media = new URL(req.url).pathname.startsWith('/media/') && res.ok
    out.headers.set('Cache-Control',media ? 'public, max-age=3600' : 'no-store')
    out.headers.set('X-Content-Type-Options','nosniff')
    if (/^\/(studio|api|mcp)\b/.test(new URL(req.url).pathname)) out.headers.set('X-Robots-Tag','noindex')
    if (res.status===405) out.headers.set('Allow','POST')
    return out
  }
}

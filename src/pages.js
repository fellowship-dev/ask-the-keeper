import {escape as e, excerpt, directory, flow, followLanguage, localLink, articlePath, languageBase} from '../public/format.js'
import {strings, text as words} from '../public/strings.js'

import {rank} from '../public/search.js'
import {readerHeader} from '../public/header.js'
import {articleHTML} from '../public/article.js'

// Every language a page can be read in, itself included, then the default for a reader of any other language.
// A guide passes its alternates. The home page has one per language. A page in one language lists nothing.
function versions(site,self,alternates) {
  const {languages=[],locale} = site
  const list = languages.map(code=>[code,code===locale ? self : alternates ? alternates[code] : languageBase(code,site.default)+'/'])
    .filter(([,href])=>href)
  const fallback = list.find(([code])=>code===site.default)
  return list.length<2 ? [] : fallback ? [...list,['x-default',fallback[1]]] : list
}

// One sitemap for every language: `translated` pairs each other language's site with its published articles.
export function discovery(path,origin,articles,site={},translated=[]) {
  if (path==='/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n',
    {headers:{'Content-Type':'text/plain; charset=utf-8'}})
  const entry = (site,href,alternates,updated)=>'<url><loc>'+e(origin+href)+'</loc>'+
    (updated===undefined ? '' : '<lastmod>'+new Date(updated).toISOString()+'</lastmod>')+
    versions(site,href,alternates).map(([code,to])=>'<xhtml:link rel="alternate" hreflang="'+code+'" href="'+e(origin+to)+'"/>').join('')+'</url>'
  const links = [[site,articles],...translated].map(([site,articles])=>entry(site,(site.base ?? '')+'/')+
    articles.map(a=>entry(site,articlePath(a.slug,site.base),a.alternates ?? {},a.updated)).join('')).join('')
  return new Response('<?xml version="1.0" encoding="UTF-8"?>'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'+(translated.length?' xmlns:xhtml="http://www.w3.org/1999/xhtml"':'')+'>'+links+'</urlset>',
    {headers:{'Content-Type':'application/xml; charset=utf-8'}})
}

// Plain copies for agents: the published article as Markdown and an index of them.
export function agentText(path,origin,site,articles) {
  const text = (body,status=200,extra={}) => new Response(body,{status,headers:{'Content-Type':'text/markdown; charset=utf-8',...extra}})
  const line = value => String(value ?? '').replace(/\s+/g,' ').trim()
  const base = site.base ?? ''
  if (path===base+'/llms.txt') {
    const groups = new Map()
    for (const a of articles) {
      const key = [a.product,a.category || words(site.locale).general].filter(Boolean).map(line).join(' · ')
      groups.set(key,[...(groups.get(key) || []),a])
    }
    const lines = ['# '+line(site.name),...(line(site.description) ? ['','> '+line(site.description)] : [])]
    for (const [name,list] of groups) {
      lines.push('','## '+name,'',...list.map(a=>'- ['+line(a.title)+']('+origin+articlePath(a.slug,base)+'.md)'))
    }
    const others = (site.languages ?? []).filter(code=>code!==site.locale)
    if (others.length) lines.push('','## '+words(site.locale).languages,'',...others.map(code=>
      '- ['+strings[code].language+']('+origin+languageBase(code,site.default)+'/llms.txt)'))
    return text(lines.join('\n')+'\n')
  }
  const guide = articles.find(a=>articlePath(a.slug,base)+'.md'===path)
  if (!guide) return text('# 404\n',404)
  const body = followLanguage(guide,articles,site,origin).replace(localLink,(_,href)=>']('+origin+href+')').split(/\r?\n/).map(raw => {
    const steps = flow(raw.trim())
    return steps ? steps.caption+'\n\n'+steps.list.map((step,i)=>(i+1)+'. '+step.trim()).join('\n') : raw
  }).join('\n')
  return text('# '+line(guide.title)+'\n\n'+body.trim()+'\n',200,
    {Link:'<'+origin+articlePath(guide.slug,base)+'>; rel="canonical"','Content-Language':site.locale,
      'Last-Modified':new Date(guide.updated).toUTCString()})
}

export async function page(assets,url,site,articles,signals) {
  const t = words(site.locale)
  const base = site.base ?? ''
  const home = url.pathname===base+'/'
  const guide = articles.find(a=>articlePath(a.slug,base)===url.pathname)
  const missing = !home && !guide
  const name = t.helpCenter
  const title = (guide?.title || (missing?'404':name))+' · '+site.name
  const description = guide ? excerpt(guide.body,160) : site.description
  const content = home ? directory(rank(articles,"",signals,site.locale),site) : articleHTML(guide,articles,site,url.origin)
  const template = await assets.fetch(new Request(new URL('/index.html',url)))
  if (!template.ok) return template
  const tags = '<title>'+e(title)+'</title><meta name="description" content="'+e(description)+'">'+
    (missing ? '<meta name="robots" content="noindex">' : '<link rel="canonical" href="'+e(url.href)+'">')+
    (guide ? '<link rel="alternate" type="text/markdown" href="'+e(url.origin+url.pathname)+'.md">' : '')+
    (missing ? [] : versions(site,url.pathname,guide && (guide.alternates ?? {}))).map(([code,href])=>
      '<link rel="alternate" hreflang="'+code+'" href="'+e(url.origin+href)+'">').join('')+
    '<meta property="og:title" content="'+e(title)+'"><meta property="og:description" content="'+e(description)+'">'
  const slots = {
    locale:e(site.locale),
    metadata:tags+(site.favicon?'<link rel="icon" href="'+e(site.favicon)+'">':''),
    header:readerHeader(site,home,guide?.alternates),
    noscript:t.noScript,
    content,
    credit:site.attribution===false?'':'<a href="https://github.com/fellowship-dev/ask-the-keeper">'+t.credit+'Ask the Keeper</a>'
  }
  const html = (await template.text()).replace(/{{(\w+)}}/g, (_,key) => {
    if (!Object.hasOwn(slots,key)) throw new Error('Unknown page slot '+key)
    return slots[key]
  })
  const headers = new Headers(template.headers)
  for (const key of ['etag','x-robots-tag','content-length','content-encoding','last-modified']) headers.delete(key)
  return new Response(html,{status:missing?404:200,headers})
}

import {escape as e, directory} from '../public/format.js'

import {rank} from '../public/search.js'
import {readerHeader} from '../public/header.js'
import {articleHTML} from '../public/article.js'

export function discovery(path,origin,articles) {
  if (path==='/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n',
    {headers:{'Content-Type':'text/plain; charset=utf-8'}})
  const links = articles.map(a=>'<url><loc>'+e(origin+'/a/'+a.slug)+'</loc><lastmod>'+
    new Date(a.updated).toISOString()+'</lastmod></url>').join('')
  return new Response('<?xml version="1.0" encoding="UTF-8"?>'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+e(origin)+'/</loc></url>'+links+'</urlset>',
    {headers:{'Content-Type':'application/xml; charset=utf-8'}})
}

// Plain copies for agents: the published article as Markdown and an index of them.
export function agentText(path,origin,site,articles) {
  const text = (body,status=200,extra={}) => new Response(body,{status,headers:{'Content-Type':'text/markdown; charset=utf-8',...extra}})
  const absolute = body => body.replace(/\]\((\/(?![\/\\])[^\s)\\]*)\)/g,(_,href)=>']('+origin+href+')')
  if (path==='/llms.txt') {
    const groups = new Map()
    for (const a of articles) {
      const key = [a.product,a.category].filter(Boolean).join(' · ') || (site.locale==='es'?'Guías':'Guides')
      groups.set(key,[...(groups.get(key) || []),a])
    }
    const lines = ['# '+site.name,...(site.description ? ['','> '+site.description] : [])]
    for (const [name,list] of groups) {
      lines.push('','## '+name,'',...list.map(a=>'- ['+a.title+']('+origin+'/a/'+a.slug+'.md)'))
    }
    return text(lines.join('\n')+'\n')
  }
  const guide = articles.find(a=>'/a/'+a.slug+'.md'===path)
  if (!guide) return text('# 404\n',404)
  const body = absolute(guide.body).split(/\r?\n/).map(raw => {
    const line = raw.trim()
    if (!line.startsWith('!flow ')) return raw
    const [caption,...steps] = line.slice(6).split(' | ')
    return caption+'\n\n'+steps.map((step,i)=>(i+1)+'. '+step.trim()).join('\n')
  }).join('\n')
  return text('# '+guide.title+'\n\n'+body.trim()+'\n',200,
    {Link:'<'+origin+'/a/'+guide.slug+'>; rel="canonical"','Last-Modified':new Date(guide.updated).toUTCString()})
}

export async function page(assets,url,site,articles,signals) {
  const es = site.locale==='es'
  const home = url.pathname==='/'
  const guide = articles.find(a=>'/a/'+a.slug===url.pathname)
  const missing = !home && !guide
  const name = es?'Centro de ayuda':'Help center'
  const title = (guide?.title || (missing?'404':name))+' · '+site.name
  const description = guide ? guide.body.split('\n')[0].replace(/[*#`]/g,'').slice(0,160) : site.description
  const content = home ? directory(rank(articles,"",signals),es) : articleHTML(guide,articles,es)
  const template = await assets.fetch(new Request(new URL('/index.html',url)))
  if (!template.ok) return template
  const tags = '<title>'+e(title)+'</title><meta name="description" content="'+e(description)+'">'+
    (missing ? '<meta name="robots" content="noindex">' : '<link rel="canonical" href="'+e(url.href)+'">')+
    (guide ? '<link rel="alternate" type="text/markdown" href="'+e(url.origin+url.pathname)+'.md">' : '')+
    '<meta property="og:title" content="'+e(title)+'"><meta property="og:description" content="'+e(description)+'">'
  const slots = {
    locale:e(site.locale),
    metadata:tags+(site.favicon?'<link rel="icon" href="'+e(site.favicon)+'">':''),
    header:readerHeader(site,home),
    content,
    credit:site.attribution===false?'':'<a href="https://github.com/fellowship-dev/ask-the-keeper">'+(es?'Creado con ':'Powered by ')+'Ask the Keeper</a>'
  }
  const html = (await template.text()).replace(/{{(\w+)}}/g, (_,key) => {
    if (!Object.hasOwn(slots,key)) throw new Error('Unknown page slot '+key)
    return slots[key]
  })
  const headers = new Headers(template.headers)
  for (const key of ['etag','x-robots-tag','content-length','content-encoding','last-modified']) headers.delete(key)
  return new Response(html,{status:missing?404:200,headers})
}

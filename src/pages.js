import {escape as e, markup, directory, productPath} from '../public/format.js'

export function discovery(path,origin,articles) {
  if (path==='/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n',
    {headers:{'Content-Type':'text/plain; charset=utf-8'}})
  const links = articles.map(a=>'<url><loc>'+e(origin+'/a/'+a.slug)+'</loc><lastmod>'+
    new Date(a.updated).toISOString()+'</lastmod></url>').join('')
  return new Response('<?xml version="1.0" encoding="UTF-8"?>'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+e(origin)+'/</loc></url>'+links+'</urlset>',
    {headers:{'Content-Type':'application/xml; charset=utf-8'}})
}

export async function page(assets,url,site,articles) {
  const es = site.locale==='es'
  const home = url.pathname==='/'
  const guide = articles.find(a=>'/a/'+a.slug===url.pathname)
  const missing = !home && !guide
  const name = es?'Centro de ayuda':'Help center'
  const title = (guide?.title || (missing?'404':name))+' · '+site.name
  const description = guide ? guide.body.split('\n')[0].replace(/[*#`]/g,'').slice(0,160) : site.description
  const content = home ? directory(articles,es) :
    '<a class="back" href="/">← '+name+'</a>'+(guide ?
      (guide.product?'<a class="back" href="/'+e(productPath(guide.product))+'">'+e(guide.product)+'</a>':'')+
      '<article><h1>'+e(guide.title)+'</h1><div class="prose">'+markup(guide.body)+'</div></article>' :
      '<h1>'+(es?'Guía no disponible':'Guide unavailable')+'</h1>')
  const template = await assets.fetch(new Request(new URL('/index.html',url)))
  if (!template.ok) return template
  const tags = '<title>'+e(title)+'</title><meta name="description" content="'+e(description)+'">'+
    (missing ? '<meta name="robots" content="noindex">' : '<link rel="canonical" href="'+e(url.href)+'">')+
    '<meta property="og:title" content="'+e(title)+'"><meta property="og:description" content="'+e(description)+'">'
  let shell = await template.text()
  if (site.logo) shell = shell.replace('<body>', site.wordmark?'<body class="branded wordmark">':'<body class="branded">')
    .replace(/<svg viewBox="0 0 40 40".*?<\/svg>/,()=>'<img class="logo" src="'+e(site.logo)+'" alt="">')
    .replace(/<svg class="coast"[\s\S]*?<\/svg>/,'')
  const html = shell
    .replace('<!--support-->',()=>site.support?'<a class="contact" href="'+e(site.support)+'">'+(es?'Contactar a soporte':'Contact support')+' ↗</a>':'')
    .replace('<!--credit-->',site.attribution===false?'':'<a href="https://github.com/fellowship-dev/fellowship-help">'+(es?'Creado con ':'Powered by ')+'Ask the Keeper</a>')
    .replace('</head>',()=>site.favicon?'<link rel="icon" href="'+e(site.favicon)+'"></head>':'</head>')
    .replace('<html lang="en">','<html lang="'+site.locale+'">')
    .replace('<title>Help center</title>',()=>tags)
    .replace('<span id="name"></span>',()=>'<span id="name">'+e(site.name)+'</span>')
    .replace('<span id="label"></span>','<span id="label">'+name+'</span>')
    .replace('<div id="hero" hidden>',home?'<div id="hero">':'<div id="hero" hidden>')
    .replace('<h1 id="question"></h1>',home?'<h1 id="question">'+(es?'¿En qué te ayudamos?':'How can we help?')+'</h1>':'<h1 id="question"></h1>')
    .replace('<p id="description"></p>',()=>'<p id="description">'+e(site.description)+'</p>')
    .replace('<div id="content"></div>',()=>'<div id="content">'+content+'</div>')
  const headers = new Headers(template.headers)
  for (const key of ['etag','x-robots-tag','content-length','content-encoding','last-modified']) headers.delete(key)
  return new Response(html,{status:missing?404:200,headers})
}

import {escape as e, markup, productPath, topicPath} from './format.js'

// The same document works as a direct link and after opening a search result.
// Voting and clipboard controls are added only when the browser can handle them.
export function articleHTML(item, items, spanish) {
  const t = (en, es) => spanish ? es : en
  const crumbs = ['<a class="back" href="/">'+t('← All guides','← Todas las guías')+'</a>']
  if (item?.product) crumbs.push('<a href="/'+e(productPath(item.product))+'">'+e(item.product)+'</a>')
  if (item?.category) {
    const scope = item.product || (items.some(a=>a.product) ? '' : undefined)
    crumbs.push('<a href="/'+e(topicPath(item.category,scope))+'">'+e(item.category)+'</a>')
  }
  const trail = '<div class="crumbs">'+crumbs.map((crumb,i)=>i ? '<span><span aria-hidden="true">›</span>'+crumb+'</span>' : crumb).join('')+'</div>'
  if (!item) return trail+'<h1>'+t('Guide unavailable','Guía no disponible')+'</h1><p>'+
    t('Try searching for the topic above.','Busca el tema en el buscador.')+'</p>'

  const links = []
  const prose = '<div class="prose">'+markup(item.body,item.sectionIds,(id,labelHTML)=>{
    links.push('<a href="#'+id+'">'+labelHTML+'</a>')
  })+'</div>'
  const label = t('On this page','En esta guía')
  const mobile = links.length ? '<details><summary>'+label+'</summary>'+links.join('')+'</details>' : ''
  const outline = links.length ? '<div class="outline"><h2>'+label+'</h2>'+links.join('')+'</div>' : ''
  const related = items.filter(a => (a.product || '') === (item.product || '') &&
    a.category === item.category && a.slug !== item.slug).slice(0,4)
  const more = related.length ? '<h2>'+t('Related guides','Guías relacionadas')+'</h2>'+
    related.map(a=>'<a class="entry" href="/a/'+e(encodeURIComponent(a.slug))+'">'+e(a.title)+'</a>').join('') : ''
  const aside = outline || more ? '<aside class="related">'+outline+more+'</aside>' : ''
  const date = new Date(item.updated).toLocaleDateString(spanish?'es':'en', {dateStyle:'medium',timeZone:'UTC'})
  const tools = '<div class="tools"><small>'+t('Updated ','Actualizado el ')+e(date)+'</small></div>'
  return trail+'<div class="columns"><article>'+tools+'<h1>'+e(item.title)+'</h1>'+
    (links.length > 1 ? mobile+prose : prose+mobile)+'</article>'+aside+'</div>'
}

import {escape as e, followLanguage, markup, productPath, topicPath, articlePath} from './format.js'
import {text} from './strings.js'

// The same document works as a direct link and after opening a search result.
// Voting and clipboard controls are added only when the browser can handle them.
export function articleHTML(item, items, site, origin) {
  const t = text(site.locale)
  const home = (site.base ?? '')+'/'
  const crumbs = ['<a class="back" href="'+home+'">'+t.back+'</a>']
  if (item?.product) crumbs.push('<a href="'+home+e(productPath(item.product))+'">'+e(item.product)+'</a>')
  if (item?.category) {
    const scope = item.product || (items.some(a=>a.product) ? '' : undefined)
    crumbs.push('<a href="'+home+e(topicPath(item.category,scope))+'">'+e(item.category)+'</a>')
  }
  const trail = '<div class="crumbs">'+crumbs.map((crumb,i)=>i ? '<span><span aria-hidden="true">›</span>'+crumb+'</span>' : crumb).join('')+'</div>'
  if (!item) return trail+'<h1>'+t.unavailable+'</h1><p>'+
    t.trySearch+'</p>'

  const links = []
  const prose = '<div class="prose">'+markup(followLanguage(item,items,site,origin),item.sectionIds,(id,labelHTML)=>{
    links.push('<a href="#'+id+'">'+labelHTML+'</a>')
  })+'</div>'
  const label = t.onThisPage
  const mobile = links.length ? '<details><summary>'+label+'</summary>'+links.join('')+'</details>' : ''
  const outline = links.length ? '<div class="outline"><h2>'+label+'</h2>'+links.join('')+'</div>' : ''
  const related = items.filter(a => (a.product || '') === (item.product || '') &&
    a.category === item.category && a.slug !== item.slug).slice(0,4)
  const more = related.length ? '<h2>'+t.related+'</h2>'+
    related.map(a=>'<a class="entry" href="'+e(articlePath(a.slug,site.base))+'">'+e(a.title)+'</a>').join('') : ''
  const aside = outline || more ? '<aside class="related">'+outline+more+'</aside>' : ''
  const date = new Date(item.updated).toLocaleDateString(site.locale, {dateStyle:'medium',timeZone:'UTC'})
  const tools = '<div class="tools"><small>'+t.updated+e(date)+'</small></div>'
  return trail+'<div class="columns"><article>'+tools+'<h1>'+e(item.title)+'</h1>'+
    (links.length > 1 ? mobile+prose : prose+mobile)+'</article>'+aside+'</div>'
}

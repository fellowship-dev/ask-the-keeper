import {installMock} from '../flowchad/.flowchad/skills/flow-mock/runtime/mock.js'

const {catalog, path, query} = window.fixture
const mock = installMock({
  scenarios:{usual(){}}, data:()=>catalog.site.name, onPage:()=>true,
  requests:{'/api/public':catalog, '/api/events':{}},
  regions:{find:{
    'find.home':s=>s.sees('search') && !document.querySelector('#query').value && !s.sees('article'),
    'find.results':s=>s.sees('#results .entry'),
    'find.miss':s=>s.sees('#results button') && !s.sees('#results .entry'),
    'find.guide':s=>s.sees('article h1')
  }}
})

// The sandbox has no origin or writable address bar. Only the reader
// bundle gets these substitutes. All URLs stay inside the sample.
window.route = new URL(path,'https://cove.invalid')
window.stack = {
  replaceState(state,title,url) {
    this.state = state
    if (url) window.route = new URL(url,window.route)
  },
  pushState(...args){ this.replaceState(...args) }
}
document.addEventListener('click', e=>{
  const link = e.target.closest('a')
  if (!link || e.defaultPrevented) return
  e.preventDefault()
  const href = link.getAttribute('href')
  if (href?.startsWith('#section-')) document.getElementById(href.slice(1))?.scrollIntoView()
  else if (/^(\/|\/#product-|\/#topic-|\/a\/|#topic-)/.test(href)) parent.postMessage({path:href},'*')
})
mock.gallery({render(){
  import('../../public/reader.js').then(()=>{
    if (!query) return
    const field = document.querySelector('#query')
    const set = ()=>{
      if (document.querySelector('search').hidden) return requestAnimationFrame(set)
      field.value = query
      field.dispatchEvent(new Event('input',{bubbles:true}))
    }
    set()
  })
}})
if (!window.name) window.mount({story:'usual'})

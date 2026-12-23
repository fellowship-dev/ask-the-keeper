import {readerHeader, isWordmark} from './header.js'
import {text} from './strings.js'

// Render the reader's own header in an inert, style-isolated surface.
export function previewReader(anchor, images, brand) {
  let host = document.getElementById('readerPreview')
  if (!host) {
    host = document.createElement('div')
    host.id = 'readerPreview'
    host.inert = true
    anchor.after(host)
    const root = host.attachShadow({mode:'open'})
    for (const file of ['system','reader']) {
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = '/'+file+'.css'
      root.append(css)
    }
    root.append(document.createElement('div'))
  }
  const field = id => document.getElementById(id)
  const canvas = field('newlogo')
  const changed = images.logo && images.logo !== brand.logo
  const site = {
    locale:brand.locale, name:field('brandName').value,
    description:field('description').value, support:field('support').value ? '/' : '',
    coast:field('coast').checked, logo:changed ? '/mark.svg' : images.logo,
    wordmark:changed ? isWordmark(canvas.width,canvas.height) : !!images.logo && brand.wordmark
  }
  const root = host.shadowRoot.lastElementChild
  host.style.setProperty('--accent',field('accent').value)
  root.innerHTML = readerHeader(site)
  if (changed) {
    const image = document.createElement('canvas')
    image.width = canvas.width
    image.height = canvas.height
    image.className = 'logo'
    image.getContext('2d').drawImage(canvas,0,0)
    root.querySelector('.logo').replaceWith(image)
  }
  root.querySelector('search').hidden = false
  root.querySelector('input').placeholder = text(site.locale).searchGuides
}

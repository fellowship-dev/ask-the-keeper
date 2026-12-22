// Render the same small, inert Markdown subset in previews and published answers.
function inline(parent, line) {
  const pattern = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/(?!\/)[^\s)]*)\)/gi
  let offset = 0
  for (const match of line.matchAll(pattern)) {
    parent.append(line.slice(offset, match.index))
    const [, bold, code, label, href] = match
    const el = document.createElement(bold ? 'strong' : code ? 'code' : 'a')
    if (href) {
      el.setAttribute('href', href)
      el.rel = 'noreferrer'
    }
    el.textContent = bold || code || label
    parent.append(el)
    offset = match.index + match[0].length
  }
  parent.append(line.slice(offset))
}

export function render(container, body) {
  container.replaceChildren()
  let group
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) { group = null; continue }
    const tag = /^## /.test(line) ? 'h2' : /^[-*] /.test(line) ? 'ul' : 'p'
    if (group?.localName !== tag || tag === 'h2') {
      group = document.createElement(tag)
      container.append(group)
    }
    if (tag === 'ul') {
      const item = document.createElement('li')
      inline(item, line.slice(2))
      group.append(item)
    } else {
      if (group.childNodes.length) group.append(document.createElement('br'))
      inline(group, tag === 'h2' ? line.slice(3) : line)
    }
  }
}

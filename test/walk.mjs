import {editor as editorOf, guides, seedFerry} from '../scripts/demo.mjs'
import {capture as screenshot} from '../scripts/capture.mjs'
import {strings} from '../public/strings.js'
import {copy} from '../public/copy.js'
// Run against an isolated Wrangler local database. The guides remain available for visual review.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8787')
assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
const token = process.env.EDITOR_TOKEN
assert(token, 'EDITOR_TOKEN is required')
await mkdir('test-results', {recursive:true})

await seedFerry(base, token)

const capture = (page,name)=>screenshot(page,'test-results/'+name+'.jpg')

// A slow file must not close contents that a reader has already opened.
async function openWhile(page, held, slug) {
  const {promise: ready, resolve: release} = Promise.withResolvers()
  const pause = async route => {
    await ready
    await route.continue()
  }
  await page.route(held,pause)
  await Promise.all([page.waitForRequest(held),page.goto('/a/'+slug,{waitUntil:'commit'})])
  await page.locator('article summary').click()
  const article = await page.locator('article').elementHandle()
  release()
  await page.locator('.vote').waitFor()
  assert(await page.locator('article details').evaluate(node => node.open), 'The contents of '+slug+' stay open when '+held+' arrives late')
  assert(await article.evaluate(node => node === document.querySelector('article')))
  await page.unroute(held,pause)
}

async function guideWhileCatalogLoads(page) {
  await openWhile(page,'**/reader.js','change-sailing')
  // The browser writes quotes and apostrophes back differently from the markup the Worker sent.
  const manage = editorOf(base,token)
  const slug = 'whats-on-board'
  const {article:draft} = await manage({action:'save',article:{slug,category:'On board',title:"What's on board?",
    body:'Every ferry has a "quiet" deck.\n\n## Where\'s the café?\n\nOn the upper deck.',keywords:''}})
  const {article:live} = await manage({action:'publish',id:draft.id,version:draft.version})
  await openWhile(page,'**/api/public',slug)
  await manage({action:'unpublish',id:live.id,version:live.version})

  const url = '**/api/public'
  const {promise: ready, resolve: release} = Promise.withResolvers()
  const pause = async route => {
    await ready
    await route.continue()
  }
  await page.route(url,pause)
  await Promise.all([page.waitForRequest(url),page.goto('/a/change-sailing')])
  const article = await page.locator('article').elementHandle()
  const summary = page.locator('article summary')
  const link = page.locator('article details a').first()
  await summary.click()
  await link.focus()
  release()
  await page.locator('.vote').waitFor()
  assert(await page.locator('article details').evaluate(node => node.open), 'The contents stay open when the catalog arrives')
  assert(await article.evaluate(node => node === document.querySelector('article')))
  assert(await link.evaluate(node => node === document.activeElement))
  await link.click()
  await page.waitForURL('**#section-1')
  await page.unroute(url,pause)

  const title = 'How do I move my sailing to another day?'
  await page.route(url, async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.articles.find(guide => guide.slug === 'change-sailing').title = title
    await route.fulfill({response,json})
  })
  await page.goto('/a/change-sailing')
  await page.locator('article h1',{hasText:title}).waitFor()
  console.log('mobile: a delayed script or catalog preserves open contents, guide and focus, and a changed guide is redrawn')
}

async function reader(page, device) {
  await page.goto('/')
  await page.locator('.group').first().waitFor()
  await capture(page, device+'-home')
  for (const path of ['/llms.txt','/a/'+guides[0].slug+'.md']) {
    const copy = await page.request.get(path)
    assert.equal(copy.headers()['content-type'],'text/markdown; charset=utf-8')
    assert((await copy.text()).includes(guides[0].title),path)
  }
  const input = page.locator('#query')
  const events = []
  page.on('request', req=>{
    if (req.url().endsWith('/api/events')) events.push(req.postDataJSON())
  })
  await input.fill('zzzzzzzzz')
  const miss = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss')
  await input.press('Enter')
  await miss
  // The topics stay in view under a search that finds nothing.
  await page.locator('#content .group').first().waitFor()
  await capture(page, device+'-no-match')
  await page.locator('#results button').click()
  assert.equal(await input.inputValue(),'')
  // Opening one of those topics' guides counts the search at once.
  await input.fill('yyyyyyyyy')
  const left = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss',{timeout:1200})
  await Promise.all([left,page.locator('#content .entry').first().click()])
  await page.waitForURL('**/a/*')
  await page.goto('/')
  // The shortcut below works once the search has its guides.
  await input.waitFor()
  if (device === 'desktop') {
    await input.blur()
    await page.keyboard.press('/')
    assert(await input.evaluate(el => el === document.activeElement))
  }
  // No guide says "allowed". The closest one is offered, counted as a miss, and Enter does not open it.
  await input.fill('Is my dog allowed on the deck?')
  const partial = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss')
  await input.press('Enter')
  await partial
  assert.equal(await page.locator('#results a').first().getAttribute('href'),'/a/pets')
  assert.equal(await page.locator('#status').innerText(),strings.en.closest)
  assert.equal(new URL(page.url()).pathname,'/')
  assert(await page.locator('#content').isHidden())
  await capture(page, device+'-closest')
  await input.press('Escape')
  // One word of a title is enough for the page, which calls it a guess. A ticket form is offered nothing.
  const single = 'Any luggage room for my bicycle?'
  await input.fill(single)
  const guess = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss')
  await input.press('Enter')
  await guess
  assert.deepEqual(await page.locator('#results a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),['/a/bikes'])
  assert.equal(await page.locator('#status').innerText(),strings.en.closest)
  assert.equal(new URL(page.url()).pathname,'/')
  // The topics stay in view below a guess.
  await page.locator('#content .group').first().waitFor()
  await capture(page, device+'-closest-one-word')
  assert.deepEqual(await (await page.request.post('/api/suggest',{data:{query:single}})).json(),{articles:[]})
  await input.press('Escape')
  // A word found only in one guide's text is a close guide in the reader.
  await input.fill('leash')
  assert.equal(await page.locator('#status').innerText(),strings.en.closest)
  assert.deepEqual(await page.locator('#results a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),['/a/pets'])
  const bodyMatch = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss')
  await input.press('Enter')
  await bodyMatch
  assert.equal(new URL(page.url()).pathname,'/')
  assert.deepEqual(await (await page.request.post('/api/suggest',{data:{query:'leash'}})).json(),{articles:[]})
  await input.press('Escape')
  await input.fill('sailng')
  const first = page.locator('#results a').first()
  await first.waitFor()
  assert.equal(await first.getAttribute('href'),'/a/change-sailing')
  await capture(page, device+'-suggestions')
  if (device === 'mobile') {
    await first.filter({hasText:'How do I change my sailing?'}).screenshot({path:'test-results/result.png'})
    await first.tap()
  } else {
    await input.press('ArrowDown')
    assert(await first.evaluate(el => el === document.activeElement))
    await page.keyboard.press('Enter')
  }
  await page.waitForURL('**/a/change-sailing')
  await page.locator('article h1').waitFor()
  assert.equal(await page.locator('article h1').innerText(),guides[0].title)
  await capture(page, device+'-article')
  await page.locator('.tools button').click()
  await page.waitForFunction(() => navigator.clipboard.readText().then(text => text === location.href))
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/events') && r.request().postDataJSON().event==='yes'),
    page.locator('.vote button').first().click()
  ])
  assert(response.ok())
  assert.equal('query' in response.request().postDataJSON(),false)
  await page.locator('.vote button').first().waitFor({state:'detached'})
  assert.equal(events.filter(e=>e.event==='miss').length,5)
  assert.equal(events.filter(e=>e.event==='search').length,1)
  assert.equal(events.filter(e=>e.event==='first_open').length,1)
  assert.doesNotMatch(JSON.stringify(events), /sailng|zzzzzzzzz|yyyyyyyyy|allowed|luggage|bicycle|leash/)
  assert.deepEqual(await page.context().cookies(),[])
  await page.goBack()
  await first.waitFor()
  assert.equal(await input.inputValue(),'sailng')
  await input.press('Escape')
  await page.locator('.group').first().waitFor()
  await page.locator('a[href="/a/change-sailing"]').click()
  await page.locator('article h1').waitFor()
  await page.reload()
  await page.locator('.prose h2').waitFor()
  if (device==='mobile') await page.locator('article summary').click()
  await page.locator(device==='mobile'?'details a':'.outline a').first().click()
  await page.waitForURL('**#section-1')
  await page.locator('.tools button').click()
  await page.waitForFunction(() => navigator.clipboard.readText().then(text => text === location.href))
  await page.locator('.crumbs a').last().click()
  await page.locator('.topics a[href^="/#topic-"][aria-current]').waitFor()
  assert.equal(await page.locator('.group').count(),1)
  await page.locator('.topics a').first().click()
  await page.locator('.group').nth(2).waitFor()
  await searchHistory(page, device)
}

// Back and Forward show the search or the guide of that moment, never another one.
async function searchHistory(page, device) {
  const input = page.locator('#query'), first = page.locator('#results a').first()
  const shows = query => page.waitForFunction(query => document.querySelector('#query').value === query, query)
  await page.goto('/')
  await input.fill('change my sailing')
  await first.click()
  await page.waitForURL('**/a/change-sailing')
  // A reload keeps the browser history and forgets the searches.
  await page.reload()
  await input.fill('bicycle')
  await first.click()
  await page.waitForURL('**/a/bikes')
  await page.goBack()
  await page.waitForURL('**/a/change-sailing')
  await shows('bicycle')
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/')
  await page.locator('#content .group').first().waitFor()
  assert.equal(await input.inputValue(),'')
  // A guide opened from a search on that same guide.
  await page.goto('/a/bikes')
  await input.fill('bicycle')
  await first.click()
  await shows('')
  await page.goBack()
  await shows('bicycle')
  await page.goForward()
  await page.locator('article h1').waitFor()
  assert.equal(await input.inputValue(),'')
  // A section link in the guide below a search with no match moves to the section and keeps the search. The guide counts as opened once.
  const views = []
  page.on('request', req=>{
    if (req.url().endsWith('/api/events') && req.postDataJSON().event==='view') views.push(req.postDataJSON())
  })
  await page.goto('/a/change-sailing')
  await input.fill('zzzzzzzzz')
  await page.locator('#results button').waitFor()
  if (device==='mobile') await page.locator('article summary').click()
  await page.locator(device==='mobile'?'details a':'.outline a').first().click()
  await page.waitForURL('**#section-1')
  await page.waitForFunction(() => {
    const {top} = document.querySelector('#section-1').getBoundingClientRect()
    return top >= 0 && top < innerHeight
  })
  // Time for a rebuilt guide to show up.
  await page.waitForTimeout(200)
  assert.equal(await input.inputValue(),'zzzzzzzzz')
  assert.equal(views.length,1)
}

async function rejectsPictures(editor, selector, message, picture) {
  const png = Buffer.from(picture,'base64')
  // Both files contain a decodable PNG. Only the declared type or the size should keep it out.
  const files = [
    {name:'ticket.gif',mimeType:'image/gif',buffer:png},
    {name:'ticket.png',mimeType:'image/png',buffer:Buffer.concat([png],5000001)}
  ]
  const input = editor.locator(selector)
  for (const file of files) {
    await input.setInputFiles(file)
    await editor.waitForFunction(selector => !document.querySelector(selector).value,selector,{timeout:3000})
    assert.equal(await editor.locator(message).innerText(),'Select a PNG, JPEG or WebP up to 5 MB.',selector+' '+file.name)
  }
}

async function studio(editor, visitor, device) {
  await editor.goto('/studio')
  await editor.locator('#login p',{hasText:'Studio does not store this key.'}).waitFor()
  await capture(editor,device+'-key')
  await editor.locator('#key').fill(token)
  await editor.locator('#login button[data-t=enter]').click()
  await editor.locator('#workspace').waitFor()
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#new').click()
  const title = device === 'mobile' ? 'Can I board with a mobile ticket?' : 'How do I print my ticket?'
  const answer = device === 'mobile' ? 'Yes. Show the **QR code** on your screen at the gate.' :
    'Open **My trips** and select your crossing.\n\n## Print a copy\n- Select **Download ticket**.\n- Open the PDF and select **Print**.'
  await editor.locator('#title').fill(title)
  await editor.locator('#body').fill(answer)
  await editor.locator('#product').fill('Shuttle')
  await editor.locator('#category').fill('Tickets & changes')
  // A wide screenshot, chosen as a file on a phone and pasted on a computer. It lands under the answer.
  const drawn = text => editor.evaluate(text => {
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
    canvas.width = 2000
    canvas.height = 900
    pen.fillStyle = '#e6f0f5'
    pen.fillRect(0,0,2000,900)
    pen.fillStyle = '#155984'
    pen.font = '96px sans-serif'
    pen.fillText(text,120,460)
    return canvas.toDataURL().split(',')[1]
  },text)
  const picture = await drawn('Ticket · Cove Ferry · 14:00')
  await rejectsPictures(editor,'#pictureFile','#message',picture)
  // The cursor is inside the last step, which stays whole.
  await editor.locator('#body').evaluate(area => { area.focus(); area.setSelectionRange(area.value.length-4,area.value.length-4) })
  editor.once('dialog',dialog => dialog.accept('A ticket for the 14:00 [ferry]'))
  if (device === 'mobile') {
    await editor.locator('#pictureFile').setInputFiles({name:'My ticket.png',mimeType:'image/png',buffer:Buffer.from(picture,'base64')})
  } else {
    await editor.locator('#body').evaluate((area,data) => {
      const bytes = Uint8Array.from(atob(data),c => c.charCodeAt(0)), clipboardData = new DataTransfer()
      clipboardData.items.add(new File([bytes],'My ticket.png',{type:'image/png'}))
      area.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}))
    },picture)
  }
  await editor.locator('#message',{hasText:'Picture added.'}).waitFor()
  const written = await editor.locator('#body').inputValue()
  assert.ok(written.startsWith(answer))
  assert.match(written.slice(answer.length),/^\n\n!\[A ticket for the 14:00 ferry\]\(\/media\/[0-9a-f]{32}\.webp\)$/)
  await editor.locator('#save').click()
  await editor.locator('#save:disabled').waitFor()
  await visitor.goto('/')
  await visitor.locator('.group').first().waitFor()
  assert.equal(await visitor.getByText(title,{exact:true}).count(),0)
  await capture(editor,device+'-studio')
  await editor.locator('#preview').click()
  await editor.locator('#reviewBody strong').first().waitFor()
  await capture(editor,device+'-preview')
  await editor.locator('#publish').click()
  await editor.locator('#copy:enabled').waitFor()
  // Another draft is offered only while one waits. The team walk can have left some.
  assert.equal(await editor.locator('#next').isVisible(),await editor.locator('#waiting [data-need=draft]').count() > 0)
  await capture(editor,device+'-published')
  const url = await editor.locator('#live').getAttribute('href')
  assert.match(url,/^\/a\/[a-z0-9-]+$/)
  await visitor.goto(url)
  await visitor.locator('article h1').waitFor()
  assert.equal(await visitor.locator('article h1').innerText(),title)
  await visitor.locator('.crumbs a[href="/#product-Shuttle"]').waitFor()
  const shown = visitor.locator('article img[alt="A ticket for the 14:00 ferry"]')
  await shown.scrollIntoViewIfNeeded()
  assert.deepEqual(await shown.evaluate(async img => { await img.decode(); return [img.naturalWidth,img.naturalHeight] }),[1600,720])
  await capture(visitor,device+'-picture')
  // The screen changed. The review shows the picture that goes and the one that comes, not two addresses.
  const pictures = (type, body) => editor.request.post('/api/pictures',{headers:{authorization:'Bearer '+token,'content-type':type},data:body})
  const {path:newer} = await (await pictures('image/png',Buffer.from(await drawn('Ticket · Cove Ferry · Gate 2 · 14:00'),'base64'))).json()
  const body = await editor.locator('#body').inputValue()
  // On a phone a label also stops being bold. On a computer a bold label changes.
  const [gone,added] = device === 'mobile' ? ['**QR code**','QR code'] : ['**Download','**Save']
  await editor.locator('#body').fill(body.replace(/\/media\/[\w.]+/,newer).replace(gone,added))
  await editor.locator('#preview').click()
  await editor.locator('#differences ins img').waitFor()
  assert.deepEqual(await editor.locator('#differences :is(del,ins)').allTextContents(),[
    ...device === 'mobile' ? ['removed: QR code','added: QR code'] : ['removed: Download','added: Save'],'removed: A ticket for the 14:00 ferry','added: A ticket for the 14:00 ferry'])
  assert.deepEqual(await editor.locator('#differences :is(del,ins) strong').allTextContents(),device === 'mobile' ? ['QR code'] : ['Download','Save'])
  assert(!(await editor.locator('#differences').textContent()).includes('**'))
  for (const image of await editor.locator('#differences img').all()) await image.evaluate(img => img.decode())
  await capture(editor,device+'-picture-review')
  await editor.locator('#back').click()
  await editor.locator('#body').fill(body)
  assert.equal((await pictures('application/json',{remove:newer})).status(),200)
  assert.equal(await visitor.locator('.related .entry').count(),0)
  await visitor.locator('.crumbs a[href="/#product-Shuttle"]').click()
  await visitor.locator('.products a[href="/#product-Shuttle"][aria-current]').waitFor()
  assert.equal(await visitor.locator('.group a').count(),1)
  await visitor.locator('#query').fill('bicycle')
  await visitor.locator('#results button').waitFor()
  await visitor.locator('#results button').click()
  await visitor.locator('.products a[href="/"]').click()
  await visitor.locator('.group a[href="/a/bikes"]').waitFor()
  await visitor.goto(url)
  await editor.locator('#options').click()
  await editor.locator('#activity').click()
  await editor.locator('#used section',{hasText:guides[0].title}).waitFor()
  assert.match(await editor.locator('#usageNote').innerText(),/^Searches: \d+ · without a full match: \d+$/)
  await capture(editor,device+'-activity')
  await editor.locator('#used button',{hasText:title}).click()
  await editor.locator('#title:focus').waitFor()
  assert.equal(await editor.locator('#title').inputValue(),title)
  // With the editor key there is no Google sign-in, so the dialog has the address and the keys. A guide says which key wrote it.
  await editor.locator('#options').click()
  await editor.locator('#agent').click()
  assert.ok(await editor.locator('#approvals').isHidden() && await editor.locator('#agentHelp').isHidden())
  await editor.locator('#jobName').fill('Weekly check '+device)
  await editor.locator('#jobPower').selectOption('all')
  await capture(editor,device+'-keys')
  await editor.locator('#jobForm button').click()
  await editor.locator('#copyKey:focus').waitFor()
  const key = await editor.locator('#madeKey').inputValue()
  const job = {title:'Is there a night ferry? '+device, body:'Not in winter.', category:'Travel', reason:'Passengers ask every week'}
  const drafted = await editor.request.post('/mcp',{headers:{authorization:'Bearer '+key},data:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'save_draft',arguments:job}}})
  assert.equal((await drafted.json()).result.isError,false)
  await editor.keyboard.press('Escape')
  await editor.locator('#reload').click()
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#articles button',{hasText:job.title}).click()
  await editor.locator('#lastChange',{hasText:'Draft saved by the key “Weekly check '+device+'”'}).waitFor()
  await editor.locator('#trail').scrollIntoViewIfNeeded()
  await capture(editor,device+'-key-change')
  editor.once('dialog',dialog => dialog.accept())
  await editor.locator('#delete').click()
  await editor.locator('#message',{hasText:'Draft deleted'}).waitFor()
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#articles button',{hasText:title}).click()
  await editor.locator('#options').click()
  await editor.locator('#pictures').click()
  await editor.locator('#shown section',{hasText:title}).waitFor()
  await editor.locator('#shown img').first().evaluate(img => img.decode())
  await capture(editor,device+'-pictures')
  editor.once('dialog', dialog => dialog.accept())
  const unwanted = editor.locator('#shown section',{hasText:title})
  // Two pictures no guide shows differ only by who added them and when.
  assert.ok((await unwanted.getByRole('button').getAttribute('aria-label')).endsWith(' · '+await unwanted.locator('small').textContent()))
  await unwanted.getByRole('button').click()
  await editor.locator('#galleryNote',{hasText:'Picture removed'}).waitFor()
  assert.equal(await editor.locator('#shown section').count(),0)
  assert.ok(await editor.locator('#gallery [data-close]').evaluate(button => button === document.activeElement),'focus stays in the dialog')
  await editor.locator('#gallery [data-close]').click()
  editor.once('dialog', dialog => dialog.accept())
  await editor.locator('#withdraw').click()
  await editor.locator('#sharing').waitFor({state:'hidden'})
  assert.equal((await visitor.reload()).status(),404)
  assert.equal(await visitor.locator('article').count(),0)
  // Readers have seen this one, so it stays. A guide nobody published can go.
  assert.ok(await editor.locator('#delete').isHidden())
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#new').click()
  await editor.locator('#title').fill('Do you sell ice cream?')
  await editor.locator('#category').fill('Secret plans')
  await editor.locator('#body').fill('Not yet.')
  await editor.locator('#save').click()
  await editor.locator('#delete').waitFor()
  await capture(editor,device+'-proposal')
  // The order of the topics is public, so a draft's topic is not in the list.
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  await editor.locator('#topics').waitFor()
  assert.ok(!(await editor.locator('#topics').inputValue()).includes('Secret plans'))
  await editor.locator('#cancelBrand').click()
  editor.once('dialog', dialog => dialog.accept())
  await editor.locator('#delete').click()
  await editor.locator('#message',{hasText:'Draft deleted'}).waitFor()
  await editor.locator('#title:focus').waitFor()
  assert.equal(await editor.locator('#title').inputValue(),'')
  assert.equal(await editor.locator('#articles button').filter({hasText:'Do you sell ice cream?'}).count(),0)
  const other = guides[1].title
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').press('Enter')
  await editor.locator('#articles button').filter({hasText:other}).press('Enter')
  await editor.locator('#title:focus').waitFor()
  assert.equal(await editor.locator('#title').inputValue(),other)
  assert.equal(await editor.locator('#title').getAttribute('aria-describedby'),'state')
  assert.equal(await editor.locator('#state').innerText(),'Published')
  assert.equal(await editor.locator('#library').evaluate(el=>el.open),device==='desktop')
  await capture(editor,device+'-switched')
  // A site with one language has no language tabs, chips or original pane.
  assert.equal(await editor.locator('#tabs:visible,#original:visible,#behind:visible,#match:visible,.chip,.split').count(),0)
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  const logo = await editor.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const pen = canvas.getContext('2d')
    pen.fillStyle = '#155984'
    pen.beginPath()
    pen.arc(48,48,47,0,Math.PI*2)
    pen.fill()
    pen.fillStyle = 'white'
    pen.fill(new Path2D('M20 60L46 16V60Z M52 60V32L76 60Z M17 66H79L65 78H31Z'))
    return canvas.toDataURL().split(',')[1]
  })
  await rejectsPictures(editor,'#logo','#brandError',logo)
  await editor.locator('#logo').setInputFiles({name:'ferry.png',mimeType:'image/png',buffer:Buffer.from(logo,'base64')})
  await editor.locator('#newlogo').waitFor()
  await editor.locator('#support').fill('https://example.org/support')
  await editor.locator('#attribution').uncheck()
  // The last topic goes to the top of the home page.
  await editor.locator('#topics').waitFor()
  const topics = (await editor.locator('#topics').inputValue()).split('\n')
  assert.ok(topics.length > 2)
  const first = topics.pop()
  await editor.locator('#topics').fill([first,...topics].join('\n'))
  // The last guide of that topic goes to its top. An address no guide has is refused in the dialog.
  await visitor.goto('/')
  const entries = visitor.locator('.group',{hasText:first}).locator('.entry')
  await entries.first().waitFor()
  const leading = await entries.last().getAttribute('href')
  assert.notEqual(await entries.first().getAttribute('href'),leading)
  await editor.locator('#firstGuides').fill('https://example.org/a/no-such-guide')
  await editor.locator('#applyBrand').click()
  await editor.locator('#brandError',{hasText:'No published guide has this address'}).waitFor()
  await editor.locator('#firstGuides:focus').waitFor()
  await editor.screenshot({path:'test-results/'+device+'-guide-order.jpg'})
  await editor.locator('#firstGuides').fill(new URL(leading,visitor.url()).href+'#top')
  await editor.locator('#coast').uncheck()
  assert.equal(await editor.locator('#readerPreview .coast').count(),0)
  await editor.locator('#coast').check()
  await editor.locator('#seeBrand').click()
  await editor.locator('#readerPreview .coast').waitFor()
  assert.equal(await editor.locator('#readerPreview .logo').count(),1)
  await capture(editor,device+'-brand')
  await editor.locator('#applyBrand').click()
  await editor.locator('#branding').waitFor({state:'hidden'})
  await visitor.goto('/')
  await visitor.locator('.coast').waitFor()
  await visitor.locator('img.logo').evaluate(img=>img.decode())
  assert.match(await visitor.locator('.group h2').first().innerText(),new RegExp('^'+first))
  assert.equal(await visitor.locator('.group').first().locator('.entry').first().getAttribute('href'),leading)
  assert.equal(await visitor.locator('footer a').count(),0)
  assert.equal(await visitor.locator('.contact').getAttribute('href'),'https://example.org/support')
  // Without the published guides neither order can be shown, and the dialog says so.
  await editor.route('**/api/public',route => route.abort())
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  await editor.locator('#orderNote',{hasText:'could not be loaded'}).waitFor()
  assert.deepEqual([await editor.locator('#topics').isVisible(),await editor.locator('#firstGuides').isVisible()],[false,false])
  await editor.locator('#cancelBrand').click()
  await editor.unroute('**/api/public')
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  await editor.locator('#topics').waitFor()
  assert.equal((await editor.locator('#topics').inputValue()).split('\n')[0],first)
  assert.ok((await editor.locator('#firstGuides').inputValue()).endsWith(leading))
  await editor.locator('#clearlogo').click()
  await editor.locator('#accent').fill('#00685e')
  await editor.locator('#support').fill('')
  await editor.locator('#attribution').check()
  // An order nobody touched is not sent, so another change cannot move the home page.
  const sent = editor.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/manage'))
  await editor.locator('#applyBrand').click()
  const {site:unchanged} = (await sent).postDataJSON()
  assert.deepEqual(['topics' in unchanged,'guides' in unchanged],[false,false])
  await editor.locator('#branding').waitFor({state:'hidden'})
  await queue(editor,device)
  await table(editor,visitor,device)
  await long(editor,visitor,device)
  await editor.locator('#options').click()
  await editor.locator('#out').click()
  await editor.locator('#login').waitFor()
}

// A guide with a table: found with the button, read at this width, and one price changed.
async function table(editor, visitor, device) {
  const title = 'What does a crossing cost? '+device, area = editor.locator('#body')
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#new').click()
  await editor.locator('#title').fill(title)
  await editor.locator('#category').fill('Tickets & changes')
  await area.fill('Prices are per person.\n\nDogs travel free.')
  await area.evaluate(el => el.setSelectionRange(3,3))
  await editor.locator('#addTable').click()
  const intro = 'Prices are per person.\n\n', example = copy.tableExample[0]
  assert.equal(await area.inputValue(),intro+example+'\n\nDogs travel free.')
  assert.equal(await area.evaluate(el => el.value.slice(el.selectionStart,el.selectionEnd)),'Option')
  await area.scrollIntoViewIfNeeded()
  await capture(editor,device+'-table-button')
  // With the cursor in the first row a second table goes under the whole first one.
  await area.evaluate(el => { const at = el.value.indexOf('Standard'); el.setSelectionRange(at,at) })
  await editor.locator('#addTable').click()
  assert.equal(await area.inputValue(),intro+example+'\n\n'+example+'\n\nDogs travel free.')
  // A full answer refuses the example and keeps its text.
  const full = 'a'.repeat(23990)
  await area.fill(full)
  await editor.locator('#addTable').click()
  await editor.locator('#message',{hasText:copy.answerFull[0]}).waitFor()
  assert.equal(await area.inputValue(),full)
  const body = intro+'| Route | Adult | Child | Bicycle | First sailing | Last sailing |\n| --- | --- | --- | --- | --- | --- |\n'+
    '| Harbor to North Cove | €12 | €6 | €4 | 07:30 | 21:00 |\n| Harbor to South Cove | €9 | €4 | €4 | 08:15 | 19:45 |\n'+
    '| North Cove to [South Cove](/a/change-sailing) | €7 | **free** | €3 | 10:00 | 17:30 |\n\nDogs travel free.'
  await area.fill(body)
  await editor.locator('#save').click()
  await editor.locator('#save:disabled').waitFor()
  await editor.locator('#preview').click()
  await editor.locator('#reviewBody .table').scrollIntoViewIfNeeded()
  assert.equal(await editor.locator('#reviewBody th[scope=col]').count(),6)
  await capture(editor,device+'-table-preview')
  await editor.locator('#publish').click()
  await editor.locator('#copy:enabled').waitFor()
  await visitor.goto(await editor.locator('#live').getAttribute('href'))
  await visitor.locator('.vote').waitFor()
  const box = visitor.getByRole('group',{name:'Route, Adult, Child, Bicycle, First sailing, Last sailing'})
  assert.equal(await box.locator('tbody tr').count(),3)
  assert.equal(await box.getByRole('rowheader',{name:'Harbor to North Cove'}).count(),1)
  await capture(visitor,device+'-table')
  // On a phone the box scrolls with the keyboard and the page stays where it is.
  const wider = await box.evaluate(el => el.scrollWidth > el.clientWidth)
  assert.equal(wider,device === 'mobile')
  await box.focus()
  await visitor.keyboard.press('ArrowRight')
  if (wider) await visitor.waitForFunction(() => document.querySelector('.table').scrollLeft > 0)
  await box.evaluate(el => { el.scrollLeft = el.scrollWidth })
  assert.equal(await visitor.evaluate(() => scrollX),0)
  await capture(visitor,device+'-table-end')
  await area.fill(body.replace('€6','€7').replace('19:45','20:15'))
  await editor.locator('#preview').click()
  await editor.locator('#differences ins').first().waitFor()
  assert.deepEqual(await editor.locator('#differences :is(del,ins)').allTextContents(),['removed: 6','added: 7','removed: 19:45','added: 20:15'])
  await capture(editor,device+'-table-review')
  await editor.locator('#back').click()
  await area.fill(body)
  editor.once('dialog',dialog => dialog.accept())
  await editor.locator('#withdraw').click()
  await editor.locator('#sharing').waitFor({state:'hidden'})
}

// An old article is longer than an answer can be. Nothing of a paste is lost, and saving says what is too long.
async function long(editor, visitor, device) {
  const area = editor.locator('#body'), title = editor.locator('#title'), message = editor.locator('#message')
  await editor.context().grantPermissions(['clipboard-read','clipboard-write'])
  const paste = async (field,text) => {
    await field.fill('')
    await editor.evaluate(value => navigator.clipboard.writeText(value),text)
    await field.press('ControlOrMeta+V')
    assert.equal(await field.inputValue(),text)
  }
  const writes = []
  const seen = request => { if (request.method() === 'POST' && request.url().endsWith('/api/manage')) writes.push(request.postDataJSON().action) }
  editor.on('request',seen)
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  await editor.locator('#new').click()
  await editor.locator('#category').fill('Tickets & changes')
  const name = 'Which rules apply on board? '+device, end = 'The last rule: be kind.', rules = 'Keep the deck clear. '.repeat(1300)+end
  await paste(title,name)
  await paste(area,rules)
  const said = 'Answer is too long: '+rules.length.toLocaleString('en')+' characters. It can have 24,000. Shorten it by '+(rules.length-24000).toLocaleString('en')+'.'
  for (const button of ['#save','#preview']) {
    await editor.locator(button).click()
    await message.filter({hasText:said}).waitFor()
    assert(await area.evaluate(el => el === document.activeElement))
    assert.deepEqual([await area.inputValue(),await editor.locator('#review').isVisible(),await editor.locator('#unsaved').isVisible()],[rules,false,true])
    await capture(editor,device+'-too-long')
    await area.press('End')
    await area.press('Space')
    await area.press('Backspace')
  }
  // A table and a picture find no room, and take nothing away.
  await editor.locator('#addTable').click()
  await message.filter({hasText:copy.answerFull[0]}).waitFor()
  editor.once('dialog',dialog => dialog.accept('The deck'))
  const dot = await editor.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await editor.locator('#pictureFile').setInputFiles({name:'deck.png',mimeType:'image/png',buffer:Buffer.from(dot,'base64')})
  await editor.waitForFunction(() => !document.querySelector('main').inert && !document.querySelector('#pictureFile').value)
  await message.filter({hasText:copy.answerFull[0]}).waitFor()
  assert.equal(await area.inputValue(),rules)
  // Leaving asks first, and staying keeps the text.
  if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click()
  let asked
  editor.once('dialog',dialog => { asked = dialog.message(); return dialog.dismiss() })
  await editor.locator('#new').click()
  assert.deepEqual([asked,await area.inputValue()],[copy.discard[0],rules])
  // The question has a limit too. At exactly the limit both are saved whole.
  const question = name+' '+'Tell me all of them. '.repeat(9)
  await paste(title,question)
  await editor.locator('#save').click()
  await message.filter({hasText:'Question is too long: '+question.length+' characters. It can have 160. Shorten it by '+(question.length-160)+'.'}).waitFor()
  assert.equal(await title.inputValue(),question)
  assert.deepEqual(writes,[])
  const whole = rules.slice(-24000)
  await paste(title,name)
  await paste(area,whole)
  await editor.locator('#preview').click()
  await editor.locator('#publish:enabled').click()
  await editor.locator('#copy:enabled').waitFor()
  assert.deepEqual(writes,['save','publish'])
  await visitor.goto(await editor.locator('#live').getAttribute('href'))
  await visitor.locator('.prose',{hasText:end}).waitFor()
  // The reason of a check and the name of a job say it in their own dialogs, which keep the text.
  await editor.locator('#correct').click()
  await paste(editor.locator('#correctReason'),'r'.repeat(301))
  await editor.locator('#correctSubmit').click()
  const reasonLong = 'Reason is too long: 301 characters. It can have 300. Shorten it by 1.'
  await editor.locator('#correctNote',{hasText:reasonLong}).waitFor()
  assert(await editor.locator('#correctReason').evaluate(el => el === document.activeElement && el.value.length === 301))
  assert(await editor.locator('#correctDialog').isVisible())
  await editor.locator('#correctReason').fill('Compared with the notice on deck')
  await editor.locator('#correctSubmit').click()
  await message.filter({hasText:copy.checkSaved[0]}).waitFor()
  await editor.locator('#options').click()
  await editor.locator('#agent').click()
  await editor.locator('#jobName').fill('n'.repeat(81))
  await editor.locator('#jobForm:not([inert]) button').click()
  await editor.locator('#jobNote',{hasText:'Name of the job is too long: 81 characters.'}).waitFor()
  // The API counts a name without the spaces around it and with each accent in its letter. So does the form.
  const longest = 'e\u0301'.repeat(68)+' '+device.padEnd(11,'.')
  await editor.locator('#jobName').fill('  '+longest+'  ')
  await editor.locator('#jobForm:not([inert]) button').click()
  await editor.locator('#copyKey:focus').waitFor()
  editor.once('dialog',dialog => dialog.accept())
  await editor.locator('#keys section',{hasText:longest.normalize()}).locator('.remove').click()
  await editor.locator('#jobNote',{hasText:copy.keyEnded[0]}).waitFor()
  await editor.keyboard.press('Escape')
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  const brandName = await editor.locator('#brandName').inputValue()
  await editor.locator('#brandName').fill('b'.repeat(81))
  await editor.locator('#applyBrand').click()
  await editor.locator('#brandError',{hasText:'Company name is too long: 81 characters.'}).waitFor()
  await editor.locator('#brandName').fill(brandName)
  await editor.locator('#cancelBrand').click()
  assert.deepEqual(writes,['save','publish','check'])
  // Send back uses the same form. A call that fails after the reason was shortened keeps the short one.
  await area.fill('Keep the deck clear.')
  await editor.locator('#save').click()
  await editor.locator('#save:disabled').waitFor()
  await editor.locator('#preview').click()
  await editor.locator('#publish:enabled').waitFor()
  await editor.locator('#sendBack').click()
  await paste(editor.locator('#correctReason'),'s'.repeat(301))
  await editor.locator('#correctSubmit').click()
  await editor.locator('#correctNote',{hasText:reasonLong}).waitFor()
  assert.equal((await editor.locator('#correctReason').inputValue()).length,301)
  const shorter = 's'.repeat(300)
  await editor.locator('#correctReason').fill(shorter)
  await editor.route('**/api/manage',route => route.request().method() === 'POST' ? route.fulfill({status:503,body:''}) : route.continue())
  await editor.locator('#correctSubmit').click()
  await editor.locator('#correctNote',{hasText:'could not do this'}).waitFor()
  await editor.unroute('**/api/manage')
  // An edit past the limit is refused before it can replace the one that is kept.
  await paste(editor.locator('#correctReason'),'x'.repeat(301))
  await editor.locator('#correctSubmit').click()
  await editor.locator('#correctNote',{hasText:reasonLong}).waitFor()
  await editor.locator('#correctDialog [data-close]').click()
  await editor.locator('#sendBack').click()
  assert.equal(await editor.locator('#correctReason').inputValue(),shorter)
  await editor.locator('#correctSubmit').click()
  await message.filter({hasText:copy.sentBackDone[0]}).waitFor()
  assert.deepEqual(writes.slice(3),['save','sendBack','sendBack'])
  // Back to the text readers have, so that no draft waits.
  await area.fill(whole)
  await editor.locator('#save').click()
  await editor.locator('#save:disabled').waitFor()
  editor.off('request',seen)
  editor.once('dialog',dialog => dialog.accept())
  await editor.locator('#withdraw').click()
  await editor.locator('#sharing').waitFor({state:'hidden'})
}

// Several drafts wait for a reviewer. Each is found, read and published in turn, without a scroll or the list in between.
async function queue(editor, device) {
  const manage = async data => {
    const response = await editor.request.fetch('/api/manage',{method:data ? 'POST' : 'GET',headers:{authorization:'Bearer '+token},data})
    assert(response.ok(),await response.text())
    return response.json()
  }
  const drafts = [['Do I need a passport?','Bring a photo card.','Before you travel'],
    ['Is there a café?','Yes, on the main deck.','On board'],
    ['How do I pay for a group?','Pay by card or by cheque at the pier.','Tickets & changes'],
    ['Where are the lifts?','Beside the car deck.','On board'],
    ['Is a cheque accepted on board?','No. Pay by card.','On board'],
    ['Can I bring a picnic?','Yes.','On board']].map(([title,body,category]) => ({title:title+' '+device,body,category}))
  // Another reviewer, in a session of their own.
  const elsewhere = async ({title}) => {
    const {id,version} = (await manage()).articles.find(a => a.title === title)
    await manage({action:'publish',id,version})
  }
  for (const article of drafts.toReversed()) await manage({action:'save',article})
  await editor.locator('#reload').click()
  await editor.locator('main:not([inert])').waitFor()
  const library = async () => { if (!await editor.locator('#new').isVisible()) await editor.locator('#library summary').click() }
  await library()
  const rows = editor.locator('#articles button')
  assert.equal(await rows.first().locator('small').innerText(),'Before you travel · Draft')
  await capture(editor,device+'-queue-list')
  // A word of the text finds the guide, after the one that has it in the title.
  await editor.locator('#filter').fill('cheque')
  const listed = async () => (await rows.allInnerTexts()).map(text => text.split('\n')[0]).filter(text => text.endsWith(device))
  assert.deepEqual(await listed(),[drafts[4].title,drafts[2].title])
  await capture(editor,device+'-queue-search')
  await editor.locator('#filter').fill('pier cheque')
  assert.deepEqual(await listed(),[drafts[2].title])
  await editor.locator('#filter').fill('cafe')
  assert.deepEqual(await listed(),[drafts[1].title])
  await editor.locator('#filter').fill('')
  const waiting = Number((await editor.locator('#waiting [data-need=draft]').innerText()).split(' · ')[1])
  let clicks = 0
  const press = async id => {
    const button = editor.locator('#'+id)
    await button.waitFor()
    assert(await button.evaluate(el => {
      const {top,bottom,left,right} = el.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight && el.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2))
    }),id+' needs a scroll on '+device)
    await button.click()
    clicks++
  }
  await rows.filter({hasText:drafts[0].title}).click()
  const title = editor.locator('#title')
  // Reviews and publishes the open guide. It stays, with its check and its link.
  const publishes = async draft => {
    await editor.locator('#title:focus').waitFor()
    assert.equal(await title.inputValue(),draft.title)
    await press('preview')
    await press('publish')
    await editor.locator('#message',{hasText:/^Published$/}).waitFor()
    await editor.locator('#copy:enabled').waitFor()
    assert.equal(await title.inputValue(),draft.title)
  }
  // The next one is offered and has the keyboard.
  const offers = async left => {
    await editor.locator('#next:focus').waitFor()
    assert.equal(await editor.locator('#next').innerText(),'Next draft · '+left+' left')
    assert.equal(await editor.locator('#sheet .primary:visible').count(),1)
  }
  // Somebody else published the next draft after this page read the list, so it is neither offered nor counted.
  await elsewhere(drafts[1])
  await publishes(drafts[0])
  await offers(waiting-2)
  await capture(editor,device+'-queue-published')
  // An edit to the published guide comes first, and a check of it keeps the offer.
  await editor.locator('#keywords').fill('group')
  assert(await editor.locator('#next').isHidden())
  await editor.locator('#keywords').fill('')
  await editor.locator('#correct').click()
  await editor.locator('#correctReason').fill('Compared with the notice at the pier')
  await editor.locator('#correctForm button').click()
  await editor.locator('#message',{hasText:'Check recorded'}).waitFor()
  await offers(waiting-2)
  await press('next')
  await editor.locator('#title:focus').waitFor()
  await capture(editor,device+'-queue-next')
  await publishes(drafts[2])
  await offers(waiting-3)
  // Here somebody else publishes the one that is offered. The one after it opens.
  await elsewhere(drafts[3])
  await press('next')
  await editor.locator('#title:focus').waitFor()
  assert.equal(await title.inputValue(),drafts[4].title)
  assert(await editor.locator('#next').isHidden())
  assert.equal(clicks,6)
  console.log(device+': 3 clicks for each guide in a row, none after a scroll')
  // Everything else was published meanwhile: Studio says so, and the finished guide stays.
  await publishes(drafts[4])
  await offers(waiting-5)
  const settled = async route => {
    const response = await route.fetch(), json = await response.json()
    for (const article of json.articles ?? []) article.publishedVersion = article.version
    await route.fulfill({response,json})
  }
  await editor.route('**/api/manage',settled)
  await press('next')
  await editor.locator('#message',{hasText:'No more drafts are waiting.'}).waitFor()
  await editor.locator('#copy:focus').waitFor()
  assert.equal(await title.inputValue(),drafts[4].title)
  await capture(editor,device+'-queue-empty')
  await editor.unroute('**/api/manage',settled)
  // The last one has no next, and the keyboard goes to its link.
  await editor.locator('#reload').click()
  await editor.locator('main:not([inert])').waitFor()
  await library()
  await rows.filter({hasText:drafts[5].title}).click()
  await editor.route('**/api/manage',settled)
  await publishes(drafts[5])
  await editor.locator('#copy:focus').waitFor()
  assert(await editor.locator('#next').isHidden())
  await editor.unroute('**/api/manage',settled)
  // Nothing of this stays public. The published ones stay as drafts, like every guide readers have seen.
  for (const {id,version,title,publishedVersion} of (await manage()).articles) {
    if (drafts.some(draft => draft.title === title)) await manage({action:publishedVersion ? 'unpublish' : 'delete',id,version})
  }
}

const browser = await chromium.launch()
try {
  for (const [device,width,height] of [['desktop',1280,800],['mobile',390,844]]) {
    const options = {baseURL:base.origin,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile'}
    const errors = []
    const visitor = await browser.newPage({...options,permissions:['clipboard-read','clipboard-write']})
    visitor.setDefaultTimeout(12000)
    visitor.on('pageerror',error => errors.push(error.message))
    await reader(visitor,device)
    const editor = await browser.newPage(options)
    editor.setDefaultTimeout(18000)
    editor.on('pageerror',error => errors.push(error.message))
    await studio(editor,visitor,device)
    assert.deepEqual(errors,[])
    await editor.close()
    await visitor.close()
    console.log(device+' reader and editor walkthrough passed')
  }
  // Last, because it leaves a draft of its own.
  const mobile = await browser.newPage({baseURL:base.origin,viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  mobile.setDefaultTimeout(12000)
  await guideWhileCatalogLoads(mobile)
  await mobile.close()
} finally {
  await browser.close()
}

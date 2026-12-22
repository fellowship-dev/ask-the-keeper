import {capture as screenshot} from '../scripts/capture.mjs'
// Run against an isolated Wrangler local database. The guides remain available for visual review.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8787')
assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
const token = process.env.EDITOR_TOKEN
assert(token, 'EDITOR_TOKEN is required')
await mkdir('test-results', {recursive:true})

const guides = [
  ['change-sailing','Tickets & changes','How do I change my sailing?',
    'You can move your ticket to another sailing up to **30 minutes before departure**.\n\n## Choose a new time\n- Open **My trips** and select your ticket.\n- Choose **Change sailing** and pick a time.\n- Review the price difference and confirm.\n\nYour new boarding pass replaces the original. If you saved it to your phone, download the new pass before you travel.', 'reschedule, rebook'],
  ['refund','Tickets & changes','When will I get my refund?', 'Allow three to five business days for your bank to show the refund on your original card.'],
  ['find-ticket','Tickets & changes','Where is my boarding pass?', 'Open **My trips** and choose **Show pass**. Save it to your phone if you expect to be offline.'],
  ['bikes','On board','Can I bring a bicycle?', 'Choose **Add bicycle** when you book. Rack space is limited to six bikes per crossing.'],
  ['pets','On board','Can my dog travel with me?', 'Dogs travel free on the open deck. Please keep your dog on a short leash.'],
  ['accessible','On board','Is the ferry wheelchair accessible?', 'All ferries have a ramp. Ask the gate attendant for priority boarding.'],
  ['arrival','At the pier','How early should I arrive?', 'Arrive at the gate 15 minutes before departure. Boarding closes five minutes before the ferry leaves.'],
  ['parking','At the pier','Where can I park overnight?', 'Use the long-stay car park behind the market. Follow the blue signs to the pier.'],
  ['weather','At the pier','What happens in bad weather?', 'If we cancel a crossing, we email you a choice of a free transfer or a full refund.']
].map(([slug,category,title,body,keywords = '']) => ({slug,category,title,body,keywords}))

async function api(data) {
  const response = await fetch(new URL('/api/manage',base), {
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
    method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
  })
  assert(response.ok, 'Fixture request failed ('+response.status+')')
  return response.json()
}

const {articles} = await api()
for (const guide of guides.toReversed()) {
  const existing = articles.find(item => item.slug === guide.slug)
  if (existing) {
    assert(Object.entries(guide).every(([key,value]) => existing[key] === value), 'Use a clean database')
    if (existing.publishedVersion === existing.version) continue
  }
  const {id,version} = existing || (await api({action:'save',article:guide})).article
  await api({action:'publish',id,version})
}

const capture = (page,name)=>screenshot(page,'test-results/'+name+'.jpg')

async function reader(page, device) {
  await page.goto('/')
  await page.locator('.group').first().waitFor()
  await capture(page, device+'-home')
  const input = page.locator('#query')
  const events = []
  page.on('request', req=>{
    if (req.url().endsWith('/api/events')) events.push(req.postDataJSON())
  })
  await input.fill('zzzzzzzzz')
  const miss = page.waitForRequest(req=>req.url().endsWith('/api/events') && req.postDataJSON().event==='miss')
  await input.press('Enter')
  await miss
  await page.locator('#results button').click()
  assert.equal(await input.inputValue(),'')
  if (device === 'desktop') {
    await input.blur()
    await page.keyboard.press('/')
    assert(await input.evaluate(el => el === document.activeElement))
  }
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
  assert.equal(events.filter(e=>e.event==='miss').length,1)
  assert.equal(events.filter(e=>e.event==='search').length,1)
  assert.equal(events.filter(e=>e.event==='first_open').length,1)
  assert.doesNotMatch(JSON.stringify(events), /sailng|zzzzzzzzz/)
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
}

async function studio(editor, visitor, device) {
  await editor.goto('/studio')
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
  await capture(editor,device+'-published')
  const url = await editor.locator('#live').getAttribute('href')
  assert.match(url,/^\/a\/[a-z0-9-]+$/)
  await visitor.goto(url)
  await visitor.locator('article h1').waitFor()
  assert.equal(await visitor.locator('article h1').innerText(),title)
  await visitor.locator('.crumbs a[href="/#product-Shuttle"]').waitFor()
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
  editor.once('dialog', dialog => dialog.accept())
  await editor.locator('#withdraw').click()
  await editor.locator('#sharing').waitFor({state:'hidden'})
  assert.equal((await visitor.reload()).status(),404)
  assert.equal(await visitor.locator('article').count(),0)
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  await editor.locator('#logo').setInputFiles('docs/desktop-home.jpg')
  await editor.locator('#newlogo').waitFor()
  await editor.locator('#support').fill('https://example.org/support')
  await editor.locator('#attribution').uncheck()
  await capture(editor,device+'-brand')
  await editor.locator('#applyBrand').click()
  await editor.locator('#branding').waitFor({state:'hidden'})
  await visitor.goto('/')
  await visitor.locator('img.logo').evaluate(img=>img.decode())
  assert.equal(await visitor.locator('footer a').count(),0)
  assert.equal(await visitor.locator('.contact').getAttribute('href'),'https://example.org/support')
  await editor.locator('#options').click()
  await editor.locator('#appearance').click()
  await editor.locator('#clearlogo').click()
  await editor.locator('#support').fill('')
  await editor.locator('#attribution').check()
  await editor.locator('#applyBrand').click()
  await editor.locator('#branding').waitFor({state:'hidden'})
  await editor.locator('#options').click()
  await editor.locator('#out').click()
  await editor.locator('#login').waitFor()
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
} finally {
  await browser.close()
}

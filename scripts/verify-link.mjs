import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const url = new URL(process.argv[2])
const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
assert(url.protocol==='https:' || (local && url.protocol==='http:'), 'Use HTTPS for public links')
assert(!url.username && !url.password && !url.search && (!url.hash || /^#section-\d+$/.test(url.hash)) && /^(\/[a-z]{2})?\/a\/[a-z0-9-]+$/.test(url.pathname),
  'Use the public article URL from Copy link')

const section = url.hash
// A translation lives under its language: /es/a/SLUG, with its own home and catalog.
const [,lang,slug] = url.pathname.match(/^(?:\/([a-z]{2}))?\/a\/(.+)$/)
url.hash = ''
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  // Keep synthetic views and searches out of the owner's usefulness report.
  await page.route(url.origin+'/api/events', route => route.fulfill({status:204}))
  page.setDefaultTimeout(15000)
  const response = await page.request.get(url.origin+'/api/public'+(lang ? '?lang='+lang : ''), {maxRedirects:0})
  assert.equal(response.status(),200,'Public catalog unavailable')
  const {articles} = await response.json()
  const guide = articles.find(item=>item.slug===slug)
  assert(guide,'Guide missing from public catalog')
  await page.context().clearCookies()
  async function checkArticle(response) {
    assert.equal(response.status(),200)
    assert.equal(page.url(),url.href)
    assert.equal(await page.locator('article h1').textContent(),guide.title)
    assert((await page.locator('article .prose').innerText()).trim(),'Empty article')
  }
  await checkArticle(await page.goto(url.href))
  await checkArticle(await page.reload())
  if (section) {
    await page.goto(url.href+section)
    await page.locator('article h2'+section).waitFor()
  }
  await page.goto(url.origin+(lang ? '/'+lang : '')+'/')
  await page.locator('#query').fill(guide.title)
  await page.locator('#results a[href="'+url.pathname+'"]').first().click()
  await page.waitForURL(url.href)
  assert.equal(await page.locator('article h1').textContent(),guide.title)
  console.log('Signed-out open, reload and search passed.')
} finally {
  await browser.close()
}

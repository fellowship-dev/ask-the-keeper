import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {randomBytes, createHash} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {consent} from '../public/copy.js'
import {capture} from '../scripts/capture.mjs'

const base = 'https://127.0.0.1:8791'
// test/team.mjs runs next and opens this draft to capture how Studio shows an agent's change.
const agentDraft = {title:'Can I change the name on a ticket?',category:'Tickets',
  body:'Yes. Open **My trips**, choose the crossing and select **Edit passenger** up to one hour before departure.'}
const browser = await chromium.launch()
const callback = createServer((req,res)=>res.end('Complete'))
await new Promise(resolve=>callback.listen(0,'127.0.0.1',resolve))
try {
  const ctx = await browser.newContext({ignoreHTTPSErrors:true,baseURL:base})
  const api = ctx.request
  const user = {'x-test-user':'editor@example.org'}
  const guest = {'x-test-user':'guest@example.org'}
  const challenge = await api.post('/mcp')
  assert.equal(challenge.status(),401)
  assert.match(challenge.headers()['www-authenticate'],/resource_metadata/)
  const meta = await (await api.get('/.well-known/oauth-protected-resource/mcp')).json()
  assert.equal(meta.resource,base+'/mcp')
  const discovery = await (await api.get('/.well-known/oauth-authorization-server')).json()
  assert.equal(discovery.registration_endpoint,base+'/oauth/register')
  const signIn = await api.post('/api/auth/sign-in/social',{headers:{origin:base},data:{provider:'google'}})
  assert.equal(signIn.status(),200)
  const google = new URL((await signIn.json()).url)
  assert.equal(google.hostname,'accounts.google.com')
  assert.equal(google.searchParams.get('redirect_uri'),base+'/api/auth/callback/google')
  assert.equal((await api.get('/api/manage',{headers:guest})).status(),401)
  assert.equal((await api.get('/api/manage',{headers:user})).status(),200)
  assert.equal((await api.post('/api/manage',{headers:user,data:{}})).status(),403)
  const redirect_uri = 'http://127.0.0.1:'+callback.address().port+'/callback'
  const client = await api.post('/oauth/register',{data:{client_name:'Ferry',redirect_uris:[redirect_uri],
    grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'}})
  assert.equal(client.status(),201)
  const {client_id} = await client.json()
  const code_verifier = randomBytes(32).toString('base64url')
  const code_challenge = createHash('sha256').update(code_verifier).digest('base64url')
  const resource = base+'/mcp'
  const url = '/authorize?'+new URLSearchParams({client_id,redirect_uri,response_type:'code',resource,
    code_challenge,code_challenge_method:'S256',state:'ferry',scope:'mcp'})
  assert.match((await api.get(url,{maxRedirects:0})).headers().location,/studio\?connect=/)
  const denied = await api.get(url,{headers:guest,maxRedirects:0})
  const retry = new URL(denied.headers().location)
  assert.equal(retry.searchParams.get('connect'),new URL(url,base).search)
  assert.equal(retry.searchParams.get('error'),'denied')
  const page = await ctx.newPage()
  page.setDefaultTimeout(6000)
  const team = (headers,data)=>api.post('/api/team',{headers:{...headers,origin:base},data})
  const invite = async ()=>{
    const r = await team(user,{action:'invite',email:guest['x-test-user']})
    assert.equal(r.status(),200)
    const id = (await r.json()).members[0].id
    assert.equal((await team(guest,{action:'accept',id})).status(),200)
    return id
  }
  const membership = await invite()
  // On a site whose default language is German the page asks in German, and nothing leaves the screen.
  await mkdir('test-results',{recursive:true})
  await page.setExtraHTTPHeaders({...guest,'x-test-languages':'de'})
  for (const [device,width,height] of [['desktop',1280,800],['mobile',390,844]]) {
    await page.setViewportSize({width,height})
    await page.goto(url)
    assert.equal(await page.locator('html').getAttribute('lang'),'de')
    assert.equal(await page.title(),consent.title[2])
    assert.equal(await page.locator('h1').innerText(),'Ferry verbinden?')
    const asked = await page.locator('form').innerText()
    for (const [key,[english,spanish,german]] of Object.entries(consent)) {
      if (['title','heading','translating'].includes(key)) continue
      assert(asked.includes(german),key)
      assert(english===german || !asked.includes(english),key)
      assert(!asked.includes(spanish),key)
    }
    assert.doesNotMatch(asked,/undefined|\{app\}/)
    assert.deepEqual(await page.locator('button').allInnerTexts(),['Abbrechen','Zugriff erlauben'])
    assert.equal(await page.locator('.primary:visible').count(),1)
    assert(await page.locator('button').evaluateAll(buttons=>buttons.every(button=>button.scrollWidth<=button.clientWidth)))
    await capture(page,'test-results/'+device+'-consent-de.jpg')
  }
  await page.setViewportSize({width:1280,height:720})
  await page.setExtraHTTPHeaders(guest)
  for (const action of ['Cancel','Allow access']) {
    await page.goto(url)
    assert.equal(await page.locator('h1').innerText(),'Connect Ferry?')
    assert((await page.locator('form').innerText()).includes(consent.rights[0]+'\n'))
    const returned = page.waitForResponse(r=>r.url()===base+'/authorize' && r.request().method()==='POST')
    await page.getByText(action,{exact:true}).click()
    const res = await returned
    assert.equal(res.status(),302)
    const target = new URL(res.headers().location)
    assert.equal(target.origin+target.pathname,redirect_uri)
    await page.waitForURL(u=>u.href===target.href)
    const params = target.searchParams
    assert.equal(params.get('state'),'ferry')
    if (action==='Cancel') { assert.equal(params.get('error'),'access_denied'); continue }
    const token = await api.post('/oauth/token',{form:{client_id,redirect_uri,resource,code_verifier,
      grant_type:'authorization_code',code:params.get('code')}})
    assert.equal(token.status(),200)
    const headers = {authorization:'Bearer '+(await token.json()).access_token}
    assert.equal((await api.get('/api/manage',{headers})).status(),401)
    const result = await api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:1,method:'tools/list'}})
    assert.equal(result.status(),200)
    assert.deepEqual((await result.json()).result.tools.map(t=>t.name),['search','usefulness_report','list_drafts','save_draft','list_due','list_behind','record_check'])
    const reason = 'Passengers ask after booking under a nickname'
    const sources = ['Ticket office decision 7','https://example.org/fares']
    const saved = await api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'save_draft',
      arguments:{...agentDraft,reason,sources}}}})
    const {time,...change} = JSON.parse((await saved.json()).result.content[0].text).change
    assert.deepEqual(change,{action:'save',person:guest['x-test-user'],agent:'Ferry',reason,sources})
    const check = ()=>api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:2,method:'tools/list'}})
    async function remove(id) {
      assert.equal((await team(user,{action:'remove',id,active:true})).status(),200)
      assert.equal((await check()).status(),403)
    }
    await remove(membership)
    const newMembership = await invite()
    assert.equal((await check()).status(),403)
    await remove(newMembership)
  }
} finally { callback.close(); await browser.close() }

import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {randomBytes, createHash} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {consent,copy} from '../public/copy.js'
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
  // A slash after the address changes nothing. A value that is no web address says so everywhere and repeats nothing.
  const slash = {'x-test-origin':base+'/'}
  assert.equal((await api.get('/studio',{headers:slash,maxRedirects:0})).status(),200)
  assert.equal((await (await api.get('/api/access',{headers:slash})).json()).google,true)
  const again = await api.post('/api/auth/sign-in/social',{headers:{origin:base,...slash},data:{provider:'google'}})
  assert.equal(new URL((await again.json()).url).searchParams.get('redirect_uri'),base+'/api/auth/callback/google')
  assert.equal((await api.get('/api/team',{headers:{...user,...slash}})).status(),200)
  assert.equal((await api.post('/api/team',{headers:{...user,...slash,origin:base},data:{action:'none'}})).status(),400)
  for (const path of ['/','/studio','/api/access','/api/public','/mcp']) {
    const wrong = await api.get(path,{headers:{'x-test-origin':'help.example.com'}}), said = await wrong.text()
    assert.equal(wrong.status(),500,path)
    assert.match(said,/PUBLIC_ORIGIN is not a web address/)
    assert(!said.includes('help.example.com"') && !said.includes('fixture'),said)
  }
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
  assert.equal((await api.get(url,{headers:slash,maxRedirects:0})).headers().location,(await api.get(url,{maxRedirects:0})).headers().location)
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
  // With Google sign-in the owner has keys for jobs, and a member does not. The OAuth provider refuses any that does not work.
  const keys = (headers,data)=>data ? api.post('/api/keys',{headers:{origin:base,...headers},data}) : api.get('/api/keys',{headers})
  const asked = {action:'create',name:'GitHub source check',power:'sources'}
  assert.deepEqual([(await keys({})).status(),(await keys({},asked)).status()],[401,401])
  assert.deepEqual([(await keys(guest)).status(),(await keys(guest,asked)).status()],[403,403])
  assert.equal((await keys({...user,origin:'https://elsewhere.example'},asked)).status(),403)
  const made = await (await keys(user,asked)).json()
  assert.equal(made.keys[0].person,user['x-test-user'])
  const job = (key,headers)=>api.post('/mcp',{headers:{authorization:'Bearer '+key,...headers},data:{jsonrpc:'2.0',id:1,method:'tools/list'}})
  assert.deepEqual((await (await job(made.key)).json()).result.tools.map(tool=>tool.name),['list_sources','record_source'])
  // Set as AGENT_TOKEN by mistake, it still has only its own power. A real AGENT_TOKEN has them all.
  const count = async (key,set)=>(await (await job(key,{'x-test-agent-token':set})).json()).result.tools.length
  assert.deepEqual([await count(made.key,made.key),await count('a'.repeat(32),'a'.repeat(32))],[2,9])
  for (const path of ['/api/keys','/api/manage','/api/pictures']) {
    assert.equal((await api.get(path,{headers:{...user,authorization:'Bearer '+made.key}})).status(),path==='/api/pictures' ? 403 : 401)
  }
  // An AGENT_TOKEN that can never work is named in the owner's log when a call is refused, and not in the answer.
  // The OAuth provider writes a line of its own for each refusal.
  const warned = async ()=>{
    const lines = await (await api.get('/test/warned')).json()
    assert.doesNotMatch(lines.join('\n'),/tried-this|harbour|kkkk/)
    return lines.filter(line=>line.includes('_TOKEN'))
  }
  await warned()
  const plain = await job('tried-this-one')
  const answer = async r=>[r.status(),r.headers()['www-authenticate'],await r.text()], refusal = await answer(plain)
  assert.equal(refusal[0],401)
  assert.deepEqual(await warned(),[])
  for (const [set,fault] of [['keeper_'+'k'.repeat(32),/^AGENT_TOKEN is refused because it starts with keeper_/],['harbour-key',/^AGENT_TOKEN is refused because it has fewer/]]) {
    for (const tried of ['tried-this-one',set]) {
      assert.deepEqual(await answer(await job(tried,{'x-test-agent-token':set})),refusal)
      const lines = await warned()
      assert.equal(lines.length,1)
      assert.match(lines[0],fault)
    }
    // A key that works goes on working, without a word.
    assert.equal(await count(made.key,set),2)
    assert.equal((await api.post('/mcp',{headers:{'x-test-agent-token':set}})).status(),401)
    assert.deepEqual(await warned(),[])
  }
  assert.equal((await keys(guest,{action:'end',id:made.id})).status(),403)
  assert.deepEqual((await (await keys(user,{action:'end',id:made.id})).json()).keys,[])
  assert.equal((await job(made.key,{'x-test-agent-token':made.key})).status(),401)
  for (const wrong of [made.key,made.key.slice(0,-1),'keeper_'+'0'.repeat(64)]) {
    const refused = await job(wrong)
    assert.equal(refused.status(),401)
    assert.match(refused.headers()['www-authenticate'],/resource_metadata/)
  }
  await mkdir('test-results',{recursive:true})
  const speak = {en:{'x-test-language':'en'},es:{'x-test-language':'es'},de:{'x-test-languages':'de'}}
  const sizes = [['desktop',1280,800],['mobile',390,844]]
  // The page asks in the site's language, in the order a person decides in, and fits a phone with Details closed.
  const tall = []
  const fit = async name=>{
    const bottom = await page.evaluate(()=>document.documentElement.scrollHeight)
    console.log(name,bottom)
    if (bottom>844) tall.push(name+' '+bottom)
  }
  for (const [n,lang] of ['en','es','de'].entries()) for (const [device,width,height] of sizes) {
    await page.setViewportSize({width,height})
    await page.setExtraHTTPHeaders({...guest,...speak[lang]})
    await page.goto(url)
    assert.equal(await page.locator('html').getAttribute('lang'),lang)
    assert.equal(await page.title(),consent.title[n])
    assert.equal(await page.locator('h1').innerText(),consent.heading[n].replace('{site}','Cove Ferry'))
    assert.equal(await page.locator('.identity').innerText(),consent.account[n]+' '+guest['x-test-user'])
    assert.equal(await page.locator('form bdi').innerText(),'Ferry')
    const asked = await page.locator('form').evaluate(form=>form.textContent)
    for (const [key,texts] of Object.entries(consent)) {
      if (['title','draftsLanguages','dueLanguages','returns'].includes(key)) continue
      const [own,...others] = [texts[n],...texts.filter((_,i)=>i!==n)].map(text=>text.split(/\{\w+\}/)[0])
      assert(asked.includes(own),key)
      for (const other of others) assert(other===own || own.includes(other) || !asked.includes(other),key)
    }
    assert.doesNotMatch(asked,/undefined|\{\w+\}/)
    assert.deepEqual(await page.locator('button').allInnerTexts(),[consent.cancel[n],consent.allow[n]])
    assert.equal(await page.locator('.primary:visible').count(),1)
    assert(await page.locator('button').evaluateAll(buttons=>buttons.every(button=>button.scrollWidth<=button.clientWidth)))
    assert(await page.getByText(redirect_uri).isHidden())
    assert(await page.locator('summary').evaluate(el=>el.getBoundingClientRect().top>document.querySelector('.primary').getBoundingClientRect().bottom))
    if (device==='mobile') await fit(lang+' device')
    await capture(page,'test-results/'+device+'-consent-'+lang+'.jpg')
    await page.click('summary')
    for (const text of [redirect_uri,consent.loopback[n],consent.audit[n]]) assert(await page.getByText(text).isVisible())
    await capture(page,'test-results/'+device+'-consent-details-'+lang+'.jpg',true)
  }
  // An app that returns to another site: the page names the host before the choices. With several languages the list is longer and still fits.
  const elsewhere = 'https://agents.example.org/callback'
  const other = await api.post('/oauth/register',{data:{client_name:'Ferry',redirect_uris:[elsewhere],
    grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'}})
  assert.equal(other.status(),201)
  const hosted = '/authorize?'+new URLSearchParams({client_id:(await other.json()).client_id,redirect_uri:elsewhere,response_type:'code',resource,
    code_challenge,code_challenge_method:'S256',state:'ferry',scope:'mcp'})
  for (const [n,lang] of ['en','es','de'].entries()) {
    await page.setExtraHTTPHeaders({...guest,...speak[lang]})
    await page.goto(hosted)
    const [before,after] = consent.returns[n].split('{host}')
    assert.equal(await page.locator('.hint').innerText(),consent.duration[n]+' '+before+'agents.example.org'+after)
    assert(await page.getByText(elsewhere).isHidden())
    assert.equal(await page.getByText(consent.loopback[n]).count(),0)
    await fit(lang+' hosted')
    await capture(page,'test-results/mobile-consent-hosted-'+lang+'.jpg')
    for (const [kind,address] of [['device',url],['hosted',hosted]]) {
      await page.setExtraHTTPHeaders({...guest,'x-test-languages':lang+','+(lang==='en'?'es':'en')})
      await page.goto(address)
      assert.deepEqual((await page.locator('form li').allInnerTexts()).slice(2,4),[consent.draftsLanguages[n],consent.dueLanguages[n]])
      await fit(lang+' several '+kind)
    }
    await capture(page,'test-results/mobile-consent-several-'+lang+'.jpg')
  }
  assert.deepEqual(tall,[])
  // Signed out, the card says an app wants to connect and what signing in shares. A message never moves the button.
  let prompts = 0
  page.on('dialog',dialog=>{ prompts++; dialog.dismiss() })
  await page.route('https://accounts.google.com/**',route=>route.fulfill({contentType:'text/html',body:'Google'}))
  const connect = '/studio?'+new URLSearchParams({connect:new URL(url,base).search})
  for (const [n,lang] of ['en','es','de'].entries()) for (const [device,width,height] of sizes) {
    await page.setViewportSize({width,height})
    await page.setExtraHTTPHeaders(speak[lang])
    await page.goto(connect)
    await page.locator('#google').waitFor()
    assert.equal(await page.locator('#welcome').innerText(),copy.connecting[n])
    assert.equal(await page.locator('#shares').innerText(),copy.shares[n])
    assert.equal(await page.locator('#login .primary:visible').count(),1)
    await capture(page,'test-results/'+device+'-connect-signin-'+lang+'.jpg')
    await page.goto(connect+'&error=google')
    await page.locator('#google').waitFor()
    assert.equal(await page.locator('#welcome').innerText(),copy.restricted[n])
    const place = ()=>page.locator('#google').boundingBox()
    const before = await place()
    await page.route('**/api/auth/sign-in/social',route=>route.abort())
    await page.click('#google')
    await page.locator('#message.error',{hasText:copy.offline[n]}).waitFor()
    assert.deepEqual(await place(),before,'The message moved the sign-in button')
    assert(await page.locator('#message').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('header').getBoundingClientRect().bottom))
    await capture(page,'test-results/'+device+'-signin-failed-'+lang+'.jpg')
    await page.unroute('**/api/auth/sign-in/social')
    await Promise.race([page.waitForURL(/accounts\.google\.com/),page.waitForEvent('dialog'),page.click('#google').then(()=>new Promise(()=>{}))])
    assert.equal(prompts,0,'Sign-in asked about unsaved changes')
  }
  // The longest message the card can meet stays above it on a small phone.
  const longest = ['offline','expiredSession','unavailable','denied'].flatMap(key=>copy[key]).sort((a,b)=>b.length-a.length)[0]
  assert.equal(longest,copy.expiredSession[2])
  await page.setViewportSize({width:320,height:568})
  await page.setExtraHTTPHeaders(speak.de)
  await page.goto(connect)
  await page.locator('#google').waitFor()
  await page.route('**/api/auth/sign-in/social',route=>route.fulfill({status:403,json:{error:'Access unavailable. Restart sign-in.'}}))
  await page.click('#google')
  await page.locator('#message.error',{hasText:longest}).waitFor()
  assert(await page.locator('#message').evaluate(el=>el.scrollHeight<=el.clientHeight),'The message is cut')
  assert(await page.evaluate(()=>document.getElementById('message').getBoundingClientRect().bottom<=document.getElementById('login').getBoundingClientRect().top+.5))
  await capture(page,'test-results/small-signin-message-de.jpg')
  await page.unroute('**/api/auth/sign-in/social')
  await page.setViewportSize({width:1280,height:720})
  await page.setExtraHTTPHeaders(guest)
  const bearer = async form=>{
    const token = await api.post('/oauth/token',{form})
    assert.equal(token.status(),200)
    const {access_token,refresh_token} = await token.json()
    return {headers:{authorization:'Bearer '+access_token},refresh_token}
  }
  const exchange = (code,client=client_id)=>bearer({client_id:client,redirect_uri,resource,code_verifier,grant_type:'authorization_code',code})
  const connections = async headers=>(await (await api.get('/api/connections',{headers})).json()).connections
  for (const action of ['Cancel','Allow access']) {
    await page.goto(url)
    assert.equal(await page.locator('h1').innerText(),'Connect an app to Cove Ferry?')
    assert.equal(await page.locator('form li').count(),5)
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
    const {headers} = await exchange(params.get('code'))
    assert.equal((await api.get('/api/manage',{headers})).status(),401)
    const result = await api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:1,method:'tools/list'}})
    assert.equal(result.status(),200)
    assert.deepEqual((await result.json()).result.tools.map(t=>t.name),['search','usefulness_report','list_drafts','save_draft','list_due','list_behind','record_check','list_sources','record_source'])
    const reason = 'Passengers ask after booking under a nickname'
    const sources = ['Ticket office decision 7','https://example.org/fares']
    const saved = await api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'save_draft',
      arguments:{...agentDraft,reason,sources}}}})
    // The team's channel answers after 1.5 seconds. The agent has its answer before the message arrives, and the message does arrive.
    const said = async () => (await (await api.get('/test/said')).json()).filter(text=>text.includes(reason))
    assert.deepEqual(await said(),[])
    for (const until = Date.now()+8000; !(await said()).length && Date.now()<until;) await new Promise(resolve=>setTimeout(resolve,200))
    assert.deepEqual(await said(),['Draft: '+agentDraft.title+'\nReason: '+reason+'\n'+base+'/studio'])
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
    // An approval from before the removal no longer works, so it is not listed.
    assert.deepEqual(await connections(guest),[])
    // Two apps, one ended in Studio: that one stops, the other goes on.
    const approved = []
    for (const name of ['Ferry','Timetable']) {
      // Approving the same app again replaces its earlier approval, so each is an app of its own.
      const app = await (await api.post('/oauth/register',{data:{client_name:name,redirect_uris:[redirect_uri],
        grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'}})).json()
      const ask = new URL(url,base)
      ask.searchParams.set('client_id',app.client_id)
      await page.goto(ask.href)
      await page.getByText('Allow access',{exact:true}).click()
      await page.waitForURL(u=>u.href.startsWith(redirect_uri))
      approved.push({client_id:app.client_id,...await exchange(new URL(page.url()).searchParams.get('code'),app.client_id)})
    }
    const works = ({headers})=>api.post('/mcp',{headers,data:{jsonrpc:'2.0',id:4,method:'tools/list'}}).then(r=>r.status())
    assert.deepEqual([await works(approved[0]),await works(approved[1])],[200,200])
    // Also where the agent key set on the Worker is one that never works.
    await warned()
    assert.equal(await works({headers:{...approved[0].headers,'x-test-agent-token':'keeper_'+'k'.repeat(32)}}),200)
    assert.deepEqual(await warned(),[])
    const own = await connections(guest), one = own.find(c=>c.agent==='Ferry'), two = own.find(c=>c.agent==='Timetable')
    assert.deepEqual([own.length,one.person,one.until-one.since],[2,guest['x-test-user'],30*86400000])
    // The owner sees a member's connections. Another member sees and ends only their own.
    assert.deepEqual((await connections(user)).map(c=>c.id).sort(),[one.id,two.id].sort())
    const other = {'x-test-user':'purser@example.org'}
    const invited = (await (await team(user,{action:'invite',email:other['x-test-user']})).json()).members.find(m=>m.email===other['x-test-user'])
    assert.equal((await team(other,{action:'accept',id:invited.id})).status(),200)
    assert.deepEqual(await connections(other),[])
    const end = (headers,data)=>api.post('/api/connections',{headers:{origin:base,...headers},data:{action:'end',...data}}).then(r=>r.status())
    assert.equal(await end(other,{id:one.id,person:guest['x-test-user']}),403)
    assert.equal(await end({...guest,origin:'https://elsewhere.example'},{id:one.id,person:guest['x-test-user']}),403)
    // Named as one's own, somebody else's connection goes on.
    assert.equal(await end(other,{id:one.id,person:other['x-test-user']}),200)
    assert.equal(await works(approved[0]),200)
    assert.equal((await api.get('/api/connections')).status(),401)
    assert.equal((await connections(guest)).length,2)
    const studio = await ctx.newPage()
    studio.setDefaultTimeout(8000)
    studio.on('dialog',dialog=>dialog.accept())
    await studio.setExtraHTTPHeaders(guest)
    for (const [device,width,height] of sizes) {
      await studio.setViewportSize({width,height})
      await studio.goto('/studio')
      await studio.locator('#workspace').waitFor()
      await studio.click('#options')
      await studio.click('#agent')
      await studio.locator('#connected section').nth(1).waitFor()
      await capture(studio,'test-results/'+device+'-connections.jpg')
    }
    // KV still has the approval and its tokens, as it can for a minute, after a renewal under way or when it fails. The connection is over all the same.
    await studio.setExtraHTTPHeaders({...guest,'x-test-kv-keeps':'yes'})
    await studio.locator('#connected section',{hasText:'Timetable'}).locator('.remove').click()
    await studio.locator('#connectedNote',{hasText:copy.connectionEnded[0]}).waitFor()
    assert.equal(await studio.locator('#connected section').count(),1)
    assert.deepEqual([await works(approved[0]),await works(approved[1])],[200,403])
    const renewed = await bearer({client_id:approved[1].client_id,grant_type:'refresh_token',refresh_token:approved[1].refresh_token,resource})
    assert.equal(await works(renewed),403)
    assert.deepEqual((await connections(guest)).map(c=>c.id),[one.id])
    // The owner ends a member's, closes the dialog before the answer and opens it again. With KV up to date the token itself is gone.
    await studio.setExtraHTTPHeaders(user)
    await studio.goto('/studio')
    await studio.locator('#workspace').waitFor()
    const open = async ()=>{ await studio.click('#options'); await studio.click('#agent') }
    await open()
    const ferry = studio.locator('#connected section',{hasText:'Ferry'})
    let answer
    const held = new Promise(resolve=>{ answer = resolve })
    await studio.route('**/api/connections',async route=>{ if (route.request().method()==='POST') await held; await route.continue() })
    await ferry.locator('.remove').click()
    await studio.locator('#agents [data-close]').click()
    await open()
    await ferry.waitFor()
    answer()
    await ferry.waitFor({state:'detached'})
    await studio.locator('#connectedNote',{hasText:copy.noConnections[0]}).waitFor()
    assert.equal(await works(approved[0]),401)
    assert.deepEqual(await connections(guest),[])
    await team(user,{action:'remove',id:invited.id,active:true})
    await team(user,{action:'remove',id:(await (await api.get('/api/team',{headers:user})).json()).members.find(m=>m.email===guest['x-test-user']).id,active:true})
  }
} finally { callback.close(); await browser.close() }

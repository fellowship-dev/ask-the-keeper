import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/app.js'
import {fixture} from './fixture.js'

const png = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(150000,7)])
const person = (role,mcp = false) => ({mcp,role,person:role+'@example.org',...(mcp && {agent:'Ferry Desk'})})

function site(t) {
  const all = fixture(t)
  const send = (bytes, {access, token, origin = 'https://guides.example'} = {}) => worker.fetch(
    new Request('https://guides.example/api/pictures',{method:'POST',body:bytes,
      headers:{origin,'content-type':'image/png',...(token && {authorization:'Bearer '+token})}}),all.env,access)
  const as = (role, body) => all.call('/api/pictures', body, undefined, undefined, person(role))
  return {...all, send, as}
}

test('a writer adds a picture, readers can open it and only a reviewer removes it', async t => {
  const {env, call, json, save, publish, send, as} = site(t)
  const {path} = await json(send(png,{access:person('writer')}))
  assert.match(path,/^\/media\/[0-9a-f]{32}\.png$/)
  assert.deepEqual(await json(send(png,{token:env.EDITOR_TOKEN})),{path},'the same picture is kept once')
  const shown = await call(path)
  assert.deepEqual([shown.status,shown.headers.get('content-type'),shown.headers.get('cache-control'),shown.headers.get('x-content-type-options')],
    [200,'image/png','public, max-age=3600','nosniff'])
  assert.match(shown.headers.get('content-security-policy'),/default-src 'none'; sandbox/)
  assert.ok(png.equals(Buffer.from(await shown.arrayBuffer())))
  // Every row fits one statement of a D1 backup.
  const {results} = await env.DB.prepare('SELECT length(data) AS size FROM pictures').all()
  assert.ok(results.length > 1 && results.every(row => row.size < 99000))

  const draft = await save({title:'Where is my pass?',body:'Open it.\n\n![A boarding pass]('+path+')',category:'Tickets'})
  const {pictures:[listed]} = await json(as('writer'))
  assert.deepEqual({...listed,time:0},{path,person:'writer@example.org',time:0,guides:['Where is my pass?']})
  const live = await publish(draft)
  // A guide counts once for a picture its text shows twice, and still counts while only readers see it.
  const other = await publish(await save({title:'Boarding',body:'![Pass]('+path+')\n\n![Again]('+path+')',category:'Tickets'}))
  await save({...other,body:'Show your pass.'})
  assert.deepEqual((await json(as('writer'))).pictures[0].guides.sort(),['Boarding','Where is my pass?'])
  assert.ok((await (await call('/a/'+live.slug)).text()).includes('src="'+path+'"'))
  assert.equal((await as('writer',{remove:path})).status,403)
  assert.equal((await call(path)).status,200)
  assert.deepEqual(await json(as('reviewer',{remove:path})),{pictures:[]})
  const gone = await call(path)
  assert.deepEqual([gone.status,gone.headers.get('cache-control')],[404,'no-store'])
  const again = await as('reviewer',{remove:path})
  assert.deepEqual([again.status,await again.json()],[404,{error:'Image unavailable.',code:'pictureGone'}])
  assert.equal((await as('reviewer',{remove:7})).status,400)
})

test('the agent key adds a picture and can neither list nor remove one', async t => {
  const {env, call, json, send, as} = site(t)
  const {path} = await json(send(png,{token:env.AGENT_TOKEN}))
  assert.equal((await call(path)).status,200)
  assert.equal((await json(as('reviewer'))).pictures[0].person,'agent-key')
  assert.equal((await call('/api/pictures',undefined,env.AGENT_TOKEN)).status,403)
  assert.equal((await call('/api/pictures',{remove:path},env.AGENT_TOKEN)).status,403)
  assert.equal((await call('/api/manage',undefined,env.AGENT_TOKEN)).status,401)
  assert.equal((await call(path)).status,200)
  // Fifty a day, so a job in a loop cannot fill the database. A person can go on, and so can the key a day later.
  const other = n => Buffer.concat([png.subarray(0,8),Buffer.from('picture '+n)])
  for (let n = 1; n < 50; n++) assert.equal((await send(other(n),{token:env.AGENT_TOKEN})).status,200)
  const large = Buffer.concat([png,Buffer.from('large')])
  assert.equal((await send(large,{token:env.AGENT_TOKEN})).status,429)
  assert.equal((await env.DB.prepare('SELECT COUNT(DISTINCT name) AS kept FROM pictures').first()).kept,50,'nothing of a refused picture stays')
  assert.deepEqual(await json(send(png,{token:env.AGENT_TOKEN})),{path},'one that is there already adds nothing')
  assert.equal((await send(other(50),{access:person('writer')})).status,200)
  await env.DB.prepare('UPDATE pictures SET time=time-86400000').run()
  assert.equal((await send(other(51),{token:env.AGENT_TOKEN})).status,200)
  for (const weak of ['short',env.EDITOR_TOKEN]) {
    env.AGENT_TOKEN = weak
    if (weak === 'short') assert.equal((await send(png,{token:weak})).status,401)
    else assert.equal((await call('/api/pictures',undefined,weak)).status,401,'one key for both roles opens neither')
  }
})

test('a picture needs a member, an image and a size that fits', async t => {
  const {env, call, send, json, as} = site(t)
  for (const options of [{},{token:'a'.repeat(33)},{access:person('reviewer',true)}]) assert.equal((await send(png,options)).status,401)
  assert.equal((await call('/api/pictures')).status,401)
  assert.equal((await send(png,{access:person('writer'),origin:'https://other.example'})).status,403)
  for (const other of ['<svg xmlns="http://www.w3.org/2000/svg"/>','GIF89a','<!doctype html>']) {
    assert.equal((await send(Buffer.from(other.padEnd(80)),{access:person('writer')})).status,400,other)
  }
  assert.equal((await send(Buffer.concat([png,Buffer.alloc(400000)]),{access:person('writer')})).status,413)
  assert.deepEqual(await json(as('writer')),{pictures:[]})
  assert.equal((await call('/media/')).status,404)
})

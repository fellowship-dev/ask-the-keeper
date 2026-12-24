import test from 'node:test'
import assert from 'node:assert/strict'
import {page} from '../src/consent.js'
import {consent} from '../public/copy.js'
import {shipped} from '../public/strings.js'

const site = {name:'Cove Ferry'}
const email = 'ana@example.org'
const local = {clientName:'Timetable helper',redirectHost:'127.0.0.1',redirectUri:'http://127.0.0.1:4100/callback',redirectIsLoopback:true}
const hosted = {clientName:'Timetable helper',redirectHost:'agents.example.org',redirectUri:'https://agents.example.org/callback',redirectIsLoopback:false}
// What a reader meets, one line per heading, paragraph, list item, button and summary.
const whole = ['search','reports','drafts','draftsLanguages','due','dueLanguages','checks','cancel','allow','details']
const lines = html => html.replace(/<title>.*<\/title>/,'').replace(/<\/(h1|p|li|summary|button)>|<br>/g,'\n').replace(/<[^>]+>/g,'')
  .split('\n').map(line => line.trim()).filter(Boolean)

test('the consent page says who, which app, what it can and cannot do and how it ends, then asks, with the technical facts closed', () => {
  const html = page({LOCALE:'en'},site,email,local,'handle-1')
  assert.deepEqual(lines(html),[
    'Connect an app to Cove Ferry?',
    'Signed in as ana@example.org',
    'An app that calls itself Timetable helper asks to do this in your name:',
    'Search published articles',
    'Read usage reports',
    'Read and save drafts',
    'List articles due for a check',
    'Record checks of published articles and changed sources',
    'It cannot publish, change branding or manage the team. It gets no access to your Google account, mail or files: this help center only uses your email address.',
    'The connection ends after 30 days. To end it sooner, disconnect it in the app or ask the owner of this help center. The app answers on this device, so allow it only if it is the one you just opened.',
    'Cancel',
    'Allow access',
    'Details',
    'Return to 127.0.0.1',
    'http://127.0.0.1:4100/callback',
    'Any local app could be listening on this port.',
    'Scope mcp. The app supplies its own name, and nothing verifies it.',
    'Each draft it saves and each check it records is stored with your email address, the app name and its reason.'
  ])
  assert.match(html,/<html lang="en">/)
  assert.match(html,/<title>Connect an app<\/title>/)
  assert.match(html,/<form id="login" class="consent" method="post" action="\/authorize">/)
  assert.match(html,/<input type="hidden" name="handle" value="handle-1">/)
  assert.equal(html.match(/class="primary"/g).length,1)
  assert.match(html,/<button class="primary" name="decision" value="approve">/)
  assert.match(html,/<details><summary>/)
  assert.ok(html.indexOf('</button></div>') < html.indexOf('<details>'))
  assert.doesNotMatch(html,/<script|undefined|\{\w+\}/)
})

test('a redirect to another host names the host before the choices and has no word about this device', () => {
  const shown = lines(page({LOCALE:'en'},site,email,hosted,'h'))
  assert.equal(shown[9],'The connection ends after 30 days. To end it sooner, disconnect it in the app or ask the owner of this help center. You then return to agents.example.org, so allow it only if you started this connection there.')
  assert.deepEqual(shown.slice(12,15),['Details','Return to agents.example.org','https://agents.example.org/callback'])
  assert.equal(shown.length,17)
  for (const key of ['local','loopback']) assert.ok(!shown.join(' ').includes(consent[key][0]),key)
})

test('the consent page speaks the default language of the site, and none of another', () => {
  const sites = [[{LOCALE:'en'},'en'],[{LOCALE:'es'},'es'],[{LOCALE:'en',LANGUAGES:'de'},'de'],[{LOCALE:'en',LANGUAGES:'es,en,de'},'es'],[{LOCALE:'es',LANGUAGES:'de,es'},'de']]
  for (const [env,lang] of sites) for (const app of [local,hosted]) {
    const html = page(env,site,email,app,'h')
    const several = env.LANGUAGES?.includes(',')
    const hidden = [several ? 'drafts' : 'draftsLanguages',several ? 'due' : 'dueLanguages',...app.redirectIsLoopback ? ['returns'] : ['local','loopback']]
    const column = shipped.indexOf(lang)
    assert.match(html,new RegExp('<html lang="'+lang+'">'))
    const shown = lines(html)
    for (const [key,texts] of Object.entries(consent)) {
      if (key === 'title') { assert.ok(html.includes('<title>'+texts[column]+'</title>')); continue }
      // A list item, a button and the summary are a line of their own. Every other string is part of one.
      const has = text => shown.some(line => whole.includes(key) ? line === text : line.includes(text))
      const [own,...others] = [texts[column],...texts.filter((_,i) => i !== column)].map(text => text.split(/\{\w+\}/)[0])
      assert.equal(has(own),!hidden.includes(key),lang+' '+key)
      for (const other of others) assert.ok(other === own || !has(other),lang+' '+key)
    }
  }
})

test('the app name, the site name, the address and the handle are escaped', () => {
  const bad = '<img src=x onerror=alert(1)>$&"'
  const html = page({LOCALE:'en'},{name:bad},bad,{...hosted,clientName:bad,redirectHost:bad,redirectUri:bad},bad)
  assert.doesNotMatch(html,/<img/)
  assert.equal(html.split('&lt;img src=x onerror=alert(1)&gt;$&amp;&quot;').length,8)
  assert.match(html,/<strong><bdi>&lt;img/)
})

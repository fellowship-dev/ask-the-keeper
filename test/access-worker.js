// Only this CI entry substitutes a fictional identity for Google's callback, and a slow list for a team's channel.
import {worker} from '../src/worker.js'
const app = worker(req=>req.headers.get('x-test-user'))
const channel = 'https://channel.example/hook', said = [], warned = []
console.warn = (...args) => { warned.push(args.join(' ')) }
const {fetch} = globalThis
globalThis.fetch = async (to,init) => {
  if (String(to)!==channel) return fetch(to,init)
  await new Promise(resolve=>setTimeout(resolve,1500))
  said.push(JSON.parse(init.body).text)
  return new Response('ok')
}

export default {
  fetch(req,env,ctx) {
    // KV can go on serving what was deleted, or fail to delete it. Asked to, this one does both.
    if (req.headers.has('x-test-kv-keeps')) {
      const {OAUTH_KV:kv} = env
      env = {...env,OAUTH_KV:{get:(...a)=>kv.get(...a),put:(...a)=>kv.put(...a),list:(...a)=>kv.list(...a),delete:async()=>{throw new Error('KV is unavailable')}}}
    }
    if (new URL(req.url).pathname==='/test/said') return Response.json(said)
    if (new URL(req.url).pathname==='/test/warned') return Response.json(warned.splice(0))
    return app.fetch(req,{...env,NOTICE_URL:channel,AGENT_TOKEN:req.headers.get('x-test-agent-token') ?? env.AGENT_TOKEN,
      PUBLIC_ORIGIN:req.headers.get('x-test-origin') ?? env.PUBLIC_ORIGIN,LOCALE:req.headers.get('x-test-language') || 'en',
      LANGUAGES:req.headers.get('x-test-languages') ?? env.LANGUAGES,
      REVIEW_DAYS:req.headers.get('x-test-check-days') ?? env.REVIEW_DAYS},ctx)
  }
}

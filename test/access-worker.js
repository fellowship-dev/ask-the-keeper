// Only this CI entry substitutes a fictional identity for Google's callback, and a slow list for a team's channel.
import {worker} from '../src/worker.js'
const app = worker(req=>req.headers.get('x-test-user'))
const channel = 'https://channel.example/hook', said = []
const {fetch} = globalThis
globalThis.fetch = async (to,init) => {
  if (String(to)!==channel) return fetch(to,init)
  await new Promise(resolve=>setTimeout(resolve,1500))
  said.push(JSON.parse(init.body).text)
  return new Response('ok')
}

export default {
  fetch(req,env,ctx) {
    if (new URL(req.url).pathname==='/test/said') return Response.json(said)
    return app.fetch(req,{...env,NOTICE_URL:channel,LOCALE:req.headers.get('x-test-language') || 'en',
      LANGUAGES:req.headers.get('x-test-languages') ?? env.LANGUAGES,
      REVIEW_DAYS:req.headers.get('x-test-check-days') ?? env.REVIEW_DAYS},ctx)
  }
}

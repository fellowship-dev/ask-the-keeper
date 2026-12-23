// Only this CI entry substitutes a fictional identity for Google's callback.
import {worker} from '../src/worker.js'
const app = worker(req=>req.headers.get('x-test-user'))

export default {
  fetch(req,env,ctx) {
    return app.fetch(req,{...env,LOCALE:req.headers.get('x-test-language') || 'en',
      LANGUAGES:req.headers.get('x-test-languages') ?? env.LANGUAGES,
      REVIEW_DAYS:req.headers.get('x-test-check-days') ?? env.REVIEW_DAYS},ctx)
  }
}

// Only this CI entry substitutes a fictional identity for Google's callback.
import {worker} from '../src/worker.js'
export default worker(req=>req.headers.get('x-test-user'))

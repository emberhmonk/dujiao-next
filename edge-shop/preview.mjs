import page from './public/index.html'
import worker from './worker.mjs'
import { storefront } from './storefront.mjs'
export default {
  scheduled: worker.scheduled,
  fetch(req,env) {
    return storefront(req,page) ?? worker.fetch(req,env)
  }
}

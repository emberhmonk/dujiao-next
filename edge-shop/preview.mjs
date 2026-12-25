import page from './public/index.html'
import worker from './worker.mjs'
export default {
  scheduled: worker.scheduled,
  fetch(req,env) {
    if (new URL(req.url).pathname==='/' && ['GET','HEAD'].includes(req.method)) {
      return new Response(req.method==='HEAD'?null:page,{headers:{
        'content-type':'text/html; charset=utf-8',
        'x-robots-tag':'noindex, nofollow',
        'content-security-policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        'cache-control':'no-store'
      }})
    }
    return worker.fetch(req,env)
  }
}

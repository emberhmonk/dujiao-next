import {api,scheduled} from './app.mjs'
import assets from '../.ui-build/assets.mjs'

const security={
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY',
  'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'permissions-policy':'camera=(), microphone=(), geolocation=()','strict-transport-security':'max-age=31536000'
}
export default {
  async fetch(req,env){
    const path=new URL(req.url).pathname
    let response
    if(path.startsWith('/api/'))response=await api(req,env)
    else if(['GET','HEAD'].includes(req.method)){
      const item=assets[path]||(/^\/(?:admin\/?|orders(?:\/[\da-f-]{36})?\/?)?$/.test(path)?assets['/edge.html']:null)
      if(item)response=new Response(req.method==='HEAD'?null:item.body,{headers:{'content-type':item.type+'; charset=utf-8','cache-control':path.startsWith('/assets/')?'public,max-age=31536000,immutable':'no-store'}})

    }
    response??=new Response('Not found',{status:404})
    const result=new Response(response.body,response)
    for(const [name,value] of Object.entries(security))result.headers.set(name,value)
    if(path.startsWith('/admin')||path.startsWith('/orders'))result.headers.set('x-robots-tag','noindex, nofollow')
    return result
  },
  scheduled
}

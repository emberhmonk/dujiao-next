import {api,scheduled} from './app.mjs'
import page from './page.html'
import style from './style.css'
import client from './client.txt'

const security={
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY',
  'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'permissions-policy':'camera=(), microphone=(), geolocation=()','strict-transport-security':'max-age=31536000'
}
export default {
  async fetch(req,env){
    const path=new URL(req.url).pathname
    let response
    if(path.startsWith('/api/'))response=await api(req,env)
    else if(['GET','HEAD'].includes(req.method)){
      let content,type
      if(path==='/assets/client.js'){content=client;type='text/javascript'}
      else if(path==='/assets/style.css'){content=style;type='text/css'}
      else if(/^\/(?:admin\/?|orders(?:\/[\da-f-]{36})?\/?)?$/.test(path)){content=page;type='text/html'}
      if(content)response=new Response(req.method==='HEAD'?null:content,{headers:{'content-type':type+'; charset=utf-8','cache-control':'no-store'}})
    }
    response??=new Response('Not found',{status:404})
    const result=new Response(response.body,response)
    for(const [name,value] of Object.entries(security))result.headers.set(name,value)
    if(path.startsWith('/admin')||path.startsWith('/orders'))result.headers.set('x-robots-tag','noindex, nofollow')
    return result
  },
  scheduled
}

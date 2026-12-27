import {api,scheduled} from './app.mjs'
import {compat} from './compat.mjs'
const security={
 'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY',
 'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https:; font-src 'self' data:; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
 'permissions-policy':'camera=(), microphone=(), geolocation=()','strict-transport-security':'max-age=31536000'
}
export default {
 async fetch(req,env){
  const path=new URL(req.url).pathname,isAdmin=env.SURFACE==='admin',adminAPI=/^\/api\/(v1\/)?admin\//.test(path)
  let response
  if(!isAdmin&&/^\/admin(?:\/|$)/.test(path))response=Response.redirect(env.ADMIN_SITE_URL+'/login',302)
  else if(path.startsWith('/api/')){
   if((adminAPI&&!isAdmin)||(isAdmin&&!adminAPI&&path!=='/api/v1/public/config'&&path!=='/api/health'))response=new Response('Not found',{status:404})
   else response=path.startsWith('/api/v1/')?await compat(req,env):await api(req,env)
  }else if(['GET','HEAD'].includes(req.method))response=await env.ASSETS.fetch(req)
  response??=new Response('Not found',{status:404})
  const result=new Response(response.body,response)
  for(const [key,value] of Object.entries(security))result.headers.set(key,value)
  if(isAdmin||path.includes('orders')||path==='/checkout')result.headers.set('x-robots-tag','noindex, nofollow')
  return result
 },scheduled
}

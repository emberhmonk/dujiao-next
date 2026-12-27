import {createHash, timingSafeEqual, randomBytes, pbkdf2Sync} from 'node:crypto'

export const hash = value => createHash('sha256').update(String(value)).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const equal = (a,b) => timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)))
export class AppError extends Error {
  constructor(code,status=400) { super(code); this.code=code; this.status=status }
}
export const fail = (code,status=400) => { throw new AppError(code,status) }
export function passwordHash(password,salt=randomBytes(16).toString('hex')) {
  return salt+':'+pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex')
}
export function checkPassword(password,encoded) {
  if(typeof password!=='string'||password.length>256||!encoded)return false
  return equal(passwordHash(password,encoded.split(':')[0]),encoded)
}
export async function seal(env,value,purpose) {
  const key=await crypto.subtle.importKey('raw',Buffer.from(env.APP_KEY,'base64'),'AES-GCM',false,['encrypt'])
  const iv=randomBytes(12)
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(purpose)},key,Buffer.from(JSON.stringify(value)))
  return iv.toString('base64')+'.'+Buffer.from(encrypted).toString('base64')
}
export async function unseal(env,value,purpose) {
  const [iv,data]=value.split('.')
  const key=await crypto.subtle.importKey('raw',Buffer.from(env.APP_KEY,'base64'),'AES-GCM',false,['decrypt'])
  return JSON.parse(Buffer.from(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64'),additionalData:Buffer.from(purpose)},key,Buffer.from(data,'base64'))).toString())
}
export async function boundedJSON(source,max=16384) {
  if(Number(source.headers.get('content-length'))>max)fail('too_large',413)
  if(!source.body)fail('invalid_json')
  const reader=source.body.getReader(); const chunks=[];let size=0
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail('too_large',413)}chunks.push(value)}
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch(e) { if(e instanceof AppError)throw e;fail('invalid_json') }
  finally { reader.releaseLock() }
}
export function sameOrigin(req) {
  if(req.headers.get('origin')!==new URL(req.url).origin)fail('origin_denied',403)
}
export async function limit(env,req,bucket,max,window=60000) {
  const now=Date.now(),start=Math.floor(now/window)*window
  const key=hash(env.APP_KEY+bucket+(req.headers.get('cf-connecting-ip')||'local'))+':'+start
  const row=await env.DB.prepare('INSERT INTO limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
    .bind(key,start+window).first()
  if(row.count>max)fail('rate_limited',429)
}
export async function audit(env,action,target='') {
  await env.DB.prepare('INSERT INTO audit(action,target,created) VALUES(?,?,?)').bind(action,target,Date.now()).run()
}
export function httpsURL(value) {
  let u;try{u=new URL(value)}catch{fail('invalid_url')}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!u.hostname.includes('.')||/^[\d.]+$/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))fail('invalid_url')
  return u.href.replace(/\/$/,'')
}

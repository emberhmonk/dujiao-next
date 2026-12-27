import {createRequire} from 'node:module'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {passwordHash} from './security.mjs'
const require=createRequire(import.meta.resolve('wrangler'))
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const dir=resolve(process.env.BUILD_DIR||'.live-build')
const modules=readdirSync(dir).filter(f=>f==='entry.js'||/\.(html|css|txt)$/.test(f)).map(f=>({type:f==='entry.js'?'ESModule':'Text',path:resolve(dir,f),contents:readFileSync(resolve(dir,f),'utf8')}))
modules.sort((a,b)=>a.type==='ESModule'?-1:b.type==='ESModule'?1:0)
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"dujiao",modules,modulesRoot:dir,compatibilityDate:'2026-12-17',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],assets:{routerConfig:{has_user_worker:true},directory:resolve('../frontend/admin/dist'),binding:'ASSETS',run_worker_first:true,assetConfig:{not_found_handling:'single-page-application'}},bindings:{SURFACE:'admin',PUBLIC_SITE_URL:'https://shop.example.com',ADMIN_SITE_URL:'https://admin.example.com',APP_KEY:Buffer.alloc(32,11).toString('base64'),ADMIN_PASSWORD_HASH:passwordHash('Runtime-Test-Password-2026')}}]}))
try{
 const db=await mf.getD1Database('DB');const schema=['001_initial.sql','002_nowpayments.sql'].map(name=>readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8')).join('\n');await db.batch(schema.split(';').filter(x=>x.trim()).map(x=>db.prepare(x)))
 for(const path of ['/','/login','/products','/api/health']){const r=await mf.dispatchFetch('https://shop.example.com'+path);assert.equal(r.status,200,path+' '+(r.status===200?'':await r.clone().text()));assert.equal(r.headers.get('x-frame-options'),'DENY')}
 assert.equal((await mf.dispatchFetch('https://shop.example.com/api/missing')).status,404)
 assert.equal((await mf.dispatchFetch('https://shop.example.com/api/admin/settings')).status,401)
 const post=(path,data,cookie)=>mf.dispatchFetch('https://shop.example.com'+path,{method:'POST',headers:{origin:'https://shop.example.com','content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(data)})
 const login=await post('/api/admin/login',{password:'Runtime-Test-Password-2026'});assert.equal(login.status,200,await login.clone().text());const cookie=login.headers.get('set-cookie').split(';')[0]
 let saved=await post('/api/admin/settings',{name:'Runtime Store',gatewayToken:'private-test-value'},cookie);assert.equal(saved.status,200,await saved.clone().text());assert.ok(!(await saved.text()).includes('private-test-value'))
 const store=await mf.dispatchFetch('https://shop.example.com/api/v1/public/config');const data=await store.json();assert.equal(data.data.brand.site_name,'Runtime Store');assert.equal((await mf.dispatchFetch('https://shop.example.com/api/shop')).status,404)
 const status=await mf.dispatchFetch('https://shop.example.com/api/admin/status',{headers:{cookie}});assert.equal(status.status,200)
 await post('/api/admin/logout',{},cookie);assert.equal((await mf.dispatchFetch('https://shop.example.com/api/admin/me',{headers:{cookie}})).status,401)
 console.log('Workers runtime: page routes, headers, D1, login, encrypted settings, secret redaction, logout passed')
}finally{await mf.dispose()}

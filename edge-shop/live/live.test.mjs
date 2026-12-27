import test from 'node:test'
import {createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {api,scheduled} from './app.mjs'
import {signature,units} from './gateway.mjs'
import {passwordHash,seal,unseal,token,hash} from './security.mjs'
import {saveSettings,settings,redacted} from './settings.mjs'
import {syncCatalog,fulfill} from './supplier.mjs'
import {sign} from '../upstream.mjs'

export function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./migrations/001_initial.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('./migrations/002_nowpayments.sql',import.meta.url),'utf8'))
 function prepare(query){let values=[];const stmt={bind(...args){values=args;return stmt},async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){const result=sql.prepare(query).run(...values);return {meta:{changes:result.changes}}}};return stmt}
 const env={DB:{prepare,async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts){try{out.push(await s.all())}catch(e){throw e}}sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}},APP_KEY:Buffer.alloc(32,7).toString('base64'),ADMIN_PASSWORD_HASH:passwordHash('Test-password-Strong-2026')}
 return {env,sql}
}
const origin='https://shop.example.com'
const req=(path,data,extra={})=>new Request(origin+path,{method:data===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',...extra},body:data===undefined?undefined:JSON.stringify(data)})
async function result(response){return (await response.json()).data}
const config={provider:'bepusdt',name:'Test shop',enabled:true,gateway:'https://pay.example.com',gatewayToken:'test-token',merchant:'123',merchantSecret:'test-secret',tron:'T'+'A'.repeat(33),arbitrum:'0x'+'a'.repeat(40),rate:'7'}
async function setup(){const f=fixture();await saveSettings(f.env,config);f.sql.prepare('INSERT INTO products(sku,product_id,title,category,spec,cost,price,stock,published,updated) VALUES(10,20,?,?,?,?,?,?,1,?)').run('Item','Group','Size',700,1000,20,Date.now());return f}
const gateway=async(url,opt)=>{assert.equal(url,config.gateway+'/api/v1/order/create-transaction');const b=JSON.parse(opt.body);assert.equal(b.signature,signature(b,config.gatewayToken));assert.ok(b.timeout<=300&&b.timeout>=120);return Response.json({status_code:200,data:{order_id:b.order_id,trade_id:'trade-'+b.order_id,fiat:'CNY',amount:b.amount,actual_amount:'1.428571',token:config.tron,payment_url:config.gateway+'/pay/'+b.order_id}})}
async function order(env,send=gateway){const id=crypto.randomUUID(),key=token();const r=await api(req('/api/orders',{id,token:key,sku:10,cents:1000,chain:'usdt.trc20'}),env,send);assert.equal(r.status,201);return {id,key,...await result(r)}}
function webhook(o,overrides={}){const b={order_id:o.id,trade_id:'trade-'+o.id,amount:10,actual_amount:1.428571,token:config.tron,block_transaction_id:'a'.repeat(64),status:2,...overrides};b.signature=signature(b,config.gatewayToken);return b}
const supplier=(o,fn)=>async(url,opt)=>{const u=new URL(url);assert.equal(u.origin,'https://haiwhao.com');assert.equal(opt.redirect,'error');const path=u.pathname;const ts=opt.headers['Dujiao-Next-Timestamp'];assert.equal(opt.headers['Dujiao-Next-Signature'],sign(config.merchantSecret,opt.method,path,ts,opt.body||''));return Response.json(await fn(path,opt))}

test('official signing vectors and exact decimal math',()=>{
 assert.equal(signature({order_id:'20220201030210321',amount:42,notify_url:'http://example.com/notify',redirect_url:'http://example.com/redirect'},'epusdt_password_xasddawqe'),'1cd4b52df5587cfb1968b0c0c6e156cd')
 assert.equal(sign('TESTKEY1234567890','POST','/api/v1/upstream/orders','1764900000','{"sku_id":12000000,"quantity":1,"downstream_order_no":"DN20261205001"}'),'bae72a8fefc2377cf33160bc9db5d72fb82653959ddc418c478617a37ec189ea')
 assert.equal(units('5.012000'),units('5.012'));assert.throws(()=>units('5.0120001'));assert.throws(()=>units('-1'))
})
test('secrets use authenticated encryption bound to purpose',async()=>{const {env}=fixture();const value=await seal(env,{secret:'private'},'order:1');assert.ok(!value.includes('private'));assert.deepEqual(await unseal(env,value,'order:1'),{secret:'private'});await assert.rejects(unseal(env,value,'order:2'))})
test('settings redact secrets and preserve blank secrets',async()=>{const {env}=await setup();const r=redacted(await settings(env));assert.equal(r.gatewayToken,undefined);assert.equal(r.merchantSecret,undefined);assert.equal(r.hasGatewayToken,true);await saveSettings(env,{gatewayToken:'',merchantSecret:''});assert.equal((await settings(env)).gatewayToken,config.gatewayToken);await assert.rejects(saveSettings(env,{gateway:'http://localhost'}))})
test('admin requires auth and same origin; passwords and sessions can rotate',async()=>{const {env}=fixture();assert.equal((await api(req('/api/admin/settings'),env)).status,401);assert.equal((await api(req('/api/admin/login',{password:'Test-password-Strong-2026'},{origin:'https://evil.example'}),env)).status,403);const login=await api(req('/api/admin/login',{password:'Test-password-Strong-2026'}),env);assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(login.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);assert.equal((await api(req('/api/admin/settings',undefined,{cookie}),env)).status,200);assert.equal((await api(req('/api/admin/password',{current:'Test-password-Strong-2026',password:'New-Strong-Password-2026'},{cookie}),env)).status,200);assert.equal((await api(req('/api/admin/me',undefined,{cookie}),env)).status,401);assert.equal((await api(req('/api/admin/login',{password:'New-Strong-Password-2026'}),env)).status,200)})
test('failed login rate limiting is persisted',async()=>{const {env}=fixture();for(let n=0;n<5;n++)assert.equal((await api(req('/api/admin/login',{password:'wrong'}),env)).status,401);assert.equal((await api(req('/api/admin/login',{password:'wrong'}),env)).status,429)})
test('unconfigured store cannot take payments',async()=>{const {env}=fixture();const r=await api(req('/api/orders',{id:crypto.randomUUID(),token:token(),sku:10,cents:1000,chain:'usdt.trc20'}),env,()=>{throw Error('must not call gateway')});assert.equal(r.status,503)})
test('payment window, order ownership and idempotent order creation',async()=>{const {env,sql}=await setup();let calls=0;const o=await order(env,async(...a)=>{calls++;return gateway(...a)});assert.equal(o.expires-o.created,300000);assert.equal((await api(req('/api/orders/'+o.id),env)).status,404);assert.equal((await api(req('/api/orders/'+o.id,undefined,{authorization:'Bearer '+o.key}),env)).status,200);const r=await api(req('/api/orders',{id:o.id,token:o.key,sku:10,cents:1000,chain:'usdt.trc20'}),env,()=>{calls++;throw Error()});assert.equal(r.status,200);assert.equal(calls,1);assert.equal(sql.prepare('SELECT count(*) AS n FROM orders').get().n,1)})
test('mismatched gateway snapshot is rejected',async()=>{const {env}=await setup();const r=await api(req('/api/orders',{id:crypto.randomUUID(),token:token(),sku:10,cents:1000,chain:'usdt.trc20'}),env,async()=>Response.json({status_code:200,data:{order_id:'wrong'}}));assert.equal(r.status,502)})
test('signed callbacks reject invalid amounts, addresses, references and hashes',async()=>{const {env,sql}=await setup();const o=await order(env);for(const patch of [{amount:9},{amount:11},{actual_amount:1.428570},{actual_amount:1.428572},{token:'other'},{trade_id:'wrong'},{block_transaction_id:''}]){const r=await api(req('/api/payments/bepusdt',webhook(o,patch)),env);assert.ok(r.status>=400);assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'pending')}const b=webhook(o);b.signature='invalid';assert.equal((await api(req('/api/payments/bepusdt',b),env)).status,403)})
test('valid payment is idempotent, transaction cannot pay two orders',async()=>{const {env,sql}=await setup();const o=await order(env);for(let i=0;i<2;i++){const r=await api(req('/api/payments/bepusdt',webhook(o)),env);assert.equal(r.status,200);assert.equal(await r.text(),'success')}assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'paid');const second=await order(env);const r=await api(req('/api/payments/bepusdt',webhook(second)),env);assert.equal(r.status,503);assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(second.id).state,'pending')})
test('late payment is recorded for review without releasing goods',async()=>{const {env,sql}=await setup();const o=await order(env);sql.prepare('UPDATE orders SET expires=? WHERE id=?').run(Date.now()-1,o.id);assert.equal((await api(req('/api/payments/bepusdt',webhook(o)),env)).status,200);assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'review')})
test('early callback is retried and never invents a payment snapshot',async()=>{const {env}=await setup();await order(env,async(url,opt)=>{const b=JSON.parse(opt.body);assert.equal((await api(req('/api/payments/bepusdt',webhook({id:b.order_id})),env)).status,503);return gateway(url,opt)})})
test('unpaid orders cannot invoke procurement',async()=>{const {env}=await setup();const o=await order(env);assert.equal(await fulfill(env,o.id,()=>{throw Error('must not procure')}),false)})
test('paid order procures once and delivers encrypted card to only its owner',async()=>{const {env,sql}=await setup();const o=await order(env);await api(req('/api/payments/bepusdt',webhook(o)),env);let purchases=0;const send=supplier(o,(path,opt)=>{
 if(path.endsWith('/products/20'))return {ok:true,product:{is_active:true,fulfillment_type:'auto',skus:[{id:10,is_active:true,price_amount:'7.00'}]}}
 if(path.endsWith('/orders')){purchases++;const b=JSON.parse(opt.body);assert.equal(b.downstream_order_no,o.id);assert.equal(b.quantity,1);return {ok:true,order_id:100}}
 return {ok:true,order_id:100,currency:'CNY',amount:'7.00',items:[{sku_id:10,quantity:1}],status:'completed',fulfillment:{status:'delivered',payload:'PRIVATE-CARD'}}
 });assert.equal(await fulfill(env,o.id,send),true);assert.equal(await fulfill(env,o.id,send),false);assert.equal(purchases,1);const stored=sql.prepare('SELECT * FROM orders WHERE id=?').get(o.id);assert.equal(stored.state,'delivered');assert.ok(!stored.delivery.includes('PRIVATE-CARD'));assert.equal((await result(await api(req('/api/orders/'+o.id,undefined,{authorization:'Bearer '+o.key}),env))).delivery,'PRIVATE-CARD');assert.equal((await api(req('/api/orders/'+o.id,undefined,{authorization:'Bearer '+token()}),env)).status,404)})
test('ambiguous supplier retry keeps downstream id and polls saved upstream id',async()=>{const {env,sql}=await setup();const o=await order(env);await api(req('/api/payments/bepusdt',webhook(o)),env);let creates=0,queries=0;const send=supplier(o,(path,opt)=>{if(path.includes('/products/'))return {ok:true,product:{is_active:true,fulfillment_type:'auto',skus:[{id:10,is_active:true,price_amount:'7.00'}]}};if(path.endsWith('/orders')){creates++;assert.equal(JSON.parse(opt.body).downstream_order_no,o.id);return {ok:true,order_id:100}}queries++;return {ok:true,order_id:100,currency:'CNY',amount:'7.00',items:[{sku_id:10,quantity:1}],status:queries>1?'completed':'paid',...(queries>1?{fulfillment:{status:'delivered',payload:'CARD'}}:{})}});await fulfill(env,o.id,send);sql.prepare('UPDATE orders SET next_at=0 WHERE id=?').run(o.id);await fulfill(env,o.id,send);assert.equal(creates,1);assert.equal(queries,2)})
test('catalog sync validates all pages before changing visibility',async()=>{const {env,sql}=await setup();const send=async url=>{const path=new URL(url).pathname;if(path.endsWith('ping'))return Response.json({ok:true,user_id:123,currency:'CNY'});if(path.endsWith('categories'))return Response.json({ok:true,categories:[]});return Response.json({ok:true,page:1,total:1,items:[]})};await assert.rejects(syncCatalog(env,send));assert.equal(sql.prepare('SELECT available FROM products WHERE sku=10').get().available,1)})
test('catalog sync preserves manual hiding and price while cost changes',async()=>{const {env,sql}=await setup();sql.exec('UPDATE products SET published=0');const send=async url=>{const path=new URL(url).pathname;if(path.endsWith('ping'))return Response.json({ok:true,user_id:123,currency:'CNY'});if(path.endsWith('categories'))return Response.json({ok:true,categories:[]});return Response.json({ok:true,page:1,total:1,items:[{id:20,is_active:true,fulfillment_type:'auto',title:{'zh-CN':'Updated'},skus:[{id:10,is_active:true,price_amount:'8.00',stock_quantity:10}]}]})};await syncCatalog(env,send);const p=sql.prepare('SELECT * FROM products').get();assert.equal(p.cost,800);assert.equal(p.price,1000);assert.equal(p.published,0);assert.equal(p.title,'Updated')})
test('cron expires orders and clears old sessions without making payments',async()=>{const {env,sql}=await setup();const o=await order(env);sql.prepare('UPDATE orders SET expires=0 WHERE id=?').run(o.id);await scheduled({cron:'* * * * *'},env,()=>{throw Error('no network expected')});assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'expired')})

const nowConfig={provider:'nowpayments',nowApiKey:'now-test-key',nowIpnSecret:'now-test-secret',nowTron:true,nowArbitrum:true}
const {nowSignature,verifyNowSignature}=await import('./nowpayments.mjs')
const nowGateway=async(url,opt)=>{
 assert.equal(url,'https://api.nowpayments.io/v1/payment');assert.equal(opt.headers['x-api-key'],nowConfig.nowApiKey)
 const b=JSON.parse(opt.body);assert.equal(b.price_currency,'cny');assert.equal(b.is_fixed_rate,true);assert.equal(b.ipn_callback_url,origin+'/api/payments/nowpayments')
 return Response.json({payment_id:'1234567890',order_id:b.order_id,payment_status:'waiting',price_amount:b.price_amount,price_currency:'cny',pay_currency:b.pay_currency,pay_amount:'1.428571',pay_address:config.tron,expiration_estimate_date:new Date(Date.now()+600000).toISOString()})
}
async function nowSetup(){const f=await setup();await saveSettings(f.env,nowConfig);return f}
function nowBody(o,patch={}){return {payment_id:1234567890,parent_payment_id:null,order_id:o.id,payment_status:'finished',price_amount:10,price_currency:'cny',pay_currency:'usdttrc20',pay_amount:1.428571,actually_paid:1.428571,pay_address:config.tron,fee:{currency:'usdttrc20',depositFee:0},...patch}}
const nowRequest=b=>req('/api/payments/nowpayments',b,{'x-nowpayments-sig':nowSignature(b,nowConfig.nowIpnSecret)})
test('NOWPayments canonicalization covers nested fields and rejects missing signatures',()=>{
 const body={z:1,a:{y:2,b:3}};const expected=createHmac('sha512','secret').update('{"a":{"b":3,"y":2},"z":1}').digest('hex')
 assert.equal(nowSignature(body,'secret'),expected);verifyNowSignature(body,expected,'secret');assert.throws(()=>verifyNowSignature(body,'','secret'));assert.throws(()=>verifyNowSignature(body,expected,'wrong'))
})
test('NOWPayments creates a fixed-rate payment, uses returned quote expiry and hides secrets',async()=>{
 const {env}=await nowSetup();const o=await order(env,nowGateway);assert.equal(o.provider,'nowpayments');assert.ok(o.expires-o.created>590000);assert.equal(o.payment_url,null);assert.equal(o.address,config.tron)
 const s=redacted(await settings(env));assert.equal(s.nowApiKey,undefined);assert.equal(s.nowIpnSecret,undefined);assert.equal(s.hasNowApiKey,true)
 await saveSettings(env,{nowApiKey:'',nowIpnSecret:''});assert.equal((await settings(env)).nowIpnSecret,nowConfig.nowIpnSecret)
 assert.equal((await api(req('/api/payments/bepusdt',webhook(o)),env)).status,404)
})
test('NOWPayments rejects invalid signatures and mismatched references, currency, address and parent deposits',async()=>{
 const {env,sql}=await nowSetup(),o=await order(env,nowGateway)
 assert.equal((await api(req('/api/payments/nowpayments',nowBody(o)),env)).status,403)
 for(const patch of [{payment_id:2},{price_amount:9},{price_currency:'usd'},{pay_currency:'usdcarb'},{pay_address:'wrong'},{parent_payment_id:9}]){
  assert.equal((await api(nowRequest(nowBody(o,patch)),env)).status,409)
  assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'pending')
 }
})
test('NOWPayments underpayment, overpayment, partial and intermediate states never deliver',async()=>{
 for(const patch of [{actually_paid:1},{actually_paid:2},{pay_amount:1},{payment_status:'partially_paid'},{payment_status:'confirmed'},{payment_status:'confirming'},{payment_status:'sending'}]){
  const {env,sql}=await nowSetup(),o=await order(env,nowGateway)
  assert.equal((await api(nowRequest(nowBody(o,patch)),env)).status,200)
  assert.equal(sql.prepare('SELECT tx FROM orders WHERE id=?').get(o.id).tx,null)
  assert.equal(await fulfill(env,o.id,()=>{throw Error('must not purchase')}),false)
 }
})
test('NOWPayments completed callback is idempotent and retains order-scoped credentials after rotation',async()=>{
 const {env,sql}=await nowSetup(),o=await order(env,nowGateway);await saveSettings(env,{nowIpnSecret:'rotated-secret'})
 for(let n=0;n<2;n++)assert.equal((await api(nowRequest(nowBody(o)),env)).status,200)
 assert.equal(sql.prepare('SELECT state,tx FROM orders WHERE id=?').get(o.id).state,'paid')
 assert.equal((await api(nowRequest(nowBody(o,{payment_status:'expired'})),env)).status,200)
 assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'paid')
})
test('NOWPayments missing IPN is reconciled by authenticated status polling',async()=>{
 const {env,sql}=await nowSetup(),o=await order(env,nowGateway)
 await scheduled({cron:'* * * * *'},env,async(url,opt)=>{
  if(url==='https://api.nowpayments.io/v1/payment/1234567890'){assert.equal(opt.headers['x-api-key'],nowConfig.nowApiKey);return Response.json(nowBody(o))}
  return Response.json({ok:false,error_code:'insufficient_balance'})
 })
 assert.equal(sql.prepare('SELECT tx FROM orders WHERE id=?').get(o.id).tx,'nowpayments:1234567890')
})
test('NOWPayments late settlement is held and ambiguous creation never makes a second payment',async()=>{
 const {env,sql}=await nowSetup(),o=await order(env,nowGateway)
 sql.prepare('UPDATE orders SET expires=0 WHERE id=?').run(o.id)
 await api(nowRequest(nowBody(o)),env);assert.equal(sql.prepare('SELECT state FROM orders WHERE id=?').get(o.id).state,'review')
 const id=crypto.randomUUID(),key=token(),b={id,token:key,sku:10,cents:1000,chain:'usdt.trc20'};let calls=0
 assert.equal((await api(req('/api/orders',b),env,()=>{calls++;throw Error('timeout')})).status,502)
 assert.equal((await api(req('/api/orders',b),env,()=>{calls++;throw Error('must not retry')})).status,200);assert.equal(calls,1)
})
test('batch markup is authenticated, rounded up in cents, and excludes stale or missing stock',async()=>{
 const {env,sql}=await setup();sql.exec('UPDATE products SET cost=701,stock=1,published=0')
 const b={skus:[10],markup:25,published:true}
 assert.equal((await api(req('/api/admin/products/batch',b),env)).status,401)
 const login=await api(req('/api/admin/login',{password:'Test-password-Strong-2026'}),env),cookie=login.headers.get('set-cookie').split(';')[0]
 assert.equal((await api(req('/api/admin/products/batch',b,{cookie,origin:'https://evil.example'}),env)).status,403)
 const data=await result(await api(req('/api/admin/products/batch',b,{cookie}),env));assert.equal(data.updated,1)
 assert.deepEqual({...sql.prepare('SELECT price,published FROM products').get()},{price:877,published:1})
 sql.exec('UPDATE products SET stock=0,price=1000,published=0')
 assert.equal((await result(await api(req('/api/admin/products/batch',b,{cookie}),env))).updated,0)
 assert.equal((await api(req('/api/admin/products/batch',{...b,markup:-1},{cookie}),env)).status,400)
})

const {default:entry}=await import('./entry.mjs')
const surfaceEnv=(env,surface)=>({...env,SURFACE:surface,PUBLIC_SITE_URL:origin,ADMIN_SITE_URL:'https://admin.example.com',ASSETS:{fetch:async()=>new Response(surface+' SPA')}})
test('separate surfaces reject cross-surface APIs and redirect legacy admin URLs',async()=>{
 const {env}=fixture(),store=surfaceEnv(env,'store'),admin=surfaceEnv(env,'admin')
 for(const p of ['/api/admin/me','/api/admin/settings','/api/v1/admin/authz/me'])assert.equal((await entry.fetch(req(p),store)).status,404)
 assert.equal((await entry.fetch(req('/api/orders',{}),admin)).status,404)
 assert.equal((await entry.fetch(req('/admin'),store)).headers.get('location'),'https://admin.example.com/login')
 assert.equal(await (await entry.fetch(req('/'),store)).text(),'store SPA')
 assert.equal(await (await entry.fetch(req('/products'),admin)).text(),'admin SPA')
 assert.equal((await entry.fetch(req('/api/missing'),store)).status,404)
})
test('original admin login uses real cookie session; SPA token cannot authorize',async()=>{
 const {env}=fixture(),admin=surfaceEnv(env,'admin')
 const login=await entry.fetch(req('/api/v1/admin/login',{username:'admin',password:'Test-password-Strong-2026'}),admin)
 assert.equal(login.status,200);assert.equal((await login.json()).data.token,'cookie-session')
 const cookie=login.headers.get('set-cookie').split(';')[0]
 assert.equal((await entry.fetch(req('/api/v1/admin/authz/me',undefined,{authorization:'Bearer cookie-session'}),admin)).status,401)
 const me=await entry.fetch(req('/api/v1/admin/authz/me',undefined,{cookie}),admin);assert.equal(me.status,200)
 assert.deepEqual((await me.json()).data.roles,['operator'])
 assert.equal((await entry.fetch(req('/api/v1/admin/login',{username:'other',password:'Test-password-Strong-2026'}),admin)).status,401)
 assert.equal((await entry.fetch(req('/api/v1/admin/login',{username:'admin',password:'Test-password-Strong-2026'},{origin:'https://attacker.example'}),admin)).status,403)
 await entry.fetch(req('/api/admin/logout',{}, {cookie}),admin)
 assert.equal((await entry.fetch(req('/api/v1/admin/authz/me',undefined,{cookie}),admin)).status,401)
})
test('original catalog adapter exposes only published fresh products with guest SKU and pagination',async()=>{
 const {env,sql}=await setup(),store=surfaceEnv(env,'store')
 const p=await entry.fetch(req('/api/v1/public/products?page_size=1'),store),b=await p.json()
 assert.equal(b.status_code,0);assert.equal(b.pagination.total,1);assert.equal(b.data[0].skus[0].id,10);assert.equal(b.data[0].price_amount,'10.00');assert.equal(b.data[0].purchase_type,'guest')
 assert.equal((await (await entry.fetch(req('/api/v1/public/products/10'),store)).json()).data.title['zh-CN'],'Item')
 assert.equal((await (await entry.fetch(req('/api/v1/public/categories'),store)).json()).data[0].name['zh-CN'],'Group')
 const config=(await (await entry.fetch(req('/api/v1/public/config'),store)).json()).data
 assert.equal(config.storefront_template,'classic');assert.ok(!JSON.stringify(config).includes('test-secret'))
 sql.exec('UPDATE products SET published=0');assert.equal((await entry.fetch(req('/api/v1/public/products/10'),store)).status,404)
})

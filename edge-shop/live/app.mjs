import {AppError,fail,hash,token,seal,unseal,checkPassword,passwordHash,boundedJSON,sameOrigin,limit,audit} from './security.mjs'
import {settings,publicSettings,redacted,saveSettings,ready} from './settings.mjs'
import {createPayment,validateCallback} from './gateway.mjs'
import {createNowPayment,verifyNowSignature,validateNowPayment,getNowPayment,testNow} from './nowpayments.mjs'
import {syncCatalog,upstream,fulfill} from './supplier.mjs'

const json=(data,status=200)=>Response.json({ok:status<400,data},{status,headers:{'cache-control':'no-store'}})
const uuid=value=>typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value)
const sessionCookie=req=>(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-dujiao=([\w-]{43})(?:;|$)/)?.[1]
async function authenticated(req,env) {
  const value=sessionCookie(req)
  if(!value)return false
  return !!await env.DB.prepare('SELECT hash FROM sessions WHERE hash=? AND expires>?').bind(hash(value),Date.now()).first()
}
async function body(req) {
  if(!(req.headers.get('content-type')||'').startsWith('application/json'))fail('invalid_json',415)
  const b=await boundedJSON(req)
  if(!b||typeof b!=='object'||Array.isArray(b))fail('invalid_json')
  return b
}
async function passwordRecord(env) {
  return (await env.DB.prepare('SELECT password_hash FROM admin_auth WHERE id=1').first())?.password_hash||env.ADMIN_PASSWORD_HASH
}
async function orderView(env,o,admin=false) {
  const state=o.state==='pending'&&Date.now()>=o.expires?'expired':o.state
  const result={provider:o.provider,id:o.id,title:o.title,cents:o.cents,chain:o.chain,state,created:o.created,expires:o.expires,
    amount:o.crypto_amount,address:o.address,payment_url:state==='pending'?o.payment_url:null,tx:o.tx,
    delivery:state==='delivered'?await unseal(env,o.delivery,'delivery:'+o.id):null}
  if(admin)Object.assign(result,{error:o.error,attempts:o.attempts,upstream_id:o.upstream_id})
  return result
}
async function ownedOrder(req,env,id) {
  const t=(req.headers.get('authorization')||'').replace(/^Bearer /,'')
  if(!/^[\w-]{43}$/.test(t))fail('not_found',404)
  const o=await env.DB.prepare('SELECT * FROM orders WHERE id=? AND access_hash=?').bind(id,hash(t)).first()
  if(!o)fail('not_found',404)
  return o
}
export async function callback(req,env) {
  const b=await body(req)
  if(!uuid(b.order_id))fail('not_found',404)
  const o=await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(b.order_id).first()
  if(!o||o.provider!=='bepusdt')fail('not_found',404)
  if(o.state==='creating'||!o.trade_id)fail('payment_not_ready',503)
  const secret=await unseal(env,o.payment_secret,'payment:'+o.id)
  if(!validateCallback(b,secret.token,o))return new Response('success')
  const tx=o.chain+':'+b.block_transaction_id.toLowerCase(),now=Date.now()
  if(o.tx&&o.tx!==tx)fail('payment_mismatch',409)
  if(o.tx===tx)return new Response('success')
  // Late notifications require an operator to verify the chain time before releasing goods.
  const next=now<o.expires&&o.state==='pending'?'paid':'review'
  await env.DB.prepare("UPDATE orders SET state=?,tx=?,paid=?,error=?,next_at=0 WHERE id=? AND tx IS NULL AND state IN ('pending','expired','payment_failed')")
    .bind(next,tx,now,next==='review'?'late_payment':'',o.id).run()
  return new Response('success',{headers:{'cache-control':'no-store'}})
}
export async function applyNowPayment(env,o,b) {
  const status=validateNowPayment(b,o),now=Date.now(),tx='nowpayments:'+o.trade_id
  if(o.tx){if(o.tx!==tx)fail('payment_mismatch',409);return}
  if(status==='finished'){
    const next=now<o.expires&&o.state==='pending'?'paid':'review'
    await env.DB.prepare("UPDATE orders SET state=?,tx=?,paid=?,error=?,next_at=0 WHERE id=? AND tx IS NULL AND state IN ('pending','expired','payment_failed','review')")
      .bind(next,tx,now,next==='review'?'late_payment':'',o.id).run()
  }else if(['amount_review','partially_paid','refunded','failed'].includes(status)){
    await env.DB.prepare("UPDATE orders SET state='review',error=? WHERE id=? AND tx IS NULL AND state IN ('pending','expired','payment_failed','review')").bind('now_'+status,o.id).run()
  }else if(status==='expired'){
    await env.DB.prepare("UPDATE orders SET state='expired' WHERE id=? AND tx IS NULL AND state='pending'").bind(o.id).run()
  }
}
export async function nowCallback(req,env) {
  const b=await body(req)
  if(!uuid(b.order_id))fail('not_found',404)
  const o=await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(b.order_id).first()
  if(!o||o.provider!=='nowpayments')fail('not_found',404)
  const secret=await unseal(env,o.payment_secret,'payment:'+o.id)
  verifyNowSignature(b,req.headers.get('x-nowpayments-sig'),secret.ipnSecret)
  if(o.state==='creating'||!o.trade_id)fail('payment_not_ready',503)
  await applyNowPayment(env,o,b)
  return new Response('OK',{headers:{'cache-control':'no-store'}})
}
export async function createOrder(req,env,send=fetch) {
  sameOrigin(req);await limit(env,req,'order',8,300000)
  const b=await body(req)
  if(!uuid(b.id)||typeof b.token!=='string'||!/^[\w-]{43}$/.test(b.token)||!Number.isSafeInteger(b.sku)||b.sku<=0||!['usdt.trc20','usdc.arbitrum'].includes(b.chain)||!Number.isSafeInteger(b.cents))fail('invalid_order')
  const old=await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(b.id).first()
  if(old){if(old.access_hash!==hash(b.token)||old.sku!==b.sku||old.chain!==b.chain)fail('order_conflict',409);return json(await orderView(env,old))}
  const s=await settings(env)
  if(!ready(s)||!publicSettings(s).chains.includes(b.chain))fail('not_configured',503)
  const now=Date.now(),expires=now+300000
  const [paymentSecret,supplierSecret]=await Promise.all([
    seal(env,s.provider==='nowpayments'?{apiKey:s.nowApiKey,ipnSecret:s.nowIpnSecret}:{token:s.gatewayToken},'payment:'+b.id),seal(env,{merchant:s.merchant,merchantSecret:s.merchantSecret},'supplier:'+b.id)])
  const o=await env.DB.prepare(`INSERT INTO orders(id,access_hash,sku,product_id,title,cost,cents,chain,created,expires,payment_secret,supplier_secret,provider)
    SELECT ?,?,p.sku,p.product_id,p.title,p.cost,p.price,?,?,?,?,?,? FROM products p
    WHERE p.sku=? AND p.published=1 AND p.available=1 AND p.price=? AND p.price>=p.cost AND p.updated>?
    AND p.stock>(SELECT count(*) FROM orders o WHERE o.sku=p.sku AND ((o.state IN ('creating','pending') AND o.expires>?) OR o.state IN ('paid','fulfilling','review')))
    ON CONFLICT(id) DO NOTHING RETURNING *`)
    .bind(b.id,hash(b.token),b.chain,now,expires,paymentSecret,supplierSecret,s.provider,b.sku,b.cents,now-1800000,now).first()
  if(!o)fail('out_of_stock',409)
  try {
    const payment=await (s.provider==='nowpayments'?createNowPayment:createPayment)(s,o,new URL(req.url).origin,send)
    await env.DB.prepare("UPDATE orders SET trade_id=?,crypto_amount=?,address=?,payment_url=?,expires=?,state='pending' WHERE id=? AND state='creating'")
      .bind(payment.trade_id,payment.crypto_amount,payment.address,payment.payment_url,payment.expires||expires,o.id).run()
  }catch(e){
    await env.DB.prepare("UPDATE orders SET state='payment_failed',error='gateway_failed' WHERE id=? AND state='creating'").bind(o.id).run()
    // Never recreate an ambiguous gateway request: BEpusdt would reset its payment window.
    fail(e instanceof AppError&&e.code==='payment_minimum'?'payment_minimum':'gateway_failed',502)
  }
  return json(await orderView(env,await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(o.id).first()),201)
}
async function adminRoute(req,env,path,send) {
  if(req.method==='POST')sameOrigin(req)
  if(path==='/api/admin/login'&&req.method==='POST'){
    await limit(env,req,'login',5,900000)
    const b=await body(req),encoded=await passwordRecord(env)
    if(!encoded)fail('not_configured',503)
    if(!checkPassword(b.password,encoded)){await audit(env,'login.failed');fail('invalid_login',401)}
    const value=token()
    await env.DB.prepare('INSERT INTO sessions VALUES(?,?)').bind(hash(value),Date.now()+28800000).run()
    await audit(env,'login.success')
    return Response.json({ok:true,data:{}},{headers:{'cache-control':'no-store','set-cookie':'__Host-dujiao='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800'}})
  }
  if(!await authenticated(req,env))fail('unauthorized',401)
  if(path==='/api/admin/me'&&req.method==='GET')return json({username:'admin'})
  if(path==='/api/admin/logout'&&req.method==='POST'){
    await env.DB.prepare('DELETE FROM sessions WHERE hash=?').bind(hash(sessionCookie(req))).run()
    return Response.json({ok:true,data:{}},{headers:{'set-cookie':'__Host-dujiao=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'}})
  }
  if(path==='/api/admin/password'&&req.method==='POST'){
    const b=await body(req)
    if(!checkPassword(b.current,await passwordRecord(env)))fail('invalid_login',401)
    if(typeof b.password!=='string'||b.password.length<14||b.password.length>128)fail('weak_password')
    await env.DB.batch([env.DB.prepare('INSERT INTO admin_auth VALUES(1,?) ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash').bind(passwordHash(b.password)),env.DB.prepare('DELETE FROM sessions')])
    await audit(env,'password.changed');return json({})
  }
  if(path==='/api/admin/settings'){
    if(req.method==='GET')return json(redacted(await settings(env)))
    if(req.method==='POST')return json(await saveSettings(env,await body(req)))
  }
  if(path==='/api/admin/status'&&req.method==='GET'){
    const r=await env.DB.batch([env.DB.prepare('SELECT * FROM sync_status WHERE id=1'),env.DB.prepare('SELECT state,count(*) AS count FROM orders GROUP BY state'),env.DB.prepare('SELECT count(*) AS count FROM products WHERE published=1 AND available=1'),env.DB.prepare('SELECT action,target,created FROM audit ORDER BY id DESC LIMIT 20')])
    return json({sync:r[0].results[0],orders:r[1].results,products:r[2].results[0].count,audit:r[3].results})
  }
  if(path==='/api/admin/payment/test'&&req.method==='POST')return json(await testNow(await settings(env),send))
  if(path==='/api/admin/upstream/test'&&req.method==='POST'){
    const r=await upstream(await settings(env),send)('ping')
    await audit(env,'upstream.test');return json({user_id:r.user_id,currency:r.currency,balance:r.balance})
  }
  if(path==='/api/admin/sync'&&req.method==='POST'){
    const r=await syncCatalog(env,send);await audit(env,'products.sync');return json(r)
  }
  if(path==='/api/admin/products'&&req.method==='GET')return json((await env.DB.prepare('SELECT * FROM products ORDER BY updated DESC,sku LIMIT 2000').all()).results)
  if(path==='/api/admin/products/batch'&&req.method==='POST'){
    const b=await body(req)
    if(!Array.isArray(b.skus)||!b.skus.length||b.skus.length>2000||new Set(b.skus).size!==b.skus.length||b.skus.some(x=>!Number.isSafeInteger(x)||x<=0)||!Number.isInteger(b.markup)||b.markup<0||b.markup>1000||typeof b.published!=='boolean')fail('invalid_price')
    const result=await env.DB.prepare('UPDATE products SET price=CAST((cost*(100+?)+99)/100 AS INTEGER),published=? WHERE sku IN (SELECT value FROM json_each(?)) AND available=1 AND stock>0 AND updated>? RETURNING sku')
      .bind(b.markup,b.published?1:0,JSON.stringify(b.skus),Date.now()-1800000).all()
    await audit(env,'products.batch',String(result.results.length));return json({updated:result.results.length})
  }
  const product=path.match(/^\/api\/admin\/products\/(\d+)$/)
  if(product&&req.method==='POST'){
    const b=await body(req),price=b.price
    if(!Number.isSafeInteger(price)||price<=0||price>100000000||typeof b.published!=='boolean')fail('invalid_price')
    const r=await env.DB.prepare('UPDATE products SET price=?,published=? WHERE sku=? AND cost<=? RETURNING sku').bind(price,b.published?1:0,Number(product[1]),price).first()
    if(!r)fail('invalid_price',409)
    await audit(env,'product.update',product[1]);return json(r)
  }
  if(path==='/api/admin/orders'&&req.method==='GET')return json((await env.DB.prepare('SELECT id,title,cents,chain,state,created,expires,error,attempts,upstream_id FROM orders ORDER BY created DESC LIMIT 200').all()).results)
  const order=path.match(/^\/api\/admin\/orders\/([\w-]+)(\/retry)?$/)
  if(order){
    if(req.method==='GET'&&!order[2]){
      const o=await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(order[1]).first()
      if(!o)fail('not_found',404)
      await audit(env,'order.view',o.id);return json(await orderView(env,o,true))
    }
    if(req.method==='POST'&&order[2]){
      const b=await body(req)
      if(b.confirm!==true)fail('confirmation_required')
      const r=await env.DB.prepare("UPDATE orders SET state='paid',next_at=0,lock_until=0,attempts=0 WHERE id=? AND tx IS NOT NULL AND state IN ('review','fulfilling','paid') AND lock_until<? RETURNING id").bind(order[1],Date.now()).first()
      if(!r)fail('invalid_order',409)
      await audit(env,'fulfillment.approved',r.id);return json(r)
    }
  }
  fail('not_found',404)
}
export async function api(req,env,send=fetch) {
  try {
    const u=new URL(req.url),path=u.pathname
    if(path==='/api/health'&&req.method==='GET'){await env.DB.prepare('SELECT id FROM sync_status LIMIT 1').first();return json({status:'ok',service:'dujiao-cloudflare'})}
    if(path.startsWith('/api/admin/'))return await adminRoute(req,env,path,send)
    if(path==='/api/payments/nowpayments'&&req.method==='POST')return await nowCallback(req,env)
    if(path==='/api/payments/bepusdt'&&req.method==='POST')return await callback(req,env)
    if(path==='/api/shop'&&req.method==='GET'){
      const s=await settings(env),p=await env.DB.prepare('SELECT sku,title,category,spec,price,stock,images FROM products WHERE published=1 AND available=1 AND stock>0 AND price>=cost AND updated>? ORDER BY category,sku LIMIT 2000').bind(Date.now()-1800000).all()
      return json({...publicSettings(s),products:p.results})
    }
    if(path==='/api/orders'&&req.method==='POST')return await createOrder(req,env,send)
    const m=path.match(/^\/api\/orders\/([\w-]+)$/)
    if(m&&req.method==='GET')return json(await orderView(env,await ownedOrder(req,env,m[1])))
    fail('not_found',404)
  }catch(e){
    const known=e instanceof AppError
    if(!known)console.error(JSON.stringify({event:'request.failed',error:e?.name||'Error'}))
    return Response.json({ok:false,error:known?e.code:'service_unavailable'},{status:known?e.status:503,headers:{'cache-control':'no-store'}})
  }
}
export async function scheduled(event,env,send=fetch) {
  const now=Date.now()
  if(event.cron==='*/10 * * * *'){
    const s=await settings(env)
    if(s.merchant&&s.merchantSecret)try{await syncCatalog(env,send)}catch{console.error(JSON.stringify({event:'catalog.sync_failed'}))}
    return
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE orders SET state='expired' WHERE state='pending' AND expires<=?").bind(now),
    env.DB.prepare("UPDATE orders SET state='payment_failed',error='gateway_timeout' WHERE state='creating' AND expires<=?").bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(now),env.DB.prepare('DELETE FROM limits WHERE expires<?').bind(now),
    env.DB.prepare('DELETE FROM audit WHERE created<?').bind(now-90*86400000)])
  // Recover missed IPNs without performing upstream purchases in the webhook's response window.
  const pending=await env.DB.prepare("SELECT * FROM orders WHERE provider='nowpayments' AND trade_id IS NOT NULL AND tx IS NULL AND state IN ('pending','expired','review') AND created>? AND next_at<=? ORDER BY next_at,created LIMIT 3").bind(now-7*86400000,now).all()
  for(const o of pending.results){
    await env.DB.prepare('UPDATE orders SET next_at=? WHERE id=?').bind(now+60000,o.id).run()
    try{const secret=await unseal(env,o.payment_secret,'payment:'+o.id);await applyNowPayment(env,o,await getNowPayment(o,secret,send))}catch{console.error(JSON.stringify({event:'payment.reconcile_failed'}))}
  }
  const orders=await env.DB.prepare("SELECT id FROM orders WHERE state IN ('paid','fulfilling') AND next_at<=? AND lock_until<? ORDER BY next_at LIMIT 3").bind(now,now).all()
  for(const o of orders.results)await fulfill(env,o.id,send)
}

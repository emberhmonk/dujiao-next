import test from 'node:test'
import assert from 'node:assert/strict'
import worker,{reserve,match,fulfill} from './worker.mjs'
import {database} from './local.mjs'
import {sign,client,sync} from './upstream.mjs'
test('signature matches merchant example',()=>{
 assert.equal(sign('TESTKEY1234567890','POST','/api/v1/upstream/orders','1764900000','{"sku_id":12000000,"quantity":1,"downstream_order_no":"DN20261205001"}'),'bae72a8fefc2377cf33160bc9db5d72fb82653959ddc418c478617a37ec189ea')
})
test('HTTP 200 failure rejected',async()=>{
 const api=client({MERCHANT_ID:'1',SECRET:'test'},async()=>Response.json({ok:false,error_code:'payment_failed'}))
 await assert.rejects(api('orders',{}),/payment_failed/)
})
test('291 unique slots then stop',async()=>{
 const db=database()
 const a=await Promise.all(Array.from({length:291},()=>reserve(db,1,670)))
 assert.equal(new Set(a.map(x=>x.amount)).size,291)
 assert.ok(a.every(x=>+x.amount>=5.01&&+x.amount<=5.30))
 assert.equal(await reserve(db,1,670),null)
})
test('reject wrong time, amount, token, address, unconfirmed or reused transactions',async()=>{
 const db=database(), o=await reserve(db,1,670,1000)
 const t={confirmed:true,success:true,network:'tron-mainnet',to:'dest',contract:'token',hash:'a'.repeat(64),time:2000,units:o.amount.replace('.','')+'000'}
 for(const change of [{time:999},{time:301000},{units:t.units+'1'},{confirmed:false},{contract:'other'},{to:'wrong'},{success:false}]){
 assert.equal(await match(db,{...t,...change},'dest','token'),null)
 }
 const paid=await match(db,t,'dest','token')
 assert.equal(paid.id,o.id)
 const other=await reserve(db,1,670,1000)
 assert.equal(await match(db,{...t,units:other.amount.replace('.','')+'000'},'dest','token'),null)
 const api=async(path,body)=>{
 if(body)assert.equal(body.downstream_order_no,o.id)
 return {order_id:7,currency:'CNY',amount:'33.50',items:[{sku_id:1,quantity:1}],status:'completed',fulfillment:{status:'delivered',payload:'TEST'}}
 }
 assert.equal(await fulfill(db,api,paid),true)
 assert.equal(await fulfill(db,api,paid),false)
})
test('access token required',async()=>{
 const env={DB:database(),RATE:'6.70'}
 const call=(path,opts)=>worker.fetch(new Request('https://demo.test/api/v1/preview/orders'+path,opts),env)
 const {data}=await (await call('',{method:'POST',headers:{'content-type':'application/json'},body:'{"sku":1}'})).json()
 assert.equal((await call('/'+data.id)).status,404)
 assert.equal((await call('/'+data.id,{headers:{authorization:'Bearer '+data.token}})).status,200)
})
test('failed catalog sync keeps existing rows',async()=>{
 const db=database()
 const page={page:1,total:1,items:[{is_active:true,fulfillment_type:'auto',title:{'zh-CN':'Test'},skus:[{id:234,is_active:true,stock_status:'in_stock',stock_quantity:25,price_amount:'3.00'}]}]}
 await sync(db,async()=>page)
 await assert.rejects(sync(db,async()=>({...page,items:[]})))
 assert.equal(db.sql.prepare('SELECT active FROM products WHERE sku=234').get().active,1)
})
test('cron expires only due orders and accepts delayed confirmation within original window',async()=>{
 const db=database(), o=await reserve(db,1,670,1000)
 await reserve(db,1,670,1001)
 for(let i=0;i<2;i++)await worker.scheduled({scheduledTime:301000},{DB:db})
 assert.deepEqual(db.sql.prepare('SELECT state FROM orders ORDER BY created').all().map(r=>r.state),['expired','pending'])
 const tx={confirmed:true,success:true,network:'tron-mainnet',to:'dest',contract:'token',hash:'b'.repeat(64),time:301000,units:o.amount.replace('.','')+'000'}
 assert.equal(await match(db,tx,'dest','token'),null)
 assert.equal((await match(db,{...tx,time:300999},'dest','token')).id,o.id)
})
test('health checks both D1 tables without exposing orders',async()=>{
 const res=await worker.fetch(new Request('https://demo.test/api/health'),{DB:database()})
 assert.deepEqual(await res.json(),{ok:true,mode:'preview'})
})
test('scheduled import only reads the supplier and never publishes wholesale prices',async t=>{
 const db=database()
 let calls=0
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls++
   assert.equal(opts.method,'GET')
   assert.equal(url,'https://haiwhao.com/api/v1/upstream/products?page=1&page_size=20')
   return Response.json({ok:true,total:1,page:1,items:[{is_active:true,fulfillment_type:'auto',
    title:{'zh-CN':'Hidden SKU'},skus:[{id:300,price_amount:'8.88',is_active:true,stock_status:'in_stock',stock_quantity:28}]}]})
 })
 const env={DB:db,MERCHANT_ID:'test',SECRET:'test'}
 await worker.scheduled({scheduledTime:60000},env)
 await worker.scheduled({scheduledTime:600000},{DB:db})
 assert.equal(calls,0)
 await worker.scheduled({scheduledTime:600000},env)
 assert.equal(calls,1)
 assert.equal(db.sql.prepare('SELECT cents FROM products WHERE sku=300').get().cents,888)
 assert.equal(await reserve(db,300,670),null)
 const catalog=await worker.fetch(new Request('https://example.test/api/v1/public/products'),env)
 assert.doesNotMatch(await catalog.text(),/Hidden SKU/)
})

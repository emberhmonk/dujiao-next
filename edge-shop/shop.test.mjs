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
test('supplier reads are private, atomic and require an approved retail price',async t=>{
 const db=database(),env={DB:db,'haiwhao.com':'123',secret:'test'}
 let broken=false
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls.push(url)
   if(url.endsWith('/ping'))return Response.json({ok:true,user_id:123,currency:'CNY'})
   if(url.endsWith('/categories'))return Response.json({ok:true,categories:[{id:5,name:{'zh-CN':'软件'}}]})
   assert.equal(opts.method,'GET')
   assert.equal(url,'https://haiwhao.com/api/v1/upstream/products?page=1&page_size=100')
   if(broken)throw Error()
   return Response.json({ok:true,total:1,page:1,items:[{id:50,category_id:5,is_active:true,fulfillment_type:'auto',
    title:{'zh-CN':'Hidden SKU'},skus:[{id:300,price_amount:'8.88',is_active:true,stock_status:'in_stock',stock_quantity:28}]}]})
 })
 const now=Date.now()
 await worker.scheduled({scheduledTime:now},{DB:db})
 assert.equal(calls.length,0)
 await worker.scheduled({scheduledTime:now},env)
 assert.equal(calls.length,3)
 assert.equal(db.sql.prepare('SELECT cost FROM supplier_items WHERE sku=300').get().cost,888)
 const list=async()=> (await worker.fetch(new Request('https://example.test/api/v1/public/products'),env)).text()
 assert.doesNotMatch(await list(),/Hidden SKU/)
 assert.equal(await reserve(db,300,670),null)
 db.sql.exec('INSERT INTO retail(sku,product_id,price) VALUES(300,50,950)')
 await worker.scheduled({scheduledTime:now+600000},env)
 assert.match(await list(),/Hidden SKU/)
 assert.doesNotMatch(await list(),/8\.88/)
 assert.equal(await reserve(db,300,670,now,'8.88'),null)
 assert.ok(await reserve(db,300,670,now,'9.50'))
 broken=true
 await worker.scheduled({scheduledTime:now+1200000},env)
 assert.match(await list(),/Hidden SKU/)
 assert.ok(calls.every(url=>!url.includes('orders')))
})
test('25% markup rounds up to cents, keeps quotes private and respects fixed prices',()=>{
 const {sql}=database()
 const insert=sql.prepare("INSERT INTO supplier_items VALUES(?,10,1,?,5,'{}')")
 insert.run(100,1000)
 insert.run(101,101)
 assert.deepEqual(sql.prepare('SELECT price FROM retail_quotes ORDER BY sku').all().map(r=>r.price),[1250,127])
 assert.equal(sql.prepare('SELECT count(*) n FROM retail').get().n,0)
 sql.exec('INSERT INTO retail SELECT sku,product_id,price,1 FROM retail_quotes WHERE sku=100')
 sql.exec('INSERT INTO retail(sku,product_id,price) VALUES(101,10,200)')
 sql.exec('DELETE FROM supplier_items')
 insert.run(100,2000)
 insert.run(101,102)
 const prices=()=>sql.prepare('SELECT price FROM retail ORDER BY sku').all().map(r=>r.price)
 assert.deepEqual(prices(),[2500,200])
 sql.exec('UPDATE pricing_settings SET markup_percent=30')
 assert.deepEqual(prices(),[2600,200])
})

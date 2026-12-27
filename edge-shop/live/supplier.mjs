import {sign,cents} from '../upstream.mjs'
import {boundedJSON,seal,unseal,AppError,fail} from './security.mjs'
import {settings} from './settings.mjs'

const id=n=>Number.isSafeInteger(n)&&n>0
const label=x=>String(x?.['zh-CN']||x?.['en-US']||x?.['zh-TW']||'').slice(0,160)
export function upstream(s,send=fetch) {
  if(!s.merchant||!s.merchantSecret)fail('not_configured',409)
  return async (route,body)=>{
    const path='/api/v1/upstream/'+route,method=body||route==='ping'?'POST':'GET'
    const raw=body?JSON.stringify(body):'',time=String(Math.floor(Date.now()/1000))
    const response=await send('https://haiwhao.com'+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json',
      'Dujiao-Next-Api-Key':s.merchant,'Dujiao-Next-Timestamp':time,'Dujiao-Next-Signature':sign(s.merchantSecret,method,path,time,raw)},body:method==='POST'?raw:undefined})
    const r=await boundedJSON(response,2*1024*1024)
    if(!response.ok||r.ok!==true){
      const code=['insufficient_balance','invalid_api_key','invalid_signature','user_disabled','sku_not_found','sku_inactive','product_not_found','insufficient_stock','quantity_limit_exceeded','rate_limit_exceeded'].includes(r.error_code)?r.error_code:'upstream_unavailable'
      throw new AppError(code,502)
    }
    return r
  }
}
export async function syncCatalog(env,send=fetch) {
  const now=Date.now(),s=await settings(env),api=upstream(s,send)
  const lease=now+240000
  const lock=await env.DB.prepare('UPDATE sync_status SET lock_until=? WHERE id=1 AND lock_until<? RETURNING id').bind(lease,now).first()
  if(!lock)fail('sync_busy',409)
  try {
    const ping=await api('ping')
    if(String(ping.user_id)!==s.merchant||ping.currency!=='CNY')fail('upstream_account_mismatch',502)
    const groups=(await api('categories')).categories
    if(!Array.isArray(groups))fail('catalog_invalid',502)
    const categories=new Map(groups.map(g=>[g.id,label(g.name)]))
    const seen=new Set(),skus=new Set(),rows=[];let total
    for(let page=1;page<=20;page++){
      const r=await api('products?page='+page+'&page_size=100')
      total??=r.total
      if(!Number.isSafeInteger(total)||total<0||total>2000||r.total!==total||r.page!==page||!Array.isArray(r.items)||r.items.length>100)fail('catalog_invalid',502)
      for(const p of r.items){
        if(!id(p.id)||seen.has(p.id))fail('catalog_invalid',502)
        seen.add(p.id)
        // This serverless storefront sells only automatic SKUs without buyer forms.
        if(!p.is_active||p.fulfillment_type!=='auto'||Object.keys(p.manual_form_schema||{}).length)continue
        if(!Array.isArray(p.skus))fail('catalog_invalid',502)
        for(const sku of p.skus){
          if(!id(sku.id)||skus.has(sku.id))fail('catalog_invalid',502)
          skus.add(sku.id)
          if(!sku.is_active)continue
          const cost=cents(sku.price_amount),stock=sku.stock_quantity
          if(!cost||!Number.isSafeInteger(stock)||stock<0)fail('catalog_invalid',502)
          const spec=Object.values(sku.spec_values||{}).map(String).join(' · ').slice(0,150)
          if(rows.length>=5000)fail('catalog_invalid',502)
          rows.push([sku.id,p.id,label(p.title)||String(p.slug||p.id),categories.get(p.category_id)||'',spec,cost,Math.ceil(cost*(100+s.markup)/100),stock,now,JSON.stringify((Array.isArray(p.images)?p.images:[]).filter(x=>typeof x==='string'&&x.length<2000&&/^https:\/\//.test(x)).slice(0,6))])
        }
      }
      if(seen.size===total)break
      if(!r.items.length||seen.size>total)fail('catalog_invalid',502)
    }
    if(seen.size!==total)fail('catalog_invalid',502)
    // Publish only a fully validated snapshot. Preserve operator visibility and fixed retail prices.
    const statements=[env.DB.prepare('UPDATE sync_status SET lock_until=CASE WHEN lock_until=? AND lock_until>? THEN lock_until ELSE -1 END WHERE id=1').bind(lease,Date.now()),env.DB.prepare('UPDATE products SET available=0')]
    for(let i=0;i<rows.length;i+=50)statements.push(env.DB.prepare(`INSERT INTO products(sku,product_id,title,category,spec,cost,price,stock,updated,images)
      SELECT value->>0,value->>1,value->>2,value->>3,value->>4,value->>5,value->>6,value->>7,value->>8,value->>9 FROM json_each(?) WHERE 1
      ON CONFLICT(sku) DO UPDATE SET product_id=excluded.product_id,title=excluded.title,category=excluded.category,
      spec=excluded.spec,cost=excluded.cost,stock=excluded.stock,images=excluded.images,updated=excluded.updated,available=1,
      published=CASE WHEN products.product_id=excluded.product_id THEN products.published ELSE 0 END`).bind(JSON.stringify(rows.slice(i,i+50))))
    statements.push(env.DB.prepare("UPDATE sync_status SET checked=?,synced=?,status='ok',lock_until=0 WHERE id=1 AND lock_until=?").bind(now,now,lease))
    // A long request that lost its lease must never overwrite a newer sync.
    const current=await env.DB.prepare('SELECT lock_until FROM sync_status WHERE id=1').first()
    if(current.lock_until!==lease||Date.now()>=lease)fail('sync_busy',409)
    await env.DB.batch(statements)
    return {products:seen.size,skus:rows.length}
  }catch(e){
    await env.DB.prepare('UPDATE sync_status SET checked=?,status=?,lock_until=0 WHERE id=1 AND lock_until=?').bind(now,e instanceof AppError?e.code:'upstream_unavailable',lease).run()
    throw e
  }
}
export async function fulfill(env,orderId,send=fetch) {
  const now=Date.now(),lease=now+90000
  const order=await env.DB.prepare("UPDATE orders SET state='fulfilling',lock_until=?,attempts=attempts+1 WHERE id=? AND state IN ('paid','fulfilling') AND next_at<=? AND lock_until<? RETURNING *").bind(lease,orderId,now,now).first()
  if(!order)return false
  let upstreamId=order.upstream_id
  try {
    const credentials=await unseal(env,order.supplier_secret,'supplier:'+order.id)
    const api=upstream(credentials,send)
    if(!upstreamId){
      const p=(await api('products/'+order.product_id)).product
      const sku=p.skus?.find(x=>x.id===order.sku)
      if(!p.is_active||!sku?.is_active||p.fulfillment_type!=='auto'||cents(sku.price_amount)!==order.cost)fail('price_or_stock_changed',409)
      const r=await api('orders',{sku_id:order.sku,quantity:1,downstream_order_no:order.id,trace_id:order.id})
      if(!id(r.order_id))fail('upstream_order_invalid',502)
      upstreamId=r.order_id
      await env.DB.prepare("UPDATE orders SET upstream_id=? WHERE id=? AND lock_until=? AND state='fulfilling'").bind(upstreamId,order.id,lease).run()
    }
    const r=await api('orders/'+upstreamId)
    if(r.order_id!==upstreamId||r.currency!=='CNY'||cents(r.amount)!==order.cost||r.items?.length!==1||r.items[0].sku_id!==order.sku||r.items[0].quantity!==1)fail('upstream_order_invalid',409)
    const f=r.fulfillment
    if(r.status==='completed'&&f?.status==='delivered'&&typeof f.payload==='string'&&f.payload.length>0&&f.payload.length<=100000){
      const delivery=await seal(env,f.payload,'delivery:'+order.id)
      await env.DB.prepare("UPDATE orders SET state='delivered',delivery=?,error='',lock_until=0 WHERE id=? AND lock_until=? AND state='fulfilling'").bind(delivery,order.id,lease).run()
      return true
    }
    if(['cancelled','refunded','failed'].includes(r.status))fail('upstream_order_invalid',409)
    await env.DB.prepare("UPDATE orders SET next_at=?,lock_until=0,error='awaiting_supplier' WHERE id=? AND lock_until=? AND state='fulfilling'").bind(now+60000,order.id,lease).run()
  }catch(e){
    const code=e instanceof AppError?e.code:'upstream_unavailable'
    const permanent=['price_or_stock_changed','upstream_order_invalid','invalid_api_key','invalid_signature','user_disabled','sku_not_found','sku_inactive','product_not_found','insufficient_stock','quantity_limit_exceeded'].includes(code)
    const state=permanent||order.attempts>=10?'review':'fulfilling'
    await env.DB.prepare("UPDATE orders SET state=?,next_at=?,lock_until=0,error=? WHERE id=? AND lock_until=? AND state='fulfilling'").bind(state,now+Math.min(3600000,60000*2**Math.min(order.attempts,6)),code,order.id,lease).run()
  }
  return false
}

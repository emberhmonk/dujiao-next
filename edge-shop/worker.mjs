import {expire,health} from './lifecycle.mjs'
import {createHash} from 'node:crypto'
import {cents,purchase,client,sync} from './upstream.mjs'
const hash=x=>createHash('sha256').update(x).digest('hex')
const json=(data,status=200,extra={})=>Response.json({status_code:status===200?0:status,msg:status===200?'ok':'请求未完成',data,...extra},
  {status,headers:{'cache-control':'no-store'}})
const fmt=m=>(m/1000).toFixed(3)
export async function reserve(db,sku,rate,now=Date.now()){
  const product=await db.prepare("SELECT * FROM products WHERE active=1 AND stock>0 AND sku=? AND source='demo'").bind(sku).first()
  if(!product||rate<=0) return null
  const base=Math.ceil(product.cents*1000/rate)
  const id=crypto.randomUUID(), token=crypto.randomUUID(), expires=now+300000
  // A unique index covers even expired orders. Never recycle an ambiguous value.
  const start=crypto.getRandomValues(new Uint32Array(1))[0]%291
  const result=await db.prepare(`WITH RECURSIVE seq(n) AS (
    SELECT 0 UNION ALL SELECT n+1 FROM seq WHERE n<290
  ), candidates AS (SELECT ?+10+((?+n)%291) AS amount FROM seq)
  INSERT INTO orders(id,access_hash,sku,cents,rate,milli,created,expires)
  SELECT ?,?,?,?,?,amount,?,? FROM candidates
  WHERE NOT EXISTS(SELECT 1 FROM orders WHERE milli=amount)
  LIMIT 1 ON CONFLICT(milli) DO NOTHING RETURNING milli`)
    .bind(base,start,id,hash(token),sku,product.cents,rate,now,expires).first()
  return result?{id,token,expires,amount:fmt(result.milli),demo:true}:null
}
// Internal only. Input must come from a trusted chain adapter, never an HTTP body.
export async function match(db,t,address,contract){
  if(!address||!contract||t.confirmed!==true||t.success!==true||t.network!=='tron-mainnet'||
    t.to!==address||t.contract!==contract||!Number.isSafeInteger(t.time)||
    !/^[0-9a-f]{64}$/.test(t.hash)||typeof t.units!=='string'||!/^\d{1,16}$/.test(t.units)||
    BigInt(t.units)%1000n!==0n) return null
  return db.prepare(`UPDATE OR IGNORE orders SET state='verified',tx=?
    WHERE milli=? AND state IN ('pending','expired') AND created<=? AND expires>? RETURNING *`)
    .bind(t.hash,Number(BigInt(t.units)/1000n),t.time,t.time).first()
}
export async function fulfill(db,api,order){
  const r=await purchase(api,order)
  if(!r.delivery) return false
  const saved=await db.prepare(`UPDATE orders SET state='delivered',upstream_id=?,delivery=?
    WHERE id=? AND state='verified' AND tx=? RETURNING id`).bind(r.id,r.delivery,order.id,order.tx).first()
  return !!saved
}
export default {
  async scheduled(event,env){
    await expire(env.DB,event.scheduledTime)
    // Keep imported wholesale prices private. No orders from the preview.
    if(env.MERCHANT_ID && env.SECRET && Math.floor(event.scheduledTime/60000)%10===0){
      await sync(env.DB,client(env))
    }
  },
  async fetch(req,env){
    try {
      if(new URL(req.url).pathname==='/api/health' && req.method==='GET') return await health(env.DB)
      return await route(req,env)
    } catch {
      console.error('Preview request failed')
      return json(null,503)
    }
  }
}

async function route(req,env){
  const url=new URL(req.url), path=url.pathname, db=env.DB
  if(path==='/api/v1/public/products'&&req.method==='GET'){
    const {results}=await db.prepare("SELECT sku,title,cents,stock FROM products WHERE active=1 AND stock>0 AND source='demo'").all()
    return json(results.map(p=>({id:p.sku,title:{'zh-CN':p.title},price_amount:(p.cents/100).toFixed(2),stock_quantity:p.stock})),200,
      {pagination:{page:1,page_size:20,total:results.length,total_page:1}})
  }
  if(path==='/api/v1/preview/orders'&&req.method==='POST'){
    if(req.headers.get('content-type')!=='application/json') return json(null,415)
    const body=await req.json().catch(()=>null)
    if(!Number.isSafeInteger(body?.sku)) return json(null,400)
    const order=await reserve(db,body.sku,cents(env.RATE))
    return json(order,order?200:409)
  }
  if(path.startsWith('/api/v1/preview/orders/')&&req.method==='GET'){
    const key=req.headers.get('authorization')||''
    if(!key.startsWith('Bearer ')) return json(null,404)
    const o=await db.prepare('SELECT sku,state,expires,milli,delivery FROM orders WHERE id=? AND access_hash=?')
      .bind(path.split('/').pop(),hash(key.slice(7))).first()
    if(!o) return json(null,404)
    return json({sku:o.sku,state:o.state==='pending'&&Date.now()>=o.expires?'expired':o.state,expires:o.expires,
      amount:fmt(o.milli),delivery:o.state==='delivered'?o.delivery:null})
  }
  return json(null,404)
}

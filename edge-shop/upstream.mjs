import {createHash,createHmac} from 'node:crypto'
export function sign(secret,method,path,time,raw){
  const digest=createHash('md5').update(raw).digest('hex')
  return createHmac('sha256',secret).update([method,path.split('?')[0],time,digest].join('\n')).digest('hex')
}
export function client(env,send=fetch){
  if(!env.MERCHANT_ID || !env.SECRET) throw Error('Missing credentials')
  return async (route,body)=>{
    const path='/api/v1/upstream/'+route
    const method=body||route==='ping'?'POST':'GET', raw=body?JSON.stringify(body):''
    const time=String(Math.floor(Date.now()/1000))
    let signature
    try{signature=sign(env.SECRET,method,path,time,raw)}catch{throw Error('signing')}
    const res=await send('https://haiwhao.com'+path,{
      method,redirect:'manual',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json','Dujiao-Next-Api-Key':env.MERCHANT_ID,
        'Dujiao-Next-Timestamp':time,'Dujiao-Next-Signature':signature},
      body:body?raw:undefined
    })
    const data=await res.json().catch(()=>{throw Error('http_'+res.status+'_nonjson')})
    if(!res.ok || data.ok!==true) throw Error(data.error_code||'Upstream failed')
    return data
  }
}
export function cents(value){
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(String(value))) throw Error('Invalid price')
  const [i,d='']=String(value).split('.')
  return Number(i)*100+Number(d.padEnd(2,'0'))
}
// Only automatic, single-unit items without customer data in this milestone.
export async function sync(db,api){
  const rows=new Map()
  let total,seen=0
  for(let page=1;page<=20;page++){
    const r=await api('products?page='+page+'&page_size=20')
    total??=r.total
    if(!Number.isSafeInteger(total)||r.total!==total||r.page!==page||(!r.items.length&&total)) throw Error('Incomplete catalog')
    seen+=r.items.length
    for(const p of r.items){
      if(!p.is_active||p.fulfillment_type!=='auto'||Object.keys(p.manual_form_schema||{}).length) continue
      for(const s of p.skus){
        if(!s.is_active||!['in_stock','low_stock'].includes(s.stock_status)||!(s.stock_quantity>0)) continue
        if(!Number.isSafeInteger(s.id)||s.id<=2||rows.has(s.id)) throw Error('Invalid SKU')
        const title=[p.title['zh-CN']||p.slug,...Object.values(s.spec_values||{})].join(' · ')
        rows.set(s.id,db.prepare(`INSERT INTO products(sku,title,cents,stock,source) VALUES(?,?,?,?,'api')
          ON CONFLICT(sku) DO UPDATE SET title=excluded.title,cents=excluded.cents,
          stock=excluded.stock,active=1,source='api'`).bind(s.id,title,cents(s.price_amount),s.stock_quantity))
      }
    }
    if(seen===total) break
  }
  if(seen!==total) throw Error('Incomplete catalog')
  await db.batch([db.prepare("UPDATE products SET active=0 WHERE source='api'"),...rows.values()])
}
export async function purchase(api,order){
  if(order.state!=='verified'||!order.tx) throw Error('Payment required')
  const r=await api('orders',{sku_id:order.sku,quantity:1,downstream_order_no:order.id})
  if(!Number.isSafeInteger(r.order_id)||r.order_id<=0) throw Error('Missing ID')
  const result=await api('orders/'+r.order_id)
  if(result.order_id!==r.order_id||result.currency!=='CNY'||cents(result.amount)!==order.cents||
    result.items?.length!==1||result.items[0].sku_id!==order.sku||result.items[0].quantity!==1)
    throw Error('Manual review')
  const f=result.fulfillment
  return {id:r.order_id,delivery:result.status==='completed'&&f?.status==='delivered'&&typeof f.payload==='string'?f.payload:null}
}

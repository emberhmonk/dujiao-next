import {client,cents} from './upstream.mjs'

const title=value=>String(value?.['zh-CN']||value?.en||'').replace(/[<>]/g,'').slice(0,160)
const validId=n=>Number.isSafeInteger(n)&&n>0
const safeImage=url=>typeof url==='string'&&url.startsWith('https://haiwhao.com/assets/')&&url.length<500

export async function refresh(env,now,send=fetch){
  const db=env.DB
  const MERCHANT_ID=(env.MERCHANT_ID||env['haiwhao.com']||'').trim()
  const SECRET=(env.SECRET||env.secret||'').trim()
  if(!MERCHANT_ID||!SECRET)return
  const last=await db.prepare('SELECT checked,status FROM supplier_status WHERE id=1').first()
  if(last&&now-last.checked<(last.status==='ok'?600000:180000))return
  let stage='credentials'
  try{
    if(!/^\d+$/.test(MERCHANT_ID))throw Error()
    const api=client({MERCHANT_ID,SECRET},send)
    stage='ping'
    const ping=await api('ping')
    if(String(ping.user_id)!==MERCHANT_ID) throw Error('account_mismatch')
    if(ping.currency!=='CNY')throw Error('currency_mismatch')
    stage='categories'
    const groups=(await api('categories')).categories
    const names=new Map(groups.map(g=>[g.id,title(g.name)]))
    stage='products'
    let total
    const seen=new Set(),rows=new Map()
    for(let page=1;page<=20;page++){
      const result=await api('products?page='+page+'&page_size=100')
      total??=result.total
      if(result.page!==page||!Number.isSafeInteger(total)||result.total!==total||!Array.isArray(result.items))throw Error()
      for(const p of result.items){
        if(!validId(p.id)||seen.has(p.id))throw Error()
        seen.add(p.id)
        if(!p.is_active||p.fulfillment_type!=='auto'||Object.keys(p.manual_form_schema||{}).length||!title(p.title))continue
        for(const s of p.skus){
          if(!s.is_active||!['in_stock','low_stock'].includes(s.stock_status)||!validId(s.stock_quantity))continue
          if(!validId(s.id)||rows.has(s.id))throw Error()
          const cost=cents(s.price_amount)
          if(!cost)continue
          const info={name:title(p.title),category:names.get(p.category_id)||'其他',
            image:p.images?.find(safeImage)||'',spec:Object.values(s.spec_values||{}).map(String).join(' · ').replace(/[<>]/g,'').slice(0,100)}
          rows.set(s.id,[s.id,p.id,Number(p.category_id)||0,cost,s.stock_quantity,JSON.stringify(info)])
        }
      }
      if(seen.size===total)break
      if(!result.items.length)throw Error()
    }
    if(seen.size!==total)throw Error()
    stage='save'
    const batch=[db.prepare('DELETE FROM supplier_items')]
    const data=Array.from(rows.values())
    for(let i=0;i<data.length;i+=25){
      batch.push(db.prepare(`INSERT INTO supplier_items SELECT value->>0,value->>1,value->>2,
        value->>3,value->>4,value->>5 FROM json_each(?)`).bind(JSON.stringify(data.slice(i,i+25))))
    }
    batch.push(db.prepare("UPDATE products SET active=0 WHERE source='api'"))
    batch.push(db.prepare(`INSERT INTO products(sku,title,cents,stock,source)
      SELECT s.sku,json_extract(s.info,'$.name'),r.price,s.stock,'api'
      FROM supplier_items s JOIN retail r ON r.sku=s.sku AND r.product_id=s.product_id
      WHERE s.sku>2 AND r.price>=s.cost
      ON CONFLICT(sku) DO UPDATE SET title=excluded.title,cents=excluded.cents,stock=excluded.stock,active=1
      WHERE products.source='api'`))
    batch.push(db.prepare("INSERT OR REPLACE INTO supplier_status VALUES(1,?,'ok',?,?,?)").bind(now,now,total,rows.size))
    await db.batch(batch)
  }catch(e){
    const code=/^http_\d{3}_nonjson$/.test(e.message)||['signing','account_mismatch','currency_mismatch','invalid_signature','timestamp_expired','invalid_api_key','rate_limit_exceeded','user_disabled'].includes(e.message)?e.message:stage+'_'+(e.name==='TimeoutError'?'timeout':e.name==='TypeError'?'network':'invalid')
    await db.prepare("INSERT INTO supplier_status(id,checked,status) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,status=excluded.status").bind(now,code).run()
  }
}

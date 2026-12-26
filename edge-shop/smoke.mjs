import assert from 'node:assert/strict'
const call=(path,options)=>fetch('http://127.0.0.1:8787'+path,options)
assert.equal((await (await call('/api/health')).json()).mode,'preview')
assert.match(await (await call('/')).text(),/chion.cc/)
const list=(await (await call('/api/v1/public/products')).json()).data
assert.ok(list.length)
const path='/api/v1/preview/orders'
const response=await call(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku:list[0].id})})
assert.equal(response.status,200)
const {data:o}=await response.json()
assert.equal(o.demo,true)
const url=path+'/'+o.id
assert.equal((await call(url)).status,404)
const result=await call(url,{headers:{Authorization:'Bearer '+o.token}})
assert.equal((await result.json()).data.amount,o.amount)
const cron=await call('/cdn-cgi/local/scheduled?cron=*+*+*+*+*')
assert.equal(cron.status,200)
console.log('Local preview OK: assets, D1, order, access control, cron',await cron.text())
for (const [route,view] of [
 ['/','home'],['/products','catalog'],['/products/1','detail'],
 ['/checkout/1','checkout'],['/orders','history'],['/orders/'+o.id,'order']
]) {
  const page=await call(route)
  assert.equal(page.status,200)
  assert.ok((await page.text()).includes('data-view="'+view+'"'))
}
assert.equal((await call('/products/999')).status,404)

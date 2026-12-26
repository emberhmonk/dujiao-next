import {createHash} from 'node:crypto'
import {boundedJSON,equal,fail} from './security.mjs'
export function signature(data,secret) {
  const text=Object.keys(data).filter(k=>k!=='signature'&&data[k]!==null&&data[k]!==undefined&&data[k]!=='').sort().map(k=>{
    if(!['string','number','boolean'].includes(typeof data[k]))fail('invalid_signature')
    return k+'='+String(data[k])
  }).join('&')
  return createHash('md5').update(text+secret).digest('hex')
}
export function units(value,precision=6) {
  const m=String(value).match(/^(\d{1,10})(?:\.(\d{1,8}))?$/)
  if(!m||(m[2]||'').slice(precision).replace(/0/g,''))fail('invalid_amount')
  return BigInt(m[1])*10n**BigInt(precision)+BigInt((m[2]||'').slice(0,precision).padEnd(precision,'0'))
}
export async function createPayment(s,order,origin,send=fetch) {
  const address=order.chain==='usdt.trc20'?s.tron:s.arbitrum
  const timeout=Math.floor((order.expires-Date.now())/1000)
  if(timeout<120)fail('expired',409)
  const data={order_id:order.id,amount:order.cents/100,fiat:'CNY',trade_type:order.chain,address,
    name:order.title.slice(0,80),timeout,notify_url:origin+'/api/payments/bepusdt',redirect_url:origin+'/orders/'+order.id}
  if(s.rate)data.rate=s.rate
  data.signature=signature(data,s.gatewayToken)
  const response=await send(s.gateway+'/api/v1/order/create-transaction',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json'},body:JSON.stringify(data)})
  const result=await boundedJSON(response,65536)
  const d=result.data
  if(!response.ok||result.status_code!==200||!d||d.order_id!==order.id||typeof d.trade_id!=='string'||d.trade_id.length>128||!d.trade_id||d.token!==address||units(d.amount,2)!==BigInt(order.cents)||units(d.actual_amount)<=0n||d.fiat!=='CNY')fail('gateway_invalid',502)
  let payment;try{payment=new URL(d.payment_url)}catch{fail('gateway_invalid',502)}
  if(payment.protocol!=='https:'||payment.origin!==new URL(s.gateway).origin||payment.username||payment.password)fail('gateway_invalid',502)
  return {trade_id:d.trade_id,crypto_amount:String(d.actual_amount),address:d.token,payment_url:payment.href}
}
export function validateCallback(body,secret,order) {
  if(!equal(String(body.signature||'').toLowerCase(),signature(body,secret)))fail('invalid_signature',403)
  if(body.order_id!==order.id||body.trade_id!==order.trade_id)fail('invalid_payment',409)
  if(Number(body.status)!==2)return false
  if(units(body.amount,2)!==BigInt(order.cents)||units(body.actual_amount)!==units(order.crypto_amount)||body.token!==order.address)fail('payment_mismatch',409)
  if(typeof body.block_transaction_id!=='string'||!/^(0x)?[a-fA-F0-9]{64}$/.test(body.block_transaction_id))fail('invalid_payment',409)
  return true
}

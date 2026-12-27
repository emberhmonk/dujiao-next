import {createHmac} from 'node:crypto'
import {boundedJSON,equal,fail} from './security.mjs'
import {units} from './gateway.mjs'

const base='https://api.nowpayments.io/v1'
export const currencies={'usdt.trc20':'usdttrc20','usdc.arbitrum':'usdcarb'}
const reference=x=>(typeof x==='string'&&/^\d{1,20}$/.test(x))||(Number.isSafeInteger(x)&&x>0)
// NOWPayments' documented recursive canonicalization, including nested fee objects.
export function nowSignature(body,secret) {
  const sort=value=>Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]&&typeof value[key]==='object'?sort(value[key]):value[key]]))
  return createHmac('sha512',secret).update(JSON.stringify(sort(body))).digest('hex')
}
export function verifyNowSignature(body,signature,secret) {
  if(typeof signature!=='string'||!/^[a-fA-F0-9]{128}$/.test(signature)||!equal(signature.toLowerCase(),nowSignature(body,secret)))fail('invalid_signature',403)
}
async function request(route,key,data,send) {
  const response=await send(base+route,{method:data?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'x-api-key':key,'content-type':'application/json'},...(data?{body:JSON.stringify(data)}:{})})
  const result=await boundedJSON(response,65536)
  if(!response.ok)fail(result.code==='AMOUNT_MINIMAL_ERROR'?'payment_minimum':'gateway_failed',502)
  return result
}
export async function testNow(s,send=fetch) {
  if(!s.nowApiKey)fail('not_configured',409)
  const result=await request('/currencies',s.nowApiKey,null,send)
  if(!Array.isArray(result.currencies))fail('gateway_invalid',502)
  const chains=[s.nowTron?'usdt.trc20':null,s.nowArbitrum?'usdc.arbitrum':null].filter(Boolean)
  if(chains.some(chain=>!result.currencies.includes(currencies[chain])))fail('currency_unavailable',409)
  return {provider:'nowpayments',chains}
}
export async function createNowPayment(s,order,origin,send=fetch) {
  const result=await request('/payment',s.nowApiKey,{price_amount:(order.cents/100).toFixed(2),price_currency:'cny',pay_currency:currencies[order.chain],
    order_id:order.id,order_description:order.title.slice(0,80),ipn_callback_url:origin+'/api/payments/nowpayments',is_fixed_rate:true,is_fee_paid_by_user:false},send)
  if(!reference(result.payment_id)||result.order_id!==order.id||result.price_currency!=='cny'||units(result.price_amount,2)!==BigInt(order.cents)||result.pay_currency!==currencies[order.chain]||units(result.pay_amount)<=0n||result.payment_status!=='waiting')fail('gateway_invalid',502)
  const validAddress=order.chain==='usdt.trc20'?/^T[1-9A-HJ-NP-Za-km-z]{33}$/:/^0x[\da-fA-F]{40}$/
  if(typeof result.pay_address!=='string'||!validAddress.test(result.pay_address)||result.payin_extra_id)fail('gateway_invalid',502)
  // The fixed-rate quote has a shorter lifetime than the chain payment. Never invent a five-minute gateway expiry.
  const expires=Date.parse(result.expiration_estimate_date)
  if(!Number.isFinite(expires)||expires<=Date.now()||expires>Date.now()+86400000)fail('gateway_invalid',502)
  return {trade_id:String(result.payment_id),crypto_amount:String(result.pay_amount),address:result.pay_address,payment_url:null,expires}
}
export function validateNowPayment(body,order) {
  if(!reference(body.payment_id)||String(body.payment_id)!==order.trade_id||body.order_id!==order.id||body.price_currency!=='cny'||units(body.price_amount,2)!==BigInt(order.cents)||body.pay_currency!==currencies[order.chain]||body.pay_address!==order.address)fail('payment_mismatch',409)
  // Re-deposits and wrong-asset recoveries must never automatically purchase another card.
  if(body.parent_payment_id!==null&&body.parent_payment_id!==undefined)fail('payment_mismatch',409)
  const status=body.payment_status
  if(!['waiting','confirming','confirmed','sending','partially_paid','finished','failed','refunded','expired'].includes(status))fail('invalid_payment',409)
  if(status==='finished'&&(units(body.pay_amount)!==units(order.crypto_amount)||units(body.actually_paid)!==units(order.crypto_amount)))return 'amount_review'
  return status
}
export async function getNowPayment(order,secret,send=fetch) {
  if(!reference(order.trade_id))fail('invalid_payment',409)
  return request('/payment/'+order.trade_id,secret.apiKey,null,send)
}

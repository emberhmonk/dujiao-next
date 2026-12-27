import {seal,unseal,fail,httpsURL,audit} from './security.mjs'
export const defaults={name:'Dujiao',support:'',enabled:false,markup:25,rate:'',gateway:'',gatewayToken:'',tron:'',arbitrum:'',merchant:'',merchantSecret:'',provider:'nowpayments',nowApiKey:'',nowIpnSecret:'',nowTron:true,nowArbitrum:false}
export async function settings(env) {
  const row=await env.DB.prepare('SELECT sealed FROM config WHERE id=1').first()
  return row?{...defaults,...await unseal(env,row.sealed,'config')}:{...defaults}
}
export function publicSettings(s) {
  return {name:s.name,support:s.support,provider:s.provider,enabled:ready(s),chains:ready(s)?[s.provider==='nowpayments'?(s.nowTron?'usdt.trc20':null):(s.tron?'usdt.trc20':null),s.provider==='nowpayments'?(s.nowArbitrum?'usdc.arbitrum':null):(s.arbitrum?'usdc.arbitrum':null)].filter(Boolean):[]}
}
export const ready=s=>!!(s.enabled&&s.merchant&&s.merchantSecret&&(s.provider==='nowpayments'?(s.nowApiKey&&s.nowIpnSecret&&(s.nowTron||s.nowArbitrum)):(s.gateway&&s.gatewayToken&&(s.tron||s.arbitrum))))
export function redacted(s) {const copy={...s};delete copy.nowApiKey;delete copy.nowIpnSecret;delete copy.gatewayToken;delete copy.merchantSecret;return {...copy,hasNowApiKey:!!s.nowApiKey,hasNowIpnSecret:!!s.nowIpnSecret,hasGatewayToken:!!s.gatewayToken,hasMerchantSecret:!!s.merchantSecret}}
export async function saveSettings(env,input) {
  const old=await settings(env),s={...old}
  for(const k of Object.keys(defaults))if(input[k]!==undefined){
    if(['gatewayToken','merchantSecret','nowApiKey','nowIpnSecret'].includes(k)&&input[k]==='')continue
    s[k]=input[k]
  }
  for(const k of ['provider','nowApiKey','nowIpnSecret','name','support','rate','gateway','gatewayToken','tron','arbitrum','merchant','merchantSecret'])if(typeof s[k]!=='string'||s[k].length>2000)fail('invalid_settings')
  if(!s.name.trim()||s.name.length>60||s.support.length>300||typeof s.enabled!=='boolean'||!Number.isInteger(s.markup)||s.markup<0||s.markup>1000)fail('invalid_settings')
  if(!['nowpayments','bepusdt'].includes(s.provider)||typeof s.nowTron!=='boolean'||typeof s.nowArbitrum!=='boolean')fail('invalid_settings')
  if(s.gateway)s.gateway=httpsURL(s.gateway)
  if(s.tron&&!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s.tron))fail('invalid_address')
  if(s.arbitrum&&!/^0x[\da-fA-F]{40}$/.test(s.arbitrum))fail('invalid_address')
  if(s.merchant&&!/^\d{1,20}$/.test(s.merchant))fail('invalid_settings')
  if(s.rate&&!/^\d{1,3}(\.\d{1,4})?$/.test(s.rate))fail('invalid_settings')
  if(s.rate&&Number(s.rate)<=0)fail('invalid_settings')
  if(s.enabled&&!ready(s))fail('not_configured',409)
  // Account changes must be explicit and cannot silently move paid procurement to another merchant.
  if(old.merchant&&s.merchant!==old.merchant){
    const active=await env.DB.prepare("SELECT id FROM orders WHERE state IN ('creating','pending','paid','fulfilling','review') LIMIT 1").first()
    if(active)fail('active_orders',409)
  }
  const writes=[env.DB.prepare('INSERT INTO config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed').bind(await seal(env,s,'config'))]
  if(old.merchant!==s.merchant)writes.push(env.DB.prepare('UPDATE products SET available=0'),env.DB.prepare("UPDATE sync_status SET synced=0,status='unconfigured' WHERE id=1"))
  await env.DB.batch(writes)
  await audit(env,'settings.update')
  return redacted(s)
}

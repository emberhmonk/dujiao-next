// Exercise the built original admin application with local fixtures, without network access.
import {createRequire} from 'node:module'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const require=createRequire(new URL('../../frontend/admin/package.json',import.meta.url)),{JSDOM}=require('jsdom')
const root=new URL('../../frontend/admin/dist/',import.meta.url)
const dom=new JSDOM(readFileSync(new URL('index.html',root),'utf8'),{url:'https://admin.example.com/login',pretendToBeVisual:true})
for(const key of ['window','document','navigator','location','history','localStorage','sessionStorage','MutationObserver','HTMLElement','HTMLInputElement','HTMLSelectElement','HTMLButtonElement','Element','SVGElement','Node','Document','DocumentFragment','CustomEvent','Event','MouseEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,key,{value:typeof dom.window[key]==='function'&&['getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].includes(key)?dom.window[key].bind(dom.window):dom.window[key],configurable:true})
window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}})
globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}}
window.scrollTo=()=>{}
const originalAppend=window.Node.prototype.appendChild
window.Node.prototype.appendChild=function(child){const result=originalAppend.call(this,child);if(child.tagName==='LINK')setTimeout(()=>child.dispatchEvent(new window.Event('load')),0);return result}
const products=[{sku:10,title:'Local fixture',spec:'One',price:1000,cost:700,stock:8,published:0,available:1}],calls=[]
let signedIn=false
const config={name:'Dujiao',markup:25,enabled:false,provider:'nowpayments',nowTron:true,nowArbitrum:false,merchant:'',hasMerchantSecret:false,hasNowApiKey:false,hasNowIpnSecret:false}
globalThis.fetch=async(path,options={})=>{
 const url=new URL(path,'https://admin.example.com'),p=url.pathname,b=options.body?JSON.parse(options.body):undefined;calls.push({p,b});let data
 if(p.startsWith('/assets/'))return new Response(readFileSync(new URL(p.slice(1),root)))
 if(p==='/api/v1/public/config')data={brand:{site_name:'Dujiao',site_url:'https://shop.example.com'},captcha:{provider:'none'}}
 else if(p==='/api/v1/admin/login'){assert.equal(b.username,'admin');assert.equal(b.password,'FixturePasswordOnly');signedIn=true;data={token:'cookie-session'}}
 else if(p==='/api/v1/admin/authz/me'){assert.ok(signedIn);data={is_super:false,roles:['operator'],policies:[{action:'*',object:'/*'}]}}
 else if(p==='/api/admin/status')data={products:0,orders:[],sync:{status:'unconfigured'},audit:[]}
 else if(p==='/api/admin/settings')data={...config,...b}
 else if(p==='/api/admin/products')data=products
 else if(p==='/api/admin/products/batch')data={updated:1}
 else if(p==='/api/admin/orders')data=[]
 else throw Error('Unexpected request '+p)
 return Response.json(p.startsWith('/api/v1/')?{status_code:0,msg:'ok',data}:{ok:true,data})
}
const tick=()=>new Promise(r=>setTimeout(r,100))
const clickText=text=>{const el=[...document.querySelectorAll('button,a')].find(x=>x.textContent.trim()===text);assert.ok(el,'missing control '+text);el.click()}
const set=(input,value)=>{input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}))}
const main=readdirSync(new URL('assets/',root)).find(x=>/^index-.*\.js$/.test(x))
try{
 await import(new URL('assets/'+main,root));await tick();await tick()
 const inputs=document.querySelectorAll('input');assert.equal(inputs[0].value,'admin');set(inputs[1],'FixturePasswordOnly');await tick();clickText('登录');await tick();await tick()
 assert.ok(document.querySelector('aside'),'original admin sidebar rendered');assert.ok(document.body.textContent.includes('概览'))
 const navigate=async(path)=>{const a=document.querySelector(`a[href="${path}"]`);assert.ok(a,'sidebar '+path);a.click();await tick();await tick()}
 await navigate('/payment-channels');assert.ok(document.body.textContent.includes('IPN Secret'));assert.ok(document.body.textContent.includes('dujiao.chion-shop.workers.dev/api/payments/nowpayments'))
 await navigate('/site-connections');assert.ok(document.body.textContent.includes('商户 ID'))
 await navigate('/products');const number=document.querySelector('input[type="number"]');set(number,'30');await tick();clickText('应用加价并上架');await tick();assert.match(document.body.textContent,/30%/);clickText('确认');await tick();assert.deepEqual(calls.find(x=>x.p==='/api/admin/products/batch').b,{skus:[10],markup:30,published:true})
 assert.equal(document.querySelector('a[href="/cart"]'),null)
 console.log('Original admin bundle: login, sidebar, supplier/payment forms, confirmed 30% batch publishing passed')
}finally{dom.window.close()}

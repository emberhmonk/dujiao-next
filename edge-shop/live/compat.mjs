import {api} from './app.mjs'
const localized=text=>Object.fromEntries(['zh-CN','zh-TW','en-US'].map(k=>[k,text]))
export const envelope=(data,status=200,extra={},headers={})=>Response.json({status_code:status<400?0:status,msg:status<400?'ok':'request_failed',data,...extra},{status,headers:{'cache-control':'no-store',...headers}})
export async function compat(req,env){
 const u=new URL(req.url),path=u.pathname
 if(path.startsWith('/api/v1/admin/')){
   const route=path.slice('/api/v1'.length)
   const target=route==='/admin/authz/me'?'/admin/me':route==='/admin/auth/refresh'?'/admin/me':route
   if(!['/admin/login','/admin/me','/admin/authz/me','/admin/auth/refresh'].includes(route))return envelope(null,404)
   // Credentials are checked by the existing cookie session backend; the SPA marker is not a bearer credential.
   if(route==='/admin/login'){
     let b;try{b=await req.clone().json()}catch{return envelope(null,400)}
     if(b.username!=='admin')return envelope(null,401)
   }
   const next=new URL(req.url);next.pathname='/api'+target
   const response=await api(new Request(next,req),env),body=await response.json()
   if(!response.ok)return envelope(null,response.status,{msg:body.error})
   const data=route==='/admin/authz/me'?{is_super:false,roles:['operator'],policies:[{action:'*',object:'/*'}]}:route==='/admin/login'||route==='/admin/auth/refresh'?{token:'cookie-session'}:body.data
   return envelope(data,200,{},response.headers.has('set-cookie')?{'set-cookie':response.headers.get('set-cookie')}:{})
 }
 if(req.method!=='GET')return envelope(null,405)
 const response=await api(new Request(new URL('/api/shop',req.url)),env)
 if(!response.ok)return envelope(null,response.status)
 const s=(await response.json()).data
 const p=path.slice('/api/v1/public/'.length)
 if(p==='config')return envelope({brand:{site_name:s.name,site_url:env.PUBLIC_SITE_URL,support:s.support},currency:'CNY',template_mode:'card',storefront_template:'classic',default_theme:'light',nav_config:{builtin:{blog:false,notice:false,about:false}},registration_enabled:false,server_time:Date.now(),captcha:{provider:'none'},app_version:'Cloudflare',edge:true})
 if(['banners','posts','member-levels'].includes(p))return envelope([])
 const categories=[...new Set(s.products.map(x=>x.category))].sort().map((name,i)=>({id:i+1,name:localized(name),slug:'group-'+(i+1)}))
 if(p==='categories')return envelope(categories)
 let products=s.products.map(x=>{
  const category=categories.find(c=>c.name['zh-CN']===x.category)
  const stock={stock_status:x.stock>20?'in_stock':'low_stock',stock_quantity:x.stock,auto_stock_available:x.stock,stock_enforced:true,price_amount:(x.price/100).toFixed(2),is_active:true}
  return {...stock,id:x.sku,slug:String(x.sku),title:localized(x.title),description:localized(x.spec),content:localized(''),category_id:category.id,category,images:JSON.parse(x.images||'[]'),tags:[],purchase_type:'guest',fulfillment_type:'auto',min_purchase_quantity:1,max_purchase_quantity:1,skus:[{...stock,id:x.sku,sku_code:String(x.sku),spec_values:{},spec_display:x.spec}]}
 })
 if(/^products\/\d+$/.test(p)){const item=products.find(x=>x.slug===p.split('/')[1]);return envelope(item||null,item?200:404)}
 if(p!=='products')return envelope(null,404)
 const q=u.searchParams
 if(q.get('category_id'))products=products.filter(x=>x.category_id===Number(q.get('category_id')))
 if(q.get('search'))products=products.filter(x=>(x.title['zh-CN']+' '+x.description['zh-CN']).toLowerCase().includes(q.get('search').toLowerCase()))
 const page=Math.max(1,parseInt(q.get('page'))||1),size=Math.max(1,Math.min(100,parseInt(q.get('page_size'))||20))
 return envelope(products.slice((page-1)*size,page*size),200,{pagination:{page,page_size:size,total:products.length,total_page:Math.ceil(products.length/size)}})
}

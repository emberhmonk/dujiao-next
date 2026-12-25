const lang=(cn,tw=cn,en=cn)=>({'zh-CN':cn,'zh-TW':tw,'en-US':en})
const categories=[
 {id:1,slug:'productivity',name:lang('效率工具','效率工具','Productivity')},
 {id:2,slug:'design',name:lang('设计素材','設計素材','Design')}
]
const demos=[
 {title:lang('云端笔记 · 月卡','雲端筆記 · 月卡','Cloud notes · Monthly'), description:lang('30 天云端笔记会员体验','30 天雲端筆記會員體驗','30 days of cloud notes')},
 {title:lang('设计素材库 · 季卡','設計素材庫 · 季卡','Design library · Quarterly'),description:lang('90 天插画与图标资源体验','90 天插畫與圖示資源體驗','90 days of illustration and icon resources')}
]
export const config={
 brand:{site_name:'chion.cc'},currency:'CNY',template_mode:'card',default_theme:'light',
 nav_config:{builtin:{blog:false,notice:false,about:false}},registration_enabled:false,
}
export async function catalog(url,env,json){
 const path=url.pathname.slice('/api/v1/public/'.length),q=url.searchParams
 if(path==='config')return json({...config,server_time:Date.now()})
 if(path==='banners')return json([{id:1,title:lang('数字卡商城','數位卡商城','Digital cards'),
   subtitle:lang('测试环境 · 请勿转账','測試環境 · 請勿轉帳','Preview only · Do not transfer funds'),link_type:'internal',link_value:'/products',image:'/art/hero.svg'}])
 if(['posts','member-levels'].includes(path))return json([])
 const {results:imported}=await env.DB.prepare(`SELECT p.sku,p.cents,p.stock,s.category_id,s.info
   FROM products p JOIN supplier_items s ON s.sku=p.sku
   JOIN retail r ON r.sku=p.sku AND r.product_id=s.product_id AND r.price=p.cents
   WHERE p.active=1 AND p.stock>0 AND p.source='api' AND r.price>=s.cost
   AND EXISTS (SELECT 1 FROM supplier_status WHERE synced>unixepoch()*1000-1800000) ORDER BY p.sku`).all()
 const groups=new Map()
 for(const p of imported){
   p.info=JSON.parse(p.info)
   const id=Number(p.category_id)+100
   groups.set(id,{id,name:lang(p.info.category),slug:'group-'+id})
 }
 if(path==='categories')return json(imported.length?[...groups.values()]:categories)
 if(!/^products(\/[^/]+)?$/.test(path))return json(null,404)
 const {results}=await env.DB.prepare("SELECT sku,title,cents,stock FROM products WHERE active=1 AND stock>0 AND source='demo' ORDER BY sku").all()
 let items=(imported.length?imported:results).map(p=>{
   const stock={stock_status:p.stock<=20?'low_stock':'in_stock',stock_quantity:p.stock,auto_stock_available:p.stock,
    stock_enforced:true,price_amount:(p.cents/100).toFixed(2),is_active:true}
   if(p.info){
     const id=p.category_id+100
     return {...stock,title:lang([p.info.name,p.info.spec].filter(Boolean).join(' · ')),id:p.sku,
       slug:String(p.sku),category_id:id,category:groups.get(id),images:p.info.image?[p.info.image]:[],
       tags:[],purchase_type:'guest',fulfillment_type:'auto',min_purchase_quantity:1,max_purchase_quantity:1,
       skus:[{...stock,id:p.sku,sku_code:String(p.sku),spec_values:{}}]}
   }
   return {...stock,...demos[p.sku-1],id:p.sku,slug:String(p.sku),category_id:p.sku,
    category:categories[p.sku-1],images:['/art/'+p.sku+'.svg'],tags:[],purchase_type:'guest',fulfillment_type:'auto',
    max_purchase_quantity:1,min_purchase_quantity:1,skus:[{...stock,id:p.sku,sku_code:'DEFAULT',spec_values:{}}]}
 })
 if(path!=='products'){
   const p=items.find(x=>x.slug===path.split('/')[1])
   return p?json(p):json(null,404)
 }
 if(q.get('category_id'))items=items.filter(x=>x.category_id===Number(q.get('category_id')))
 if(q.get('search'))items=items.filter(x=>Object.values(x.title).join(' ').toLowerCase().includes(q.get('search').toLowerCase()))
 const page=Math.max(1,parseInt(q.get('page'))||1),size=Math.max(1,Math.min(100,parseInt(q.get('page_size'))||20))
 return json(items.slice((page-1)*size,page*size),200,{pagination:{page,page_size:size,total:items.length,total_page:Math.ceil(items.length/size)}})
}

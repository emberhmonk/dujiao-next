import {createApp,h,type App} from 'vue'
import {createPinia} from 'pinia'
import {createHead} from '@unhead/vue/client'
import ProductCard from '../components/ProductCard.vue'
import i18n,{setI18nLocale} from '../i18n'
import {useAppStore} from '../stores/app'

let mounted:App|undefined
export async function setLocale(locale:string){await setI18nLocale(locale)}
export function mountProducts(element:Element,rows:any[],enabled:boolean,buy:(product:any)=>void,locale:string){
  mounted?.unmount()
  if(!rows.length){mounted=undefined;return}
  const localized=(text:string)=>({'zh-CN':text,'zh-TW':text,'en-US':text})
  mounted=createApp({setup(){
    useAppStore().locale=locale
    return ()=>h('div',{class:'original-products'},rows.map(p=>h(ProductCard,{key:p.sku,product:{
      id:p.sku,slug:String(p.sku),title:localized(p.title),description:localized(p.spec),images:JSON.parse(p.images||'[]'),
      price_amount:(p.price/100).toFixed(2),fulfillment_type:'auto',stock_status:p.stock>10?'in_stock':'low_stock',
      stock_display_mode:'exact',stock_quantity:p.stock,auto_stock_available:p.stock,tags:p.spec?[p.spec]:[]
    },onClick:()=>buy(p),onQuickBuy:()=>buy(p),'aria-disabled':!enabled})))
  }})
  mounted.use(createPinia()).use(createHead()).use(i18n).mount(element)
}

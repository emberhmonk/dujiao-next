<script setup lang="ts">
import { computed, ref, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useCartStore } from '../stores/cart'
import { useBuyNowStore } from '../stores/buyNow'
import { api } from '../api/client'
import { useLocalized } from '../composables/useProduct'

const { t, locale } = useI18n()
const messages: Record<string,string[]> = {
 'zh-CN':['测试环境，请勿转账。不会扣款或发货。','确认订单','模拟下单','仅在本浏览器保留最近 20 笔订单','模拟应付','订单已过期','每次请选择一个规格，一件商品。','请使用下单时的浏览器查看订单','按 6.70 换算，随机增加 0.010～0.300 USDT','返回商品列表'],
 'zh-TW':['測試環境，請勿轉帳。不會扣款或出貨。','確認訂單','模擬下單','僅在本瀏覽器保留最近 20 筆訂單','模擬應付','訂單已過期','每次請選擇一個規格，一件商品。','請使用下單時的瀏覽器查看訂單','按 6.70 換算，隨機增加 0.010～0.300 USDT','返回商品列表'],
 'en-US':['Preview only. No transfers or delivery.','Review order','Create demo order','Last 20 orders on this browser','Demo total','Expired','Choose one unit of one variant at a time.','Use the original browser to access this order.','Rate 6.70 plus a random 0.010–0.300 USDT offset','Back to products'],
}
const l=computed(()=>messages[locale.value]??messages['en-US']!)
const {getLocalizedText}=useLocalized()
const route=useRoute(),router=useRouter(),cart=useCartStore(),buy=useBuyNowStore()
const checkout=computed(()=>route.name==='checkout')
const products=computed(()=>route.query.mode==='buynow'?(buy.item?[buy.item]:[]):cart.items)
const key='chion.preview.v1'
type RecordItem={id:string;token:string;amount:string;expires:number;name?:string}
function recent():RecordItem[]{
 try {return JSON.parse(localStorage.getItem(key)||'[]').filter((o:RecordItem)=>/^[a-f0-9-]{36}$/.test(o.id))}catch{return []}
}
const list=ref(recent()),error=ref(''),busy=ref(false),selected=ref<RecordItem>()
const now=ref(Date.now())
const timer=window.setInterval(()=>now.value=Date.now(),1000)
onUnmounted(()=>window.clearInterval(timer))
const seconds=computed(()=>Math.max(0,Math.ceil(((selected.value?.expires??0)-now.value)/1000)))
const endpoint='/preview/orders'
watch(()=>route.fullPath,async()=>{
 list.value=recent()
 selected.value=undefined
 error.value=''
 const id=route.params.order_no
 if(!id)return
 const entry=list.value.find(o=>o.id===id)
 if(!entry){error.value=l.value[7]!;return}
 try{
  const res=await api.get(endpoint+'/'+entry.id,{headers:{Authorization:'Bearer '+entry.token}})
  if(route.params.order_no===id) selected.value={...entry,...res.data.data}
 }catch{error.value=l.value[7]!}
},{immediate:true})
async function submit(){
 const p=products.value[0]
 if(!p||busy.value||p.quantity!==1||products.value.length!==1)return
 busy.value=true
 try{
  const {data}=await api.post(endpoint,{sku:p.skuId||p.productId,expectedPrice:String(p.priceAmount)})
  if(!data.data.demo)throw Error()
  const order={...data.data,name:getLocalizedText(p.title)}
  localStorage.setItem(key,JSON.stringify([order,...recent()].slice(0,20)))
  await router.replace('/guest/orders/'+order.id)
 }catch{error.value=t('common.api.requestFailed')}finally{busy.value=false}
}
</script>
<template>
 <main class="mx-auto max-w-2xl px-5 py-12">
  <h1 class="text-2xl font-bold">{{ checkout?l[1]:t('navbar.guestOrders') }}</h1>
  <p class="my-5 rounded-xl bg-amber-100 p-3 text-sm text-amber-900">{{ l[0] }}</p>
  <section class="space-y-4 rounded-2xl border bg-card p-6">
   <template v-if="checkout">
    <div v-for="p in products" :key="p.productId" class="flex justify-between gap-3">
     <b>{{ getLocalizedText(p.title) }} × {{ p.quantity }}</b><span>¥{{ p.priceAmount }}</span>
    </div>
    <p v-if="products.length!==1||products[0]?.quantity!==1">{{ l[6] }}</p>
    <template v-else><p>{{ l[8] }}</p><button class="rounded-xl bg-primary px-6 py-3 text-primary-foreground" :disabled="busy" @click="submit">{{ l[2] }}</button></template>
   </template>
   <template v-else-if="route.params.order_no">
    <template v-if="selected">
     <p>{{ selected.name }}</p><small class="break-all">{{ selected.id }}</small>
     <h2 class="text-xl font-semibold">{{ l[4] }} · {{ selected.amount }} USDT</h2>
     <time>{{ seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):l[5] }}</time>
    </template>
    <RouterLink class="block underline" to="/guest/orders">{{ t('navbar.guestOrders') }}</RouterLink>
   </template>
   <template v-else>
    <p>{{ l[3] }}</p>
    <RouterLink v-for="o in list" :key="o.id" :to="'/guest/orders/'+o.id" class="block break-all border-t py-3">
     {{ o.name }} · {{ o.amount }} USDT<br><small>{{ o.id }}</small>
    </RouterLink>
    <p v-if="!list.length">{{ t('common.noContent') }}</p>
   </template>
   <p v-if="error" role="alert">{{ error }}</p>
   <RouterLink class="block underline" to="/products">{{ l[9] }}</RouterLink>
  </section>
 </main>
</template>

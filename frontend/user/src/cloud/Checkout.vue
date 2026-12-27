<script setup lang="ts">
import {onMounted,ref} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {Button} from '../components/ui/button'
import {request,remember} from './api'
const {t}=useI18n(),route=useRoute(),router=useRouter()
const product=ref<any>(),shop=ref<any>(),chain=ref(''),busy=ref(false),error=ref('')
onMounted(async()=>{try{shop.value=await request('/api/shop');product.value=shop.value.products.find((p:any)=>String(p.sku)===route.query.sku);chain.value=shop.value.chains[0]||'';if(!product.value)error.value='not_found'}catch(e){error.value=(e as Error).message}})
async function buy(){busy.value=true;error.value='';try{
 const id=crypto.randomUUID(),bytes=crypto.getRandomValues(new Uint8Array(32)),token=btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
 remember(id,token)
 await request('/api/orders',{id,token,sku:product.value.sku,cents:product.value.price,chain:chain.value})
 await router.push('/orders/'+id)
}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
</script>
<template>
 <main class="mx-auto max-w-2xl px-5 py-12 space-y-6">
  <h1 class="text-2xl font-bold">{{t('checkout.title')}}</h1>
  <p v-if="error" role="alert" class="text-destructive">{{t('edge.'+error)}}</p>
  <form v-if="product" class="rounded-2xl border bg-card p-6 space-y-6" @submit.prevent="buy">
   <div><h2 class="text-xl font-semibold">{{product.title}}</h2><p class="text-muted-foreground mt-2">{{product.spec}}</p></div>
   <p class="text-3xl font-semibold">¥{{(product.price/100).toFixed(2)}}</p>
   <p class="text-sm text-muted-foreground">{{t('edge.one')}}</p>
   <label class="block space-y-2"><span>{{t('edge.chain')}}</span><select v-model="chain" class="block w-full rounded-xl border bg-background p-3"><option v-for="c in shop.chains" :key="c" :value="c">{{c}}</option></select></label>
   <p v-if="!shop.enabled" class="text-muted-foreground">{{t('edge.paused')}}</p>
   <Button class="w-full" :disabled="busy||!shop.enabled||!chain">{{t(busy?'edge.loading':'edge.confirm')}}</Button>
  </form>
 </main>
</template>

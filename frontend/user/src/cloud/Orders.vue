<script setup lang="ts">
import {ref,watch,onUnmounted,nextTick} from 'vue'
import {useRoute} from 'vue-router'
import {useI18n} from 'vue-i18n'
import QRCode from 'qrcode'
import {Button} from '../components/ui/button'
import {request,history,remember} from './api'
const {t}=useI18n(),route=useRoute(),rows=ref<any[]>([]),order=ref<any>(),access=ref(''),error=ref(''),notice=ref(''),qr=ref<HTMLCanvasElement>()
const origin=location.origin
let timer:ReturnType<typeof setTimeout>|undefined
const money=(v:number)=>(v/100).toFixed(2),date=(v:number)=>new Date(v).toLocaleString()
async function copy(value:string){try{await navigator.clipboard.writeText(value);notice.value=t('edge.copied')}catch{notice.value=value}}
async function load(){clearTimeout(timer);error.value='';order.value=undefined;try{
 const id=String(route.params.id||'')
 if(id){
  const hash=location.hash.slice(1);if(/^[\w-]{43}$/.test(hash)){remember(id,hash);window.history.replaceState(null,'',location.pathname)}
  const token=history()[id];if(!token)return
  order.value=await request('/api/orders/'+id,undefined,token)
  await nextTick();if(qr.value&&order.value.state==='pending')await QRCode.toCanvas(qr.value,order.value.address,{width:192,margin:2})
  if(['creating','pending','paid','fulfilling'].includes(order.value.state))timer=setTimeout(load,5000)
 }else{
  const results=await Promise.allSettled(Object.entries(history()).reverse().slice(0,50).map(([id,token])=>request('/api/orders/'+id,undefined,token)))
  rows.value=results.filter(r=>r.status==='fulfilled').map(r=>(r as PromiseFulfilledResult<any>).value)
 }
}catch(e){error.value=(e as Error).message}}
function recover(){remember(String(route.params.id),access.value.trim());void load()}
watch(()=>route.fullPath,load,{immediate:true});onUnmounted(()=>clearTimeout(timer))
</script>
<template>
 <main class="mx-auto max-w-4xl px-5 py-12 space-y-6">
  <h1 class="text-2xl font-bold">{{t('edge.myOrders')}}</h1>
  <p v-if="error" role="alert" class="text-destructive">{{t('edge.'+error)}}</p><p v-if="notice" role="status" class="break-all">{{notice}}</p>
  <template v-if="!route.params.id"><p v-if="!rows.length" class="text-muted-foreground">{{t('edge.noOrders')}}</p>
   <div class="grid gap-4 sm:grid-cols-2"><RouterLink v-for="o in rows" :key="o.id" :to="'/orders/'+o.id" class="rounded-2xl border bg-card p-6 space-y-3 hover:shadow-md"><span class="text-sm text-muted-foreground">{{t('edge.'+o.state)}}</span><h2 class="font-semibold">{{o.title}}</h2><p>¥{{money(o.cents)}}</p><p class="text-sm text-muted-foreground">{{date(o.created)}}</p></RouterLink></div>
  </template>
  <form v-else-if="!order" @submit.prevent="recover" class="rounded-2xl border bg-card p-6 space-y-4"><p>{{t('edge.credentials')}}</p><input v-model="access" :aria-label="t('edge.accessToken')" autocomplete="off" required class="w-full border rounded-xl bg-background p-3"><Button>{{t('edge.recover')}}</Button></form>
  <article v-else class="rounded-2xl border bg-card p-6 sm:p-8 space-y-6">
   <div><span class="text-sm text-muted-foreground">{{t('edge.'+order.state)}}</span><h2 class="text-xl font-bold mt-2">{{order.title}}</h2><p class="text-xs text-muted-foreground break-all mt-2">{{order.id}}</p></div>
   <dl class="grid grid-cols-2 gap-4 text-sm"><dt>{{t('edge.total')}}</dt><dd>¥{{money(order.cents)}}</dd><dt>{{t('edge.chain')}}</dt><dd>{{order.chain}}</dd><dt>{{t('edge.expires')}}</dt><dd>{{date(order.expires)}}</dd></dl>
   <template v-if="order.state==='pending'"><p class="rounded-xl bg-muted p-4 text-sm">{{t('edge.exact')}}</p><div><p class="text-muted-foreground text-sm">{{t('edge.amount')}}</p><p class="text-3xl font-bold mt-1">{{order.amount}}</p></div><p class="font-mono break-all">{{order.address}}</p><canvas ref="qr" :aria-label="t('edge.address')"/><Button variant="secondary" @click="copy(order.address)">{{t('edge.copyAddress')}}</Button></template>
   <div v-if="order.delivery" class="space-y-3"><h3 class="font-semibold">{{t('edge.delivery')}}</h3><pre class="whitespace-pre-wrap break-all rounded-xl bg-muted p-4">{{order.delivery}}</pre><Button variant="secondary" @click="copy(order.delivery)">{{t('edge.copy')}}</Button></div>
   <div class="flex flex-wrap gap-3"><Button variant="outline" @click="load">{{t('edge.refresh')}}</Button><Button variant="outline" @click="copy(origin+'/orders/'+order.id+'#'+history()[order.id])">{{t('edge.saveLink')}}</Button></div><p class="text-xs text-muted-foreground">{{t('edge.privateLink')}}</p>
  </article>
 </main>
</template>

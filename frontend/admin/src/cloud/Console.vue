<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useRoute} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Card,CardContent,CardHeader,CardTitle} from '@/components/ui/card'
import {adminUrl} from '@/utils/adminBase'
import {useAdminAuthStore} from '@/stores/auth'
const {t,te}=useI18n(),route=useRoute(),auth=useAdminAuthStore()
const section=computed(()=>({'/':'overview','/products':'products','/orders':'orders','/site-connections':'supplier','/payment-channels':'payment','/settings':'site','/security':'security'}[route.path]||'overview'))
const settings=ref<any>({}),status=ref<any>(),rows=ref<any[]>([]),search=ref(''),markup=ref(25),busy=ref(false),error=ref(''),notice=ref(''),detail=ref<any>(),current=ref(''),password=ref(''),confirmBatch=ref(false)
const visible=computed(()=>rows.value.filter(p=>(p.title+' '+(p.spec||'')+' '+p.sku).toLowerCase().includes(search.value.toLowerCase())))
const money=(v:number)=>(v/100).toFixed(2),date=(v:number)=>v?new Date(v).toLocaleString():'—'
const text=(key:string)=>te('edge.'+key)?t('edge.'+key):key
async function api(path:string,data?:unknown){const r=await fetch(adminUrl('/api/admin/'+path),{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});const b=await r.json();if(r.status===401){auth.logout();location.href=adminUrl('/login')}if(!r.ok||!b.ok)throw new Error(b.error||'service_unavailable');return b.data}
async function run(fn:()=>Promise<void>){busy.value=true;error.value='';notice.value='';try{await fn()}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
async function load(){detail.value=null;confirmBatch.value=false;await run(async()=>{
 if(section.value==='overview')status.value=await api('status')
 else if(['products','orders'].includes(section.value))rows.value=await api(section.value)
 else if(section.value!=='security'){settings.value=await api('settings');settings.value.merchantSecret='';settings.value.nowApiKey='';settings.value.nowIpnSecret=''}
})}
async function save(){await run(async()=>{settings.value.markup=Number(settings.value.markup);settings.value.provider='nowpayments';settings.value=await api('settings',settings.value);notice.value=t('edge.saved')})}
async function sync(){await run(async()=>{await api('sync',{});rows.value=await api('products');notice.value=t('edge.saved')})}
async function batch(){await run(async()=>{const skus=visible.value.filter(p=>p.available&&p.stock>0).map(p=>p.sku);const r=await api('products/batch',{skus,markup:Number(markup.value),published:true});rows.value=await api('products');notice.value=t('edge.saved')+' · '+r.updated;confirmBatch.value=false})}
async function saveProduct(p:any){await run(async()=>{await api('products/'+p.sku,{price:Number(p.price),published:!!p.published});notice.value=t('edge.saved')})}
async function test(path:string){await run(async()=>{await api(path+'/test',{});notice.value=t('edge.connected')})}
async function showOrder(id:string){await run(async()=>{detail.value=await api('orders/'+id)})}
async function retry(){if(!window.confirm(t('edge.retryConfirm')))return;await run(async()=>{await api('orders/'+detail.value.id+'/retry',{confirm:true});detail.value=null;notice.value=t('edge.queued')})}
async function changePassword(){await run(async()=>{await api('password',{current:current.value,password:password.value});auth.logout();location.href=adminUrl('/login')})}
watch(()=>route.path,load,{immediate:true})
const callbackURL='https://dujiao.chion-shop.workers.dev/api/payments/nowpayments'
</script>
<template>
 <div class="space-y-6">
  <header class="flex items-center justify-between gap-4"><div><h1 class="text-2xl font-bold tracking-tight">{{t('edge.'+section)}}</h1><p v-if="section==='products'" class="text-sm text-muted-foreground mt-2">{{t('edge.syncHint')}}</p></div><Button variant="outline" :disabled="busy" @click="load">{{t('edge.refresh')}}</Button></header>
  <p v-if="error" role="alert" class="rounded-lg border border-destructive/40 p-4 text-destructive">{{text(error)}}</p><p v-if="notice" role="status" class="rounded-lg border p-4">{{notice}}</p>
  <template v-if="section==='overview'&&status"><div class="grid gap-4 md:grid-cols-3"><Card v-for="(value,key) in {publishedCount:status.products,orderCount:status.orders.reduce((n:number,o:any)=>n+o.count,0),syncState:text(status.sync?.status||'unconfigured')}" :key="key"><CardHeader><CardTitle class="text-sm font-medium text-muted-foreground">{{t('edge.'+key)}}</CardTitle></CardHeader><CardContent class="text-3xl font-semibold">{{value}}</CardContent></Card></div><Card><CardHeader><CardTitle>{{t('edge.audit')}}</CardTitle></CardHeader><CardContent><table class="w-full text-sm"><thead><tr><th>{{t('edge.time')}}</th><th>{{t('edge.action')}}</th><th>{{t('edge.target')}}</th></tr></thead><tbody><tr v-for="a in status.audit" :key="a.created"><td>{{date(a.created)}}</td><td>{{a.action}}</td><td>{{a.target}}</td></tr></tbody></table></CardContent></Card></template>
  <template v-if="section==='products'">
   <Card><CardContent class="pt-6 flex flex-wrap gap-3 items-center"><Input v-model="search" :placeholder="t('edge.search')" class="max-w-xs"/><label class="flex gap-2 items-center text-sm">{{t('edge.batchMarkup')}}<Input v-model="markup" type="number" min="0" max="1000" class="w-24"/></label><Button :disabled="busy||!visible.some(p=>p.available&&p.stock>0)" @click="confirmBatch=true">{{t('edge.batchPublish')}}</Button><Button variant="outline" :disabled="busy" @click="sync">{{t('edge.sync')}}</Button></CardContent></Card>
   <Card v-if="confirmBatch"><CardContent class="pt-6 space-y-4"><p>{{t('edge.batchConfirm',{count:visible.filter(p=>p.available&&p.stock>0).length,markup})}}</p><Button :disabled="busy" @click="batch">{{t('admin.common.confirm')}}</Button><Button variant="ghost" @click="confirmBatch=false">{{t('edge.cancel')}}</Button></CardContent></Card>
   <Card><CardContent class="pt-6 overflow-x-auto"><p v-if="!rows.length" class="py-12 text-center text-muted-foreground">{{t('edge.noProducts')}}</p><table v-else class="w-full text-sm"><thead><tr><th v-for="key in ['products','cost','price','stock','published','action']" :key="key">{{t('edge.'+key)}}</th></tr></thead><tbody><tr v-for="p in visible" :key="p.sku"><td><p class="font-medium">{{p.title}}</p><p class="text-xs text-muted-foreground">{{p.spec}} · {{p.sku}}</p></td><td>¥{{money(p.cost)}}</td><td><Input :model-value="money(p.price)" type="number" step="0.01" :min="money(p.cost)" :aria-label="t('edge.price')" class="w-28" @update:model-value="p.price=Math.round(Number($event)*100)"/></td><td>{{p.stock}}</td><td><input v-model="p.published" type="checkbox" :true-value="1" :false-value="0" :aria-label="t('edge.published')"></td><td><Button variant="outline" size="sm" :disabled="busy" @click="saveProduct(p)">{{t('edge.save')}}</Button></td></tr></tbody></table></CardContent></Card>
  </template>
  <Card v-if="section==='orders'"><CardContent class="pt-6 overflow-x-auto"><table class="w-full text-sm"><thead><tr><th v-for="key in ['order','total','status','created','action']" :key="key">{{t('edge.'+key)}}</th></tr></thead><tbody><tr v-for="o in rows" :key="o.id"><td><p>{{o.title}}</p><p class="text-xs text-muted-foreground">{{o.id}}</p></td><td>¥{{money(o.cents)}}</td><td>{{text(o.state)}}</td><td>{{date(o.created)}}</td><td><Button variant="outline" size="sm" @click="showOrder(o.id)">{{t('edge.view')}}</Button></td></tr></tbody></table><p v-if="!rows.length" class="py-10 text-center text-muted-foreground">{{t('admin.orders.empty')}}</p></CardContent></Card>
  <Card v-if="detail"><CardHeader><CardTitle>{{detail.title}}</CardTitle></CardHeader><CardContent class="space-y-4"><p class="break-all">{{detail.id}} · {{text(detail.state)}}</p><p>{{text(detail.error||'')}}</p><pre v-if="detail.delivery" class="whitespace-pre-wrap break-all rounded-lg bg-muted p-4">{{detail.delivery}}</pre><Button v-if="detail.tx&&['review','paid','fulfilling'].includes(detail.state)" :disabled="busy" @click="retry">{{t('edge.retry')}}</Button><Button variant="outline" @click="detail=null">{{t('edge.close')}}</Button></CardContent></Card>
  <form v-if="['supplier','payment','site'].includes(section)" class="max-w-3xl" @submit.prevent="save"><Card><CardHeader><CardTitle>{{t('edge.'+section)}}</CardTitle></CardHeader><CardContent class="space-y-6">
   <template v-if="section==='supplier'"><p class="text-sm text-muted-foreground">https://haiwhao.com</p><label class="block space-y-2"><span>{{t('edge.merchant')}}</span><Input v-model="settings.merchant" autocomplete="off"/></label><label class="block space-y-2"><span>{{t('edge.merchantSecret')}}</span><Input v-model="settings.merchantSecret" type="password" autocomplete="new-password" :placeholder="t(settings.hasMerchantSecret?'edge.secretHint':'edge.requiredSecret')"/></label></template>
   <template v-if="section==='payment'"><label v-for="key in ['nowApiKey','nowIpnSecret']" :key="key" class="block space-y-2"><span>{{t('edge.'+key)}}</span><Input v-model="settings[key]" type="password" autocomplete="new-password" :placeholder="t(settings[key==='nowApiKey'?'hasNowApiKey':'hasNowIpnSecret']?'edge.secretHint':'edge.requiredSecret')"/></label><label v-for="key in ['nowTron','nowArbitrum']" :key="key" class="flex gap-3"><input v-model="settings[key]" type="checkbox">{{t('edge.'+key)}}</label><div class="text-sm space-y-2"><p>{{t('edge.callbackURL')}}</p><code class="block break-all bg-muted p-3 rounded-lg">{{callbackURL}}</code><p class="text-muted-foreground">{{t('edge.paymentHint')}}</p></div></template>
   <template v-if="section==='site'"><label v-for="key in ['name','support','markup']" :key="key" class="block space-y-2"><span>{{t('edge.'+key)}}</span><Input v-model="settings[key]" :type="key==='markup'?'number':'text'"/></label><label class="flex gap-3"><input v-model="settings.enabled" type="checkbox">{{t('edge.enabled')}}</label><RouterLink to="/security" class="block underline text-sm">{{t('edge.security')}}</RouterLink></template>
   <div class="flex flex-wrap gap-3"><Button :disabled="busy">{{t('edge.save')}}</Button><Button v-if="section==='supplier'||section==='payment'" type="button" variant="outline" :disabled="busy" @click="test(section==='supplier'?'upstream':'payment')">{{t(section==='supplier'?'edge.test':'edge.testPayment')}}</Button></div>
  </CardContent></Card></form>
  <form v-if="section==='security'" @submit.prevent="changePassword" class="max-w-xl"><Card><CardContent class="pt-6 space-y-6"><label class="block space-y-2"><span>{{t('edge.currentPassword')}}</span><Input v-model="current" type="password" autocomplete="current-password" required/></label><label class="block space-y-2"><span>{{t('edge.newPassword')}}</span><Input v-model="password" type="password" autocomplete="new-password" minlength="14" maxlength="128" required/></label><Button :disabled="busy">{{t('edge.changePassword')}}</Button></CardContent></Card></form>
 </div>
</template>
<style scoped>
th,td{padding:1rem .75rem;text-align:left;border-bottom:1px solid hsl(var(--border))}th{font-weight:500;color:hsl(var(--muted-foreground));white-space:nowrap}
</style>

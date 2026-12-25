<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowUpRight, ArrowRight, ClipboardList, Sparkles, ShieldCheck } from 'lucide-vue-next'
import { productAPI } from '../api/product'
import { useLocalized } from '../composables/useProduct'

const { t, locale } = useI18n()
const { getLocalizedText } = useLocalized()
const copy:Record<string,string[]> = {
 'zh-CN':['演示商城','数字工具精选','体验商品浏览与模拟下单。不收款、不发货，请勿转账。','查看全部','我的测试订单','试用专区','全部','效率工具','设计素材','查看详情','加载失败，请重试'],
 'zh-TW':['示範商城','數位工具精選','體驗商品瀏覽與模擬下單。不收款、不出貨，請勿轉帳。','查看全部','我的測試訂單','試用專區','全部','效率工具','設計素材','查看詳情','載入失敗，請重試'],
 'en-US':['Demo store','Digital essentials','Try the checkout flow. No payments or delivery. Do not send funds.','Browse all','Demo orders','Explore demos','All','Productivity','Design','View details','Unable to load. Try again'],
}
const labels=computed(()=>copy[locale.value]??copy['en-US']!)
type Demo={id:number;title:Record<string,string>;description:Record<string,string>;price_amount:string}
const demos=ref<Demo[]>([])
const selected=ref(0)
const results=computed(()=>demos.value.filter(item=>!selected.value||item.id===selected.value))
const loading=ref(true),failed=ref(false)
async function load(){
  loading.value=true
  failed.value=false
  try{
    const items:Demo[]=(await productAPI.list()).data.data
    demos.value=items.filter(p=>p.id===1||p.id===2)
  }catch{failed.value=true}
  finally{loading.value=false}
}
onMounted(load)
</script>

<template>
 <main class="demo">
  <section class="cover">
   <div class="orb" aria-hidden="true"></div>
   <div class="stack" aria-hidden="true">
    <i class="rear"></i><i class="middle"></i>
    <i class="front"><Sparkles :size="36"/><b>chion.</b><em>01 / 02</em></i>
   </div>
   <div class="intro">
    <small><ShieldCheck :size="16"/>{{ labels[0] }}</small>
    <h1>{{ labels[1] }}</h1>
    <p>{{ labels[2] }}</p>
    <div class="links">
     <RouterLink to="/products">{{ labels[3] }}<ArrowRight :size="16"/></RouterLink>
     <RouterLink to="/guest/orders"><ClipboardList :size="16"/>{{ labels[4] }}</RouterLink>
    </div>
   </div>
  </section>
  <div class="heading">
   <h2>{{ labels[5] }}</h2>
   <div class="tabs"><button v-for="n in [0,1,2]" :key="n" :aria-pressed="selected===n" @click="selected=n">{{ labels[n+6] }}</button></div>
  </div>
  <div class="tiles" aria-live="polite">
   <p v-if="loading">{{ t('common.loading') }}</p>
   <button v-else-if="failed" @click="load">{{ labels[10] }}</button>
   <p v-else-if="!results.length">{{ t('common.noContent') }}</p>
   <RouterLink v-for="item in results" :key="item.id" :to="'/products/'+item.id" class="tile">
    <img :src="'/art/'+item.id+'.svg'" alt="">
    <div class="meta">
     <small>{{ labels[item.id+6] }}</small>
     <h3>{{ getLocalizedText(item.title) }}</h3>
     <p>{{ getLocalizedText(item.description) }}</p>
     <div class="bottom"><strong>¥{{ item.price_amount }}</strong><span :aria-label="labels[9]"><ArrowUpRight :size="19"/></span></div>
    </div>
   </RouterLink>
  </div>
 </main>
</template>
<style scoped>
.demo{width:min(1120px,92%);margin:100px auto 70px;min-height:65vh}
.cover{isolation:isolate;position:relative;overflow:hidden;border-radius:30px;color:#fff;background:linear-gradient(115deg,#181839,#393077 65%,#8576eb);padding:clamp(26px,4vw,56px)}
.intro{width:55%}
small,.links,.links a,.heading,.tabs,.bottom,.bottom span{display:flex;align-items:center}
small{gap:7px;font-size:13px;font-weight:600;color:#d5d3ff}
h1,h2,h3{font-weight:750;line-height:1.2}
h1{font-size:clamp(32px,4vw,53px);letter-spacing:-.04em;margin:18px 0 12px}
.intro p{color:#e0dff4;max-width:26em;line-height:1.7;font-size:15px}
.links{gap:12px;flex-wrap:wrap;margin-top:28px}
.links a{font-size:14px;gap:8px;border-radius:30px;font-weight:600;padding:12px 20px;background:#fff;color:#201c43}
.links a+a{background:#ffffff12;color:#fff;box-shadow:inset 0 0 0 1px #ffffff55}
.links a:hover{background:#d4f5e9;color:#27264b}
.orb{position:absolute;z-index:-2;right:-12%;top:-50%;width:66%;aspect-ratio:1;border-radius:100%;background:repeating-radial-gradient(circle,#fff2 0 1px,transparent 1px 18px)}
.stack{width:24%;position:absolute;top:50%;right:12%;aspect-ratio:1.55;transform:translateY(-44%);z-index:-1}
.stack i{position:absolute;inset:0;border-radius:10%;box-shadow:0 20px 40px #120d5033;border:1px solid #ffffff77;font-style:normal}
.rear{transform:translate(25%,-17%) rotate(21deg);background:linear-gradient(140deg,#ffa488,#fbd4ac)}
.middle{transform:translate(10%,-9%) rotate(5deg);background:linear-gradient(125deg,#c3bdff,#8078ef)}
.front{transform:rotate(-13deg);padding:9%;color:#203048;background:repeating-radial-gradient(circle at 100% 90%,#ffffff50 0 1px,transparent 1px 9px),linear-gradient(120deg,#dafff2,#8bded9)}
.front b{position:absolute;bottom:10%;font-size:clamp(18px,2.4vw,36px);letter-spacing:-.06em}
.front em{position:absolute;right:9%;top:13%;font:600 12px monospace}
.heading,.bottom{justify-content:space-between}
.heading{margin:38px 0 20px;gap:16px;flex-wrap:wrap}
h2{font-size:24px}
.tabs{gap:5px;flex-wrap:wrap}
.tabs button{border-radius:24px;padding:9px 16px;font-size:14px;cursor:pointer}
.tabs button[aria-pressed=true]{background:var(--color-foreground);color:var(--color-background)}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
.tile{border:1px solid var(--color-border);border-radius:22px;display:flex;gap:22px;padding:14px;background:var(--color-card)}
.tile:hover,.tile:focus-visible{border-color:#9085f5;box-shadow:0 10px 30px #5549af12}
.tile img{width:37%;object-fit:cover;border-radius:14px}
.meta{flex:1;padding:8px 5px 6px 0;display:flex;flex-direction:column}
.meta small,.meta p{color:var(--color-muted-foreground);font-size:13px}
h3{margin:9px 0;font-size:19px}
.meta p{margin-bottom:18px}
.bottom{margin-top:auto;font-size:21px}
.bottom span{padding:8px;border-radius:50%;background:var(--color-secondary)}
@media(max-width:850px){.tiles{grid-template-columns:1fr}.tile img{max-width:190px}.demo{margin-top:85px}.intro{width:60%}}
@media(max-width:600px){
.cover{border-radius:23px;padding:24px 19px}.intro{width:100%}.intro p{font-size:13px;max-width:65%}
.stack{width:26%;right:10%;top:30%}.front svg{width:17px;height:17px}.front em{display:none}.orb{top:-5%}
h1{font-size:26px;max-width:62%;margin:12px 0}.links{gap:9px;margin-top:19px}.links a{font-size:13px;padding:11px 12px;gap:5px}
.heading{margin:24px 0 14px;gap:10px}h2{font-size:19px}.tabs button{padding:9px 10px;font-size:12px}
.tiles{gap:12px}.tile{gap:14px;padding:11px;border-radius:18px}.tile img{width:33%}.meta{padding:3px 0}.meta small,.meta p{font-size:12px}h3{font-size:16px;margin:6px 0}.meta p{margin-bottom:9px}.bottom{font-size:18px}
}
</style>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { api } from '../api/client'
import { productAPI } from '../api/product'

const { locale, t } = useI18n()
const messages: Record<string, string[]> = {
  'zh-CN': ['模拟下单', '仅供测试，请勿转账', '订单已过期', '云端笔记 · 月卡', '设计素材库 · 季卡'],
  'zh-TW': ['模擬下單', '僅供測試，請勿轉帳', '訂單已過期', '雲端筆記 · 月卡', '設計素材庫 · 季卡'],
  'en-US': ['Try order', 'Preview only. Do not send funds.', 'Order expired', 'Cloud notes · Monthly', 'Design library · Quarterly'],
}
const labels = computed(() => messages[locale.value] ?? messages['en-US']!)
const products = ref<Array<{ id: number; price_amount: string }>>([])
const order = ref<{ id: string; amount: string; expires: number }>()
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil(((order.value?.expires ?? 0) - now.value) / 1000)))
const busy = ref(false)
const failed = ref(false)
let timer: number | undefined
onMounted(async () => {
  timer = window.setInterval(() => { now.value = Date.now() }, 1000)
  try {
    products.value = (await productAPI.list()).data.data
  } catch { failed.value = true }
})
onUnmounted(() => window.clearInterval(timer))
async function preview(sku: number) {
  if (busy.value) return
  busy.value = true
  failed.value = false
  try {
    const result = (await api.post('/preview/orders', { sku })).data.data
    if (result?.demo !== true) throw Error()
    now.value = Date.now()
    order.value = result
  } catch { failed.value = true }
  finally { busy.value = false }
}
</script>

<template>
  <main class="mx-auto max-w-xl space-y-4 px-4 py-12">
    <h1 class="text-3xl font-bold">{{ labels[0] }}</h1>
    <p>{{ labels[1] }}</p>
    <p v-if="failed" role="alert">{{ t('common.api.requestFailed') }}</p>
    <article v-for="p in products" :key="p.id" class="flex items-center justify-between gap-4 rounded-xl border p-4">
      <div>{{ labels[2 + p.id] }}<br>¥ {{ p.price_amount }}</div>
      <button class="rounded-full bg-emerald-800 px-4 py-2 text-white" :disabled="busy" @click="preview(p.id)">{{ labels[0] }}</button>
    </article>
    <section v-if="order" class="break-all rounded-xl border p-5">
      <strong v-if="remaining">{{ order.amount }} USDT · {{ Math.floor(remaining / 60) }}:{{ String(remaining % 60).padStart(2, '0') }}</strong>
      <strong v-else>{{ labels[2] }}</strong>
      <p>{{ order.id }}</p>
    </section>
  </main>
</template>

<!--
  ChatOrderCard —— 关联订单卡片消息
  Phase 7: 实时状态 — 订阅 orders 表 realtime, 显示订单最新状态.
-->
<script setup lang="ts">
import { orderMoney } from '@/lib/orderPricing'
import { computed, shallowRef, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Package, ArrowUpRight } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { fmtBoxes } from '@/lib/formatters'
import { useOrderStatusCache } from '@/composables/useOrderStatusCache'

const { t } = useI18n()
const router = useRouter()
const cache = useOrderStatusCache()

export interface OrderCardInfo {
  order_no: string
  status?: string
  item_count?: number
  total_boxes?: number
  total_amount?: number | null
  currency?: string
  updated_at?: string
  order_id: string
}

const props = defineProps<{ order: OrderCardInfo }>()
// ChatBubble 按订单 ID 挂载卡片，订阅随卡片卸载自动释放。
const orderId = props.order.order_id
const latest = shallowRef(cache._cache.get(orderId))
const live = computed(() => latest.value ?? props.order)
const liveStatus = computed(() => live.value.status ?? '')

onMounted(() => {
  cache.subscribe(orderId, (entry) => {
    latest.value = entry
  })
  // 老消息没有 status → 拉一次
  if (!liveStatus.value || !live.value.order_no || !live.value.currency) {
    cache.hydrate([orderId])
  }
})

const statusLabel = computed(() => {
  const s = liveStatus.value
  if (!s) return ''
  return t(`orders.status.${s}`, { defaultValue: s })
})

const onOpen = () => {
  router.push(`/orders/${orderId}`)
}
</script>

<template>
  <button
    type="button"
    class="max-w-[78%] sm:max-w-[68%] text-left bg-card border rounded-xl px-3 py-2.5 shadow-sm hover:border-primary/50 hover:shadow-md transition"
    @click="onOpen"
  >
    <div class="flex items-center gap-2 mb-1">
      <span class="h-6 w-6 rounded-full bg-primary/10 text-primary flex items-center justify-center">
        <Package class="h-3.5 w-3.5" />
      </span>
      <span class="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground">
        {{ t('chat.orderBadge') }}
      </span>
      <span
        class="ml-auto text-[10px] px-1.5 py-0.5 rounded-md transition-colors"
        :class="{
          'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300': liveStatus === 'pending',
          'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300': liveStatus === 'audited',
          'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300': liveStatus === 'accounted',
          'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300': liveStatus === 'shipped',
          'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300': liveStatus === 'cancelled',
          'bg-muted text-foreground': !['pending', 'audited', 'accounted', 'shipped', 'cancelled'].includes(
            liveStatus ?? '',
          ),
        }"
      >
        {{ statusLabel }}
      </span>
    </div>
    <div class="flex items-baseline gap-2">
      <span class="font-mono font-semibold text-sm">{{ live.order_no ?? '—' }}</span>
      <ArrowUpRight class="h-3.5 w-3.5 text-muted-foreground" />
    </div>
    <div class="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
      <span>{{ order.item_count ?? 0 }} {{ t('orders.colItems') }}</span>
      <span v-if="order.total_boxes">{{ fmtBoxes(order.total_boxes) }}</span>
      <span v-if="live.currency">
        {{ live.total_amount == null ? t('pricing.pending') : orderMoney(live.total_amount, live.currency) }}
      </span>
    </div>
    <p class="mt-1.5 text-[10px] text-primary font-medium">
      {{ t('chat.viewOrder') }}
    </p>
  </button>
</template>

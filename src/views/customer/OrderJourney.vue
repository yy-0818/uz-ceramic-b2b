<script setup lang="ts">
import { computed, ref } from 'vue'
import { fmtM2 } from '@/lib/formatters'
import { accessible } from '@/lib/staffPermissions'
import { useAuth } from '@/composables/useAuth'
import { oc, lane } from '@/lib/orderCenter'
import { salesDocument } from '@/lib/orderProgress'
import { useI18n } from '@/lib/i18n'
import type { OrderRow } from '@/composables/useOrders'
import { shadeLabel } from '@/lib/shadeLabel'
import { orderCustomer } from '@/lib/orderCustomer'
import { ChevronDown, Printer } from 'lucide-vue-next'
const props = defineProps<{ order: OrderRow }>()
const { t, locale } = useI18n()
const { appUser, account } = useAuth()
const finance = computed(() => {
  const u = appUser.value,
    a = account.value
  if (!u) return ''
  if (u.role === 'admin') return accessible(u, '/finance') ? '/finance' : ''
  if (
    !a ||
    !['customer', 'fin_customer'].includes(u.role) ||
    (a.parent_id && !(a.can_view_prices && a.can_view_balance))
  )
    return ''
  return '/finance/balances'
})
const title = computed(() => {
  const k = lane(props.order)
  return k === 'done' ? t('orders.status.shipped') : oc(k)
})
const events = computed(() => {
  const o = props.order
  return [
    { key: 'orders.submitted', at: o.created_at },
    { key: 'orders.status.shipped', at: o.shipped_at },
    { key: 'orders.status.accounted', at: o.ledger_progress ? null : o.accounted_at },
  ]
    .filter((e) => e.at)
    .sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!))
})
const panel = ref<'manifest' | 'timeline' | null>(null)
const paper = ref<HTMLElement>()
function print() {
  const w = window.open('', '_blank')
  if (!w || !paper.value) return
  w.opener = null
  w.document.title = props.order.order_no
  const style = w.document.createElement('style')
  style.textContent =
    'body{font:14px system-ui}section{display:grid;grid-template-columns:2fr 2fr 1fr 1fr;padding:10px;border-bottom:1px solid #aaa;break-inside:avoid}h3{font-size:20px}'
  w.document.head.append(style)
  w.document.body.append(w.document.importNode(paper.value, true))
  w.print()
}
</script>
<template>
  <section class="border-b text-sm [overflow-wrap:anywhere]">
    <div class="flex flex-wrap items-center gap-2 px-3 py-2">
      <strong class="mr-auto text-primary">{{ title }}</strong>
      <button
        v-for="k in ['timeline', 'manifest'] as const"
        :key="k"
        :aria-expanded="panel === k"
        class="inline-flex items-center gap-1 rounded-lg px-2 min-h-10 hover:bg-muted aria-expanded:bg-primary/10"
        @click="panel = panel === k ? null : k"
      >
        {{ oc(k) }}
        <ChevronDown class="size-4" />
      </button>
      <RouterLink v-if="finance && salesDocument(order)" :to="finance" class="text-primary p-2">
        {{ oc('finance') }} ↗
      </RouterLink>
    </div>
    <div v-if="panel === 'timeline'" class="px-4 pb-3">
      <p v-for="e in events" :key="e.key" class="flex justify-between border-t py-2 gap-3">
        {{ t(e.key) }}
        <time>{{ new Date(e.at!).toLocaleString(locale) }}</time>
      </p>
      <p v-if="order.ledger_progress" class="text-muted-foreground">
        {{ oc('revision') }} {{ order.ledger_progress.revision }} · {{ salesDocument(order) || '—' }}
        {{ order.ledger_progress.invoice ? t('workspace.' + order.ledger_progress.invoice) : '' }}
      </p>
    </div>
    <div v-if="panel === 'manifest'" class="p-3 bg-muted/40">
      <div ref="paper">
        <h3 class="font-semibold">
          {{ oc('manifest') }} · {{ order.order_no }} · {{ orderCustomer(order).name }} ·
          {{ order.truck_no || order.customer_snapshot?.truck_no || '—' }}
        </h3>
        <section
          v-for="i in order.items"
          :key="i.id"
          class="grid grid-cols-2 sm:grid-cols-4 border-b py-2 tabular-nums gap-2"
        >
          <strong>{{ i.product?.model || '—' }}</strong>
          <span>L{{ i.stock_level }} · {{ shadeLabel(i.color_code, t) }}</span>
          <span>{{ t('orders.colBoxes') }} {{ i.boxes }}</span>
          <span>{{ fmtM2(i.m2_total) }}</span>
        </section>
      </div>
      <button
        v-if="lane(order) !== 'closed' && lane(order) !== 'review' && order.items?.length"
        class="mt-2 inline-flex items-center gap-2 min-h-10 px-3 rounded-lg bg-primary text-primary-foreground"
        @click="print"
      >
        <Printer class="size-4" />
        {{ oc('print') }}
      </button>
    </div>
    <p
      v-if="order.ledger_progress?.invoice === 'signed' && lane(order) !== 'closed'"
      class="px-4 pb-2 text-xs text-muted-foreground"
    >
      {{ oc('notice') }}
    </p>
  </section>
</template>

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
import { ChevronDown, Printer, Clock3, ClipboardList, ArrowUpRight } from 'lucide-vue-next'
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
  <section class="journey border-b text-sm [overflow-wrap:anywhere]" @keydown.esc="panel = null">
    <div class="flex flex-wrap items-center gap-2 px-3 sm:px-5 py-2">
      <strong
        v-if="lane(order) !== 'review' && lane(order) !== 'closed' && lane(order) !== 'done'"
        class="mr-auto text-primary"
      >
        {{ title }}
      </strong>
      <button
        v-for="k in ['timeline', 'manifest'] as const"
        :key="k"
        :aria-expanded="panel === k"
        class="toggle inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 min-h-10 text-xs sm:text-sm hover:bg-muted aria-expanded:bg-primary/10 aria-expanded:text-primary max-sm:flex-auto"
        @click="panel = panel === k ? null : k"
      >
        <component :is="k === 'timeline' ? Clock3 : ClipboardList" class="size-4 shrink-0" />
        {{ oc(k) }}
        <ChevronDown class="chevron size-4 shrink-0" />
      </button>
      <RouterLink
        v-if="finance && salesDocument(order)"
        :to="{ path: finance, query: { doc: salesDocument(order) } }"
        class="inline-flex items-center gap-1 text-primary p-2 hover:bg-muted rounded-lg"
      >
        {{ oc('finance') }}
        <ArrowUpRight class="size-4" />
      </RouterLink>
    </div>
    <div v-if="panel === 'timeline'" class="sheet mx-3 mb-3 sm:mx-5 bg-muted/40 px-4 py-2 rounded-xl">
      <p v-for="e in events" :key="e.key" class="event flex justify-between flex-wrap items-center py-2 gap-2">
        {{ t(e.key) }}
        <time class="tabular-nums text-xs text-muted-foreground">{{ new Date(e.at!).toLocaleString(locale) }}</time>
      </p>
      <p v-if="order.ledger_progress" class="text-muted-foreground">
        {{ oc('revision') }} {{ order.ledger_progress.revision }} · {{ salesDocument(order) || '—' }}
        {{ order.ledger_progress.invoice ? t('workspace.' + order.ledger_progress.invoice) : '' }}
      </p>
    </div>
    <div v-if="panel === 'manifest'" class="sheet mx-3 sm:mx-5 mb-3 p-3 bg-muted/40 rounded-xl">
      <div ref="paper">
        <h3 class="font-semibold pb-2 text-sm">
          {{
            [
              oc('manifest'),
              order.order_no,
              orderCustomer(order).name,
              order.truck_no || order.customer_snapshot?.truck_no,
            ]
              .filter(Boolean)
              .join(' · ')
          }}
        </h3>
        <section
          v-for="i in order.items"
          :key="i.id"
          class="grid grid-cols-2 sm:grid-cols-4 border-b py-2 tabular-nums gap-2 text-sm"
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

<style scoped>
.toggle {
  border: 1px solid hsl(var(--border));
  font-weight: 500;
}
.toggle[aria-expanded='true'] {
  border-color: hsl(var(--primary) / 0.35);
}
.toggle[aria-expanded='true'] .chevron {
  transform: rotate(180deg);
}
.event {
  position: relative;
  padding-inline-start: 18px;
}
.event:before,
.event:after {
  content: '';
  position: absolute;
  left: 4px;
}
.event:before {
  top: 0;
  bottom: 0;
  width: 1px;
  background: hsl(var(--primary) / 0.22);
}
.event:first-child:before {
  top: 50%;
}
.event:not(:has(+ .event)):before {
  bottom: 50%;
}
.event:after {
  left: 1px;
  top: calc(50% - 3px);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: hsl(var(--primary));
}
@media (prefers-reduced-motion: no-preference) {
  .toggle,
  .chevron {
    transition:
      background-color 0.16s,
      transform 0.16s,
      border-color 0.16s;
  }
  .sheet {
    animation: appear 0.18s ease-out;
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
}
</style>

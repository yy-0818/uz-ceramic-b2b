<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { Entry } from '@/lib/financeHistory'
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { orderMoney } from '@/lib/orderPricing'
import FulfillmentPanel from './FulfillmentPanel.vue'
const props = defineProps<{ rows: Entry[] }>()
defineEmits<{ unavailable: [] }>()
const { t } = useI18n()
const opened = ref(-1)
const docs = computed(() =>
  props.rows.map((r) => ({ r, lines: Array.isArray(r.lines) && r.lines.length ? r.lines : [null] })),
)
const prices = computed(() =>
  docs.value.some(({ r, lines }) => r.usd != null || lines.some((l) => l?.usd != null || l?.price != null)),
)
</script>
<template>
  <div class="max-h-[65dvh] min-w-0 overflow-auto rounded-lg border">
    <table class="w-full whitespace-nowrap text-left text-xs tabular-nums sm:text-sm">
      <thead class="sticky top-0 z-20 bg-muted text-muted-foreground">
        <tr>
          <th class="sticky left-0 bg-muted">{{ t('orders.colNo') }}</th>
          <th>{{ t('orders.colDate') }}</th>
          <th>{{ t('funds.customer') }}</th>
          <th>{{ t('orders.colModel') }}</th>
          <th>{{ t('inspection.grade') }}</th>
          <th>{{ t('inspection.colors') }}</th>
          <th>{{ t('funds.spec') }}</th>
          <th class="text-right">{{ t('orders.colBoxes') }}</th>
          <th class="text-right">m²</th>
          <template v-if="prices">
            <th class="text-right">{{ t('orders.colUnitPrice') }}</th>
            <th class="text-right">USD</th>
            <th class="text-right">{{ t('pricing.salesRate') }}</th>
          </template>
          <th>{{ t('workspace.plate') }}</th>
          <th>Didox</th>
        </tr>
      </thead>
      <tbody v-for="({ r, lines }, i) in docs" :key="i" :class="opened === i ? 'active' : i % 2 ? 'stripe' : ''">
        <tr v-for="(l, j) in lines" :key="j">
          <template v-if="!j">
            <td :rowspan="lines.length" class="sticky left-0 z-10">
              <button
                type="button"
                class="flex min-h-11 w-[min(40vw,11rem)] items-center gap-1 whitespace-normal text-left text-primary font-semibold [overflow-wrap:anywhere]"
                :aria-expanded="opened === i"
                @click="opened = opened === i ? -1 : i"
              >
                <ChevronRight class="size-4 shrink-0" :class="{ 'rotate-90': opened === i }" />
                <span>{{ r.doc }}</span>
              </button>
              <span
                class="block pb-1 text-xs"
                :class="r.kind === 'return' ? 'text-destructive' : 'text-muted-foreground'"
              >
                {{ t('ledgerHistory.' + r.kind) }}
              </span>
            </td>
            <td :rowspan="lines.length">{{ r.day }}</td>
            <td :rowspan="lines.length">{{ r.name }}</td>
          </template>
          <td class="font-medium">{{ l?.model || '—' }}</td>
          <td>{{ gradeLabel(l?.grade) }}</td>
          <td>{{ l?.color ? shadeLabel(l.color, t) : '—' }}</td>
          <td>{{ l?.spec || '—' }}</td>
          <td class="text-right">{{ l ? (l.boxes ?? '—') : (r.boxes ?? '—') }}</td>
          <td class="text-right">{{ l ? (l.sqm ?? '—') : (r.sqm ?? '—') }}</td>
          <template v-if="prices">
            <td class="text-right">{{ orderMoney(l?.price, 'USD') }}</td>
            <td class="text-right">{{ orderMoney(l ? l.usd : r.usd, 'USD') }}</td>
            <td class="text-right">{{ l?.rate ?? '—' }}</td>
          </template>
          <template v-if="!j">
            <td :rowspan="lines.length">{{ r.plate || '—' }}</td>
            <td :rowspan="lines.length">
              <button
                v-if="r.kind === 'sale'"
                type="button"
                class="min-h-11 font-medium text-primary"
                @click="opened = opened === i ? -1 : i"
              >
                {{ t('funds.details') }}
              </button>
              <span v-else>—</span>
            </td>
          </template>
        </tr>
        <tr v-if="opened === i">
          <td :colspan="prices ? 14 : 11">
            <div class="sticky left-0 w-[min(36rem,calc(100vw-5rem))] space-y-2 whitespace-normal p-2">
              <div class="flex flex-wrap gap-2 font-semibold">
                {{ r.doc }} · {{ r.name }} · {{ r.boxes ?? '—' }} {{ t('customer.catalog.box') }} ·
                {{ r.sqm ?? '—' }} m²
                <span v-if="r.usd != null">{{ orderMoney(r.usd, 'USD') }}</span>
              </div>
              <FulfillmentPanel
                v-if="r.kind === 'sale'"
                :source="r"
                :customer="r.customer"
                :doc="r.doc"
                @unavailable="$emit('unavailable')"
              />
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
<style scoped>
td,
th {
  @apply border-b border-r px-2 py-1.5;
}
td {
  @apply bg-card;
}
.stripe td {
  @apply bg-muted;
}
.active td,
tbody:hover td {
  background: color-mix(in srgb, hsl(var(--primary)) 9%, hsl(var(--card)));
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import type { OrderRow } from '@/composables/useOrders'
import { purchaseSummary } from '@/lib/workspaceInsights'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'
const props = defineProps<{ rows: OrderRow[] }>()
const { t } = useI18n()
const data = computed(() => purchaseSummary(props.rows))
const peak = computed(() => Math.max(1, ...data.value.months.map(([, qty]) => qty)))
</script>
<template>
  <div class="purchases border-t p-4 space-y-5 text-sm tabular-nums">
    <p class="text-muted-foreground">{{ t('desk.shipped') }} · {{ data.count }}</p>
    <template v-if="data.count">
      <div class="grid grid-cols-2 gap-2 text-lg font-semibold text-primary [overflow-wrap:anywhere]">
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtBoxes(data.boxes) }}</div>
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtM2(data.area) }}</div>
      </div>
      <p v-if="data.incomplete" class="text-xs text-muted-foreground">{{ t('desk.partial') }}</p>
      <div v-if="data.months.length" class="space-y-3">
        <h3 class="font-semibold">{{ t('desk.months') }}</h3>
        <div v-for="[month, qty] in data.months" :key="month" class="flex items-center gap-3 text-xs">
          <span>{{ month }}</span>
          <span class="grow h-2 rounded-full bg-muted">
            <span class="block h-full rounded-full bg-primary" :style="{ width: (qty / peak) * 100 + '%' }" />
          </span>
          <span>{{ fmtBoxes(qty) }}</span>
        </div>
      </div>
      <div v-if="data.models.length" class="space-y-3">
        <h3 class="font-semibold">{{ t('desk.models') }}</h3>
        <div v-for="item in data.models" :key="item.model" class="flex items-center gap-3 text-xs">
          <strong class="flex-1 [overflow-wrap:anywhere]">{{ item.model }}</strong>
          <span class="text-muted-foreground">{{ t('desk.frequency', { n: item.orders }) }}</span>
          <span>{{ fmtBoxes(item.boxes) }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { ChevronRight, RefreshCw } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useOrders, type OrderRow } from '@/composables/useOrders'
import { historyLabel, historyStatus } from '@/lib/orderProgress'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{ child: boolean; admin: boolean }>()
const { t, locale } = useI18n()
const { items, loading, error, fetchByStatus } = useOrders(() => props.child)
onMounted(() => fetchByStatus(undefined, 'first'))
function badge(row: OrderRow) {
  switch (historyStatus(row)) {
    case 'cancelled':
      return 'bg-muted text-muted-foreground'
    case 'issued':
      return 'bg-sky-500/10 text-sky-800 dark:text-sky-300'
    case 'shipped':
      return 'bg-violet-500/10 text-violet-800 dark:text-violet-300'
    case 'accounted':
      return 'bg-primary/10 text-primary'
    default:
      return 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
  }
}
function label(row: OrderRow) {
  if (
    ['pending', 'audited'].includes(historyStatus(row)) &&
    (row.parent_review === 'pending' || row.ledger_progress?.review === 'pending')
  )
    return t('child.pending')
  return t(historyLabel(row))
}
</script>
<template>
  <section class="recent min-w-0">
    <header class="flex items-center gap-2 mb-2">
      <h2 class="font-semibold flex-1">{{ t('desk.recent') }}</h2>
      <Button
        variant="ghost"
        size="icon"
        :aria-label="t('common.refresh')"
        :disabled="loading"
        @click="fetchByStatus(undefined, 'first', false, true)"
      >
        <RefreshCw class="size-4" :class="{ 'animate-spin': loading }" />
      </Button>
      <RouterLink class="flex items-center text-sm text-primary font-medium min-h-11" to="/orders">
        {{ t('desk.all') }}
        <ChevronRight class="size-4" />
      </RouterLink>
    </header>
    <div class="rounded-2xl bg-card border divide-y overflow-hidden" :aria-busy="loading">
      <p v-if="error" role="alert" class="p-4 text-sm text-destructive">{{ t('orders.slow') }}</p>
      <p v-else-if="!items.length" class="p-6 text-center text-muted-foreground text-sm">
        {{ t(loading ? 'common.loading' : 'orders.empty') }}
      </p>
      <RouterLink
        v-for="row in items.slice(0, 5)"
        :key="row.id"
        :to="'/orders/' + row.id"
        class="flex items-center gap-3 p-4 hover:bg-accent focus-visible:bg-accent text-sm"
      >
        <span class="flex-1 min-w-0">
          <strong class="block [overflow-wrap:anywhere] tabular-nums">{{ row.order_no }}</strong>
          <span class="block mt-1 text-muted-foreground text-xs truncate">
            {{ admin && row.account?.account_name ? row.account.account_name + ' · ' : ''
            }}{{ row.created_at ? new Date(row.created_at).toLocaleDateString(locale) : '—' }}
          </span>
        </span>
        <span
          class="rounded-full px-3 py-1 text-xs font-medium max-w-[48%] [overflow-wrap:anywhere]"
          :class="badge(row)"
        >
          {{ label(row) }}
        </span>
        <ChevronRight class="size-4 text-muted-foreground" />
      </RouterLink>
    </div>
  </section>
</template>

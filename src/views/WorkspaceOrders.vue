<script setup lang="ts">
import BuyAgain from './workspace/BuyAgain.vue'
import { onDeskRefresh, type DeskRefreshBatch } from '@/composables/useDeskRefresh'
import { pageSection } from '@/components/ui/pageSection'
import WorkspaceSkeleton from './workspace/WorkspaceSkeleton.vue'
import { h, ref, nextTick, watch, onMounted, onBeforeUnmount } from 'vue'
import Card from '@/components/ui/Card.vue'
import { ChevronRight, RefreshCw } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useOrders, type OrderRow } from '@/composables/useOrders'
import { historyLabel, historyStatus } from '@/lib/orderProgress'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{
  child: boolean
  admin: boolean
  analysis?: boolean
  count: number
  compact: boolean
  tick: number
}>()
const { t, locale } = useI18n()
// Start recent orders with the workspace. Only the expanded analysis needs purchase history.
const WorkspacePurchases = pageSection(
  () => import('./WorkspacePurchases.vue'),
  () => h(WorkspaceSkeleton, { panel: 'orders', compact: props.compact }),
)
const { items, hasMore, loading, error, fetchByStatus } = useOrders(() => props.child)
const purchases = ref<InstanceType<typeof WorkspacePurchases>>()
function firstPage(batch?: DeskRefreshBatch) {
  return fetchByStatus(undefined, 'first', false, true, {
    batch,
    adminRecent: props.admin && !props.analysis && !props.child,
  })
}
const mobile = onDeskRefresh(
  async (batch) => {
    await firstPage(batch)
    if (error.value || loading.value) return false
    // A new set of rows starts a stock read in the expanded analysis panel.
    await nextTick()
    return purchases.value ? purchases.value.stockUpdated() : true
  },
  {
    panel: props.analysis ? 'analysis' : 'recent',
    ready: () => !loading.value && !error.value && (!purchases.value || purchases.value.stockReady),
  },
)
onMounted(() => firstPage())
watch(
  () => props.tick,
  () => {
    if (!props.analysis) void firstPage()
  },
)
let disposed = false
onBeforeUnmount(() => (disposed = true))
async function loadAll() {
  while (!disposed && props.analysis && hasMore.value && !loading.value && !error.value) {
    const last = items.value.at(-1)?.id
    await fetchByStatus(undefined, 'more')
    if (items.value.at(-1)?.id === last) break
  }
}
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
  <Card
    class="min-w-0 overflow-hidden shadow-none border-0 rounded-none"
    :class="!mobile && !analysis ? 'recent-list' : ''"
  >
    <div
      v-if="analysis || (error && !mobile)"
      class="px-3 pb-2 flex justify-between gap-2 items-center flex-wrap text-xs text-muted-foreground"
    >
      <template v-if="analysis">
        <span>{{ t('desk.loaded', { n: items.length }) }}</span>
        <Button v-if="hasMore" variant="outline" size="sm" :disabled="loading" @click="loadAll">
          {{ t('desk.full') }}
        </Button>
      </template>
      <Button
        v-if="!mobile"
        variant="ghost"
        size="icon"
        :aria-label="t('common.refresh')"
        :disabled="loading"
        @click="firstPage()"
      >
        <RefreshCw class="size-4" />
      </Button>
    </div>
    <p v-if="error" role="alert" class="p-4 text-sm text-destructive">{{ t('orders.slow') }}</p>
    <WorkspaceSkeleton v-else-if="loading && !items.length && !analysis" panel="orders" :compact="compact" />
    <p
      v-else-if="!items.length && (!analysis || admin)"
      class="p-6 text-center text-muted-foreground text-sm max-md:p-3 max-md:pt-0"
    >
      {{ t(loading ? 'common.loading' : 'orders.empty') }}
    </p>
    <WorkspacePurchases ref="purchases" v-else-if="analysis && !admin" :rows="items" :mobile="mobile" />
    <div v-else class="divide-y overflow-hidden" :aria-busy="loading">
      <BuyAgain v-if="!admin && !analysis" :rows="items" />
      <RouterLink
        v-for="row in items.slice(0, count)"
        :key="row.id"
        :to="'/orders/' + row.id"
        :class="compact ? 'py-1.5' : 'py-3'"
        class="recent-row flex items-center gap-3 px-3 max-md:py-2 hover:bg-accent focus-visible:bg-accent text-sm"
      >
        <span class="recent-summary flex-1 min-w-0">
          <strong class="block [overflow-wrap:anywhere] tabular-nums">{{ row.order_no || '—' }}</strong>
          <span class="recent-meta block mt-1 text-muted-foreground text-xs truncate">
            <span v-if="admin && row.account?.account_name" class="recent-party" :title="row.account.account_name">
              {{ row.account.account_name }}
              <span class="separator">·</span>
            </span>
            <time :datetime="row.created_at">
              {{
                row.created_at
                  ? new Date(row.created_at).toLocaleDateString(locale, { timeZone: 'Asia/Tashkent' })
                  : '—'
              }}
            </time>
          </span>
        </span>
        <span
          class="recent-status rounded-full px-3 py-1 text-xs font-medium max-w-[48%] [overflow-wrap:anywhere]"
          :class="badge(row)"
        >
          {{ label(row) }}
        </span>
        <ChevronRight class="size-4 text-muted-foreground" />
      </RouterLink>
    </div>
  </Card>
</template>
<style scoped>
.recent-list {
  container: recent-list / inline-size;
}
@container recent-list (min-width: 36rem) {
  .recent-row {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 7.25rem minmax(0, 1.15fr) 1rem;
    min-height: 2.5rem;
  }
  .recent-summary,
  .recent-meta {
    display: contents;
  }
  .recent-party {
    @apply truncate text-sm;
  }
  .separator {
    display: none;
  }
  .recent-meta time {
    grid-column: 3;
    font-variant-numeric: tabular-nums;
  }
  .recent-status {
    @apply justify-self-end text-center max-w-full;
  }
}
</style>

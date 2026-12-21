<script setup lang="ts">
import WorkspacePurchases from './WorkspacePurchases.vue'
import { workspaceTasks } from '@/lib/workspaceInsights'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import Card from '@/components/ui/Card.vue'
import { FileText, ChevronRight, RefreshCw } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useOrders, type OrderRow } from '@/composables/useOrders'
import { historyLabel, historyStatus } from '@/lib/orderProgress'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{ child: boolean; admin: boolean }>()
const { t, locale } = useI18n()
const { items, hasMore, loading, error, fetchByStatus } = useOrders(() => props.child)
onMounted(() => fetchByStatus(undefined, 'first'))
const { appUser } = useAuth()
const tab = ref<'recent' | 'tasks' | 'analysis'>('recent')
const parent = computed(() =>
  !props.child && appUser.value?.role === 'customer' ? appUser.value.account_id : undefined,
)
const groups = computed(() =>
  workspaceTasks(items.value, {
    admin: props.admin,
    warehouse: allows(appUser.value, 'warehouse'),
    parent: parent.value,
  }),
)
const total = computed(() => Object.values(groups.value).reduce((sum, rows) => sum + rows.length, 0))
const tabs = computed(() =>
  (['recent', 'tasks', 'analysis'] as const).filter((key) =>
    key === 'tasks' ? props.admin || !!parent.value : key !== 'analysis' || !props.admin,
  ),
)
let disposed = false
onBeforeUnmount(() => (disposed = true))
async function loadAll() {
  while (!disposed && tab.value === 'analysis' && hasMore.value && !loading.value && !error.value) {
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
  <Card class="recent min-w-0 overflow-hidden">
    <header class="flex items-center gap-2 px-3 py-2">
      <h2 class="flex items-center gap-2 text-sm font-semibold flex-1">
        <FileText class="size-4 text-primary" />
        {{ t('nav.orders') }}
      </h2>
      <Button
        variant="outline"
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
    <div class="px-2 pb-2 sm:px-3 sm:pb-3 border-b">
      <div class="grid grid-flow-col auto-cols-fr gap-1 rounded-xl bg-muted/60 p-1">
        <Button
          v-for="key in tabs"
          :key="key"
          size="sm"
          :variant="tab === key ? 'default' : 'ghost'"
          class="min-h-11 h-auto min-w-0 gap-1 whitespace-normal border-transparent px-1 py-1 text-xs leading-tight [overflow-wrap:anywhere] lg:text-sm"
          :aria-pressed="tab === key"
          @click="tab = key"
        >
          {{ t('desk.' + key) }}
          <strong v-if="key === 'tasks' && total" class="tabular-nums">{{ total }}</strong>
        </Button>
      </div>
    </div>
    <div
      v-if="tab !== 'recent'"
      class="flex flex-wrap gap-2 justify-between items-center p-3 text-xs text-muted-foreground"
    >
      <span>{{ t('desk.loaded', { n: items.length }) }}</span>
      <Button v-if="hasMore && tab === 'analysis'" variant="outline" size="sm" :disabled="loading" @click="loadAll">
        {{ t('desk.full') }}
      </Button>
      <Button
        v-else-if="hasMore"
        variant="outline"
        size="sm"
        :disabled="loading"
        @click="fetchByStatus(undefined, 'more')"
      >
        {{ t('desk.older') }}
      </Button>
    </div>
    <p v-if="error" role="alert" class="p-4 text-sm text-destructive">{{ t('orders.slow') }}</p>
    <p v-else-if="!items.length" class="p-6 text-center text-muted-foreground text-sm">
      {{ t(loading ? 'common.loading' : 'orders.empty') }}
    </p>
    <WorkspacePurchases v-else-if="tab === 'analysis' && !admin" :rows="items" />
    <div v-else-if="tab === 'tasks'" class="divide-y">
      <p v-if="!total" class="text-center text-muted-foreground p-5 text-sm">{{ t('desk.clear') }}</p>
      <template v-for="(rows, kind) in groups" :key="kind">
        <div v-if="rows.length" class="divide-y overflow-hidden text-sm">
          <div class="flex items-center gap-2 bg-muted/50 px-4 py-3">
            <h3 class="font-semibold">{{ t('desk.' + kind) }}</h3>
            <span>{{ rows.length }}</span>
            <RouterLink
              v-if="kind === 'ship' && rows.some((o) => !o.ledger_progress)"
              class="ml-auto text-primary"
              to="/warehouse"
            >
              {{ t('nav.fulfillment') }} →
            </RouterLink>
          </div>
          <RouterLink
            v-for="row in rows"
            :key="row.id"
            :to="'/orders/' + row.id"
            class="flex items-center gap-2 p-4 hover:bg-accent"
          >
            <span class="flex-1 min-w-0 [overflow-wrap:anywhere] font-semibold">
              {{ row.order_no }}
              <span class="block truncate text-muted-foreground text-xs font-normal">
                {{ admin ? row.account?.account_name : row.sub_account?.account_name }}
              </span>
            </span>
            <span class="text-xs max-w-[40%]">{{ label(row) }}</span>
            <ChevronRight class="size-4" />
          </RouterLink>
        </div>
      </template>
    </div>
    <div v-else class="divide-y overflow-hidden" :aria-busy="loading">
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
  </Card>
</template>

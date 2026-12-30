<!--
  src/views/customer/OrderHistoryPage.vue
  客户订单历史
-->
<script setup lang="ts">
import TaskState from '@/components/ui/TaskState.vue'
import MobileActions from '@/components/ui/MobileActions.vue'
import { vChoiceRail } from '@/directives/choiceRail'
import { vChange } from '@/directives/change'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useRoute } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { supabase } from '@/lib/supabase'
import { confirmAction, notify } from '@/composables/useFeedback'
import { invalidatePages } from '@/lib/pageCache'
import { stagePlatform } from '@/lib/purchaseArchive'
import { useArchiveWords } from '@/lib/archiveWords'
import { accessible, allows } from '@/lib/staffPermissions'
import { oc, lane, csvCell } from '@/lib/orderCenter'
import { useField } from '@/views/layout/quick'
import { historyStatus, historyLabel, salesDocument } from '@/lib/orderProgress'
import { catalogUnit } from '@/lib/catalogUnit'

import LedgerHistory from '@/components/LedgerHistory.vue'
import { shadeLabel } from '@/lib/shadeLabel'
import { orderCustomer } from '@/lib/orderCustomer'
import { nextTick, ref, computed, onMounted } from 'vue'
import { useInventoryAccess } from '@/composables/useInventoryAccess'
import { useRouter } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { fmtM2 } from '@/lib/formatters'
import {
  Archive,
  ListChecks,
  Warehouse,
  SlidersHorizontal,
  Download,
  ChevronRight,
  MessageCircle,
  X,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-vue-next'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Input from '@/components/ui/Input.vue'
import Badge from '@/components/ui/Badge.vue'
import Table from '@/components/ui/Table.vue'
import TableHeader from '@/components/ui/TableHeader.vue'
import TableBody from '@/components/ui/TableBody.vue'
import TableRow from '@/components/ui/TableRow.vue'
import TableHead from '@/components/ui/TableHead.vue'
import TableCell from '@/components/ui/TableCell.vue'

import Skeleton from '@/components/ui/Skeleton.vue'

import { useAuth } from '@/composables/useAuth'
import { displayTotal, orderMoney } from '@/lib/orderPricing'
import type { OrderRow } from '@/composables/useOrders'
import { usePlatformOrders } from '@/composables/usePlatformOrders'

const { t, locale } = useI18n()
const inventoryAccess = useInventoryAccess()
const router = useRouter()
const login = useAuth()
const archiveWord = useArchiveWords()
const drafting = ref(false)
const draftAccess = computed(() => {
  const u = login.appUser.value
  return !!u && accessible(u, '/purchase') && accessible(u, '/orders')
})
function canDraft(o: OrderRow) {
  const u = login.appUser.value
  const account = login.account.value
  if (!u || !o.items?.length || !draftAccess.value) return false
  return (
    u.role === 'admin' ||
    (account && (account.parent_id ? o.sub_account_id === account.id : o.account_id === account.id))
  )
}
async function draft(o: OrderRow) {
  const u = login.appUser.value
  if (!u || drafting.value || !canDraft(o)) return
  const token = stagePlatform(JSON.stringify([u.id, u.account_id, u.role]), o)
  if (!token) return notify.error(archiveWord('invalid'))
  drafting.value = true
  try {
    await router.push({ path: '/purchase', query: { repeat: token } })
  } finally {
    drafting.value = false
  }
}

const route = useRoute()
const archiveOpen = ref(route.query.archive === '1')
const tabs = ['platform', 'posted'] as const
const platformTitle = computed(
  () => ({ zh: '平台订单', en: 'Platform orders', ru: 'Заказы платформы', uz: 'Platforma buyurtmalari' })[locale.value],
)
const savedStatus = useField('/orders/status')
const statusFilter = computed({
  get: () => STATUSES.find((x) => x === savedStatus.value) ?? 'all',
  set: (v: (typeof STATUSES)[number]) => {
    savedStatus.value = v
  },
})
const STATUSES = ['all', 'pending', 'issued', 'shipped', 'accounted', 'cancelled'] as const
const priceVisible = computed(() => {
  const { role, account } = login
  return (
    role.value === 'admin' ||
    (['customer', 'fin_customer'].includes(role.value ?? '') &&
      !!account.value &&
      (!account.value.parent_id || account.value.can_view_prices === true))
  )
})
function estimate(o: OrderRow) {
  const rate = o.currency === 'USD' ? o.items?.[0]?.price_snapshot?.sales_rate : undefined
  const total = displayTotal(o.items, rate)
  return total == null || !o.currency ? t('pricing.pending') : orderMoney(total, rate ? 'UZS' : o.currency)
}
function statusText(order: OrderRow) {
  const queue = lane(order)
  return queue === 'review' || queue === 'closed' ? oc(queue) : t(historyLabel(order))
}
function chatTarget(o: OrderRow) {
  if (!allows(login.appUser.value, 'chat')) return
  const id = login.isAdmin.value ? (o.sub_account_id ?? o.account_id) : login.account.value?.id
  if (!id) return
  const attach = o.parent_review === 'not_required' || o.parent_review === 'approved'
  return { path: '/chat', query: { room: 's:' + id, ...(attach ? { order: o.id, no: o.order_no } : {}) } }
}

const keyword = useField('/orders')

const start = useField('/orders/start'),
  end = useField('/orders/end'),
  focus = useField('/orders/focus'),
  compact = useField('/orders/compact')
const showPrice = computed(() => priceVisible.value && compact.value !== 'hide')
const canViewReservations = computed(() =>
  Boolean(
    (login.role.value === 'admin' && allows(login.appUser.value, 'inventory')) ||
    (['customer', 'fin_customer'].includes(login.role.value ?? '') &&
      login.account.value &&
      inventoryAccess.value?.reservations),
  ),
)
const narrow = useMediaQuery('(max-width: 639px)')
const buyerView = computed(() => ['customer', 'fin_customer'].includes(login.role.value ?? ''))
const queues = ['review', 'follow', 'ship'] as const
const reviewing = ref(false)
const approvals = computed(() =>
  filteredOrders.value.filter(
    (o) =>
      login.role.value === 'customer' &&
      !login.account.value?.parent_id &&
      login.appUser.value?.account_id === o.account_id &&
      o.parent_review === 'pending' &&
      o.status === 'pending' &&
      !o.ledger_progress &&
      o.items?.length &&
      o.items.length <= 8,
  ),
)
async function reviewQueue() {
  if (reviewing.value) return
  reviewing.value = true
  const user = login.appUser.value?.id
  try {
    for (const o of approvals.value.slice(0, 10)) {
      if (!list.value || !approvals.value.includes(o) || login.appUser.value?.id !== user) break
      const description = [
        orderCustomer(o).name,
        ...(o.items ?? []).map((i) =>
          [
            i.product?.model || i.product_id,
            'L' + i.stock_level,
            i.color_code,
            i.boxes + ' ' + t('orders.colBoxes'),
          ].join(' · '),
        ),
      ].join(' / ')
      if (!(await confirmAction({ title: t('child.approve') + ' · ' + o.order_no, description }))) break
      if (!list.value || !approvals.value.includes(o) || login.appUser.value?.id !== user) break
      const { error } = await supabase.rpc('review_child_order' as never, { target: o.id, approve: true } as never)
      if (error) throw error
      invalidatePages('orders', 'inventory')
      notify.success(o.order_no + ' · ' + t('child.approved'))
    }
  } catch {
    notify.error(oc('retry'))
  } finally {
    reviewing.value = false
    if (login.appUser.value?.id === user) await refresh()
  }
}
const tab = computed(() => (['sales', 'returns', 'posted'].includes(String(route.query.tab)) ? 'posted' : 'platform'))
const ordersApi = usePlatformOrders(() =>
  tab.value === 'platform'
    ? {
        p_query: keyword.value.trim(),
        p_start: start.value || null,
        p_end: end.value || null,
        p_status: statusFilter.value,
        p_lane: focus.value,
      }
    : null,
)
const { items: filteredOrders, total: totalCount, counts, delayed, refresh, exporting, exported } = ordersApi
import { useOrderUpdates } from '@/composables/useOrderUpdates'
useOrderUpdates(
  () => undefined,
  () => refresh(),
)
const anchor = useField('/orders/anchor')
function selectTab(value: (typeof tabs)[number]) {
  void router.replace({ query: { ...route.query, archive: undefined, tab: value } })
}
const list = ref<HTMLElement>()
function viewOrder(id: string) {
  remember(id)
  void router.push('/orders/' + id)
}
function remember(id: string) {
  anchor.value = id
}
onMounted(async () => {
  const target = anchor.value
  anchor.value = ''
  await refresh()
  if (!target) return
  for (
    let i = 0;
    i < 9 &&
    list.value &&
    ordersApi.hasMore.value &&
    !ordersApi.error.value &&
    !ordersApi.items.value.some((o) => o.id === target);
    i++
  ) {
    if (ordersApi.loading.value) break
    await refresh(true)
  }
  await nextTick()
  const row = Array.from(list.value?.querySelectorAll<HTMLElement>('[data-row-order]') ?? []).find(
    (el) => el.dataset.rowOrder === target && el.getClientRects().length,
  )
  row?.scrollIntoView({ block: 'nearest' })
})

const selectStatus = (status: (typeof STATUSES)[number]) => {
  focus.value = ''
  if (statusFilter.value === status) return
  statusFilter.value = status
}

const fmtDate = (s: string | null) =>
  s
    ? new Date(s).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' })
    : '—'

function csvRows(rows: OrderRow[]) {
  return rows
    .map((order) =>
      [
        order.order_no,
        fmtDate(order.created_at),
        statusText(order),
        salesDocument(order),
        order.items?.reduce((sum, item) => sum + item.boxes, 0),
        order.items?.reduce((sum, item) => sum + Number(item.m2_total), 0).toFixed(2),
      ]
        .map(csvCell)
        .join(','),
    )
    .join('\r\n')
}
async function download(loadedOnly = false) {
  try {
    const language = locale.value
    const header = [
      'orders.colNo',
      'orders.colDate',
      'orders.colStatus',
      'ledgerHistory.sales',
      'orders.colBoxes',
      'orders.colM2',
    ]
      .map((key) => csvCell(t(key)))
      .join(',')
    const chunks = loadedOnly ? [csvRows(filteredOrders.value)] : await ordersApi.collectCsv(csvRows)
    if (!chunks || !list.value || language !== locale.value) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(['\ufeff', header, '\r\n', chunks.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
    )
    link.download = loadedOnly ? 'orders-loaded.csv' : 'orders.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch {
    if (list.value) notify.error(oc('changed'))
  }
}
function revealChoice(e: MouseEvent) {
  const bar = e.currentTarget as HTMLElement
  const item = (e.target as HTMLElement).closest('button')
  if (item && bar.scrollWidth > bar.clientWidth) {
    const box = item.getBoundingClientRect()
    bar.scrollBy({
      left: box.left - bar.getBoundingClientRect().left + (box.width - bar.clientWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
}
function openRow(event: MouseEvent, id: string) {
  if ((event.target as HTMLElement).closest('button,a') || window.getSelection()?.toString()) return
  viewOrder(id)
}
const hasFilters = computed(
  () => !!(keyword.value || focus.value || start.value || end.value || statusFilter.value !== 'all'),
)
const canBrowse = computed(() => !!login.appUser.value && accessible(login.appUser.value, '/catalog'))
function clearFilters() {
  start.value = end.value = focus.value = ''
  keyword.value = ''
  selectStatus('all')
}

const pullEnabled = onPageRefresh(
  async () => {
    await refresh()
    return !ordersApi.error.value
  },
  {
    busy: () => ordersApi.loading.value || reviewing.value || exporting.value,
    when: () => tab.value === 'platform' && !archiveOpen.value,
  },
)
</script>

<template>
  <div
    ref="list"
    class="flex min-w-0 flex-col gap-3 md:gap-4"
    :class="tab === 'posted' ? 'min-h-0 flex-1' : 'md:min-h-[24rem] md:flex-1'"
  >
    <LedgerHistory v-if="archiveOpen" @close="archiveOpen = false" />
    <nav class="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1">
      <button
        v-for="key in tabs"
        :key="key"
        type="button"
        class="min-h-11 rounded-lg px-1 text-sm font-medium transition-colors hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground [overflow-wrap:anywhere]"
        :aria-pressed="tab === key"
        @click="selectTab(key)"
      >
        {{ key === 'platform' ? platformTitle : t('ledgerHistory.' + key) }}
      </button>
    </nav>
    <LedgerHistory v-if="tab !== 'platform'" inline />
    <Card
      v-else
      class="flex min-w-0 flex-col overflow-hidden md:min-h-0 md:flex-1"
      :aria-busy="ordersApi.loading.value"
    >
      <!-- 搜索 + 状态过滤 -->
      <div class="order-tools flex shrink-0 flex-wrap items-center gap-2 border-b p-2 sm:p-3">
        <div class="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
          <!-- 搜索 -->
          <div class="relative min-w-0 flex-1 basis-40">
            <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              v-model="keyword"
              type="search"
              :aria-label="t('orders.searchPlaceholder')"
              :title="oc('search')"
              :placeholder="narrow ? t('common.search') : oc('search')"
              class="h-11 pl-9 pr-2 placeholder:text-sm sm:h-10 bg-muted/60 focus:bg-background focus:ring-2 focus:ring-primary/20 transition-colors"
            />
          </div>
          <Button
            v-if="!pullEnabled"
            size="sm"
            variant="outline"
            class="size-11 shrink-0 p-0 sm:size-10"
            :disabled="ordersApi.loading.value && !delayed"
            :aria-label="t('common.refresh')"
            @click="refresh()"
          >
            <Loader2 v-if="ordersApi.loading.value" class="h-4 w-4 animate-spin" />
            <RefreshCw v-else class="h-4 w-4" />
          </Button>
        </div>
        <div class="flex items-center gap-1">
          <MobileActions v-slot="{ mobile }" :inline="!canViewReservations">
            <Button
              variant="outline"
              :class="mobile ? '' : 'tool'"
              :title="t('ledgerHistory.archive')"
              @click="archiveOpen = true"
            >
              <Archive class="size-4" />
              <span :class="{ 'max-xl:sr-only': !mobile }">{{ t('ledgerHistory.archive') }}</span>
            </Button>
            <Button
              v-if="canViewReservations"
              :title="t(login.role.value === 'admin' ? 'inventory.reserved' : 'inventory.own')"
              :class="mobile ? '' : 'tool'"
              variant="outline"
              size="sm"
              @click="router.push({ name: 'inventory', query: { tab: 'reserved', q: keyword.trim() || undefined } })"
            >
              <Warehouse class="size-4" />
              <span :class="{ 'max-xl:sr-only': !mobile }">
                {{ t(login.role.value === 'admin' ? 'inventory.reserved' : 'inventory.own') }}
              </span>
            </Button>
          </MobileActions>
        </div>
        <details
          class="filters text-xs min-w-0 open:basis-full"
          @keydown.esc="($event.currentTarget as HTMLDetailsElement).open = false"
        >
          <summary
            :aria-controls="buyerView ? 'order-stages' : undefined"
            :title="oc('filters')"
            class="tool cursor-pointer"
            :data-buyer="buyerView"
            :class="{ 'text-primary bg-primary/10': start || end || compact || statusFilter !== 'all' }"
          >
            <SlidersHorizontal class="size-4" />
            <span :class="buyerView ? 'max-sm:sr-only' : 'max-xl:sr-only'">{{ oc('filters') }}</span>
          </summary>
          <div class="filter-fields flex flex-wrap items-end gap-3 rounded-xl bg-muted/50 p-3 mt-2">
            <fieldset v-if="buyerView" id="order-stages" class="min-w-0 basis-full">
              <legend class="mb-2 font-medium">{{ oc('stage') }}</legend>
              <div class="grid grid-cols-3 gap-1.5 md:grid-cols-6">
                <button
                  v-for="s in STATUSES"
                  :key="s"
                  type="button"
                  :aria-pressed="statusFilter === s"
                  class="min-h-11 rounded-lg bg-card px-1 py-1.5 font-medium leading-tight [overflow-wrap:anywhere] aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  @click="selectStatus(s)"
                >
                  {{ t(s === 'issued' ? 'trade.issued' : 'orders.status.' + s) }}
                </button>
              </div>
            </fieldset>
            <label class="grid min-w-0 gap-1 max-sm:flex-[1_1_45%]">
              {{ oc('from') }}
              <input
                type="date"
                v-model="start"
                :max="end"
                class="min-w-0 w-full h-10 bg-background border rounded-lg p-2 focus:border-primary"
              />
            </label>
            <label class="grid min-w-0 gap-1 max-sm:flex-[1_1_45%]">
              {{ oc('to') }}
              <input
                type="date"
                v-model="end"
                :min="start"
                class="min-w-0 w-full h-10 bg-background border rounded-lg p-2 focus:border-primary"
              />
            </label>
            <label v-if="priceVisible" class="flex items-center gap-2 py-2">
              <input
                class="size-4 accent-primary"
                type="checkbox"
                :checked="showPrice"
                @change="compact = showPrice ? 'hide' : ''"
              />
              {{ t('workspace.estimate') }}
            </label>
            <Button variant="outline" @click="clearFilters">{{ oc('reset') }}</Button>
            <Button
              v-if="ordersApi.hasMore.value"
              variant="outline"
              :disabled="exporting || ordersApi.loading.value || !!ordersApi.error.value"
              @click="download(true)"
            >
              {{ oc('loaded') }} · {{ filteredOrders.length }}
            </Button>
            <Button
              variant="outline"
              :disabled="exporting || !filteredOrders.length || ordersApi.loading.value || !!ordersApi.error.value"
              @click="download()"
            >
              <Loader2 v-if="exporting" class="size-4 animate-spin" />
              <Download v-else class="size-4" />
              {{ oc('export') }} · {{ exporting ? exported + ' / ' : '' }}{{ totalCount }}
            </Button>
            <small class="basis-full text-xs text-muted-foreground">{{ oc('scope') }}</small>
          </div>
        </details>
        <div
          v-if="start || end || keyword || ordersApi.hasMore.value || focus || statusFilter !== 'all'"
          class="flex basis-full items-center flex-wrap gap-2 text-xs text-muted-foreground"
        >
          <button
            v-if="start || end || keyword || focus || statusFilter !== 'all'"
            class="flex max-w-full flex-wrap items-center min-h-8 px-2 gap-1 rounded-md text-primary bg-primary/10"
            @click="clearFilters"
          >
            <span v-if="statusFilter !== 'all'">
              {{ t(statusFilter === 'issued' ? 'trade.issued' : 'orders.status.' + statusFilter) }}
            </span>
            <span v-if="keyword" class="max-w-32 truncate">{{ keyword }}</span>
            <span v-for="queue in queues.filter((k) => k === focus)" :key="queue">{{ oc(queue) }}</span>
            {{ start }} {{ end }} {{ oc('reset') }}
            <X class="size-3" />
          </button>
          <span aria-live="polite">{{ filteredOrders.length }} / {{ totalCount }}</span>
        </div>
        <div
          v-if="!buyerView"
          v-choice-rail
          class="rails states"
          role="group"
          :aria-label="oc('stage')"
          @click="revealChoice"
        >
          <Button
            v-for="s in STATUSES"
            :key="s"
            size="sm"
            variant="ghost"
            class="min-h-10 h-auto shrink-0 sm:flex-1 gap-1 whitespace-nowrap border-transparent px-3 py-1 text-xs leading-tight [overflow-wrap:anywhere] lg:text-sm"
            :aria-pressed="statusFilter === s"
            @click="selectStatus(s)"
          >
            {{ t(s === 'issued' ? 'trade.issued' : `orders.status.${s}`) }}
            <Badge
              v-if="s === 'all' && statusFilter === 'all' && totalCount > 0"
              variant="secondary"
              class="text-[11px] tabular-nums px-1.5"
            >
              {{ totalCount }}
            </Badge>
          </Button>
        </div>
        <div v-choice-rail class="rails lanes text-xs" role="group" :aria-label="oc('queue')" @click="revealChoice">
          <button
            v-if="buyerView"
            type="button"
            class="min-h-10 rounded-xl bg-muted/60 px-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            :aria-pressed="!focus && statusFilter === 'all'"
            @click="selectStatus('all')"
          >
            {{ t('orders.status.all') }}
            <span v-if="!focus && statusFilter === 'all'" class="count">{{ totalCount }}</span>
          </button>
          <button
            v-for="k in queues"
            :key="k"
            :aria-pressed="focus === k"
            class="min-h-10 px-2 rounded-xl bg-muted/60 hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            @click="focus = focus === k ? '' : k"
          >
            {{ oc(k) }}
            <span class="count">{{ counts[k] }}</span>
          </button>
          <Button v-if="focus === 'review' && approvals.length" :disabled="reviewing" @click="reviewQueue">
            {{ oc('batch') }} · {{ Math.min(approvals.length, 10) }}
          </Button>
          <RouterLink
            v-if="login.role.value === 'customer' || login.isAdmin.value"
            class="relative ml-auto inline-flex gap-1 items-center justify-center min-h-10 min-w-10 rounded-lg hover:bg-muted px-2 text-primary"
            :aria-label="oc('queue')"
            :title="oc('queue')"
            :to="{ path: '/workspace', query: { view: login.account.value?.parent_id ? 'progress' : 'tasks' } }"
          >
            <ListChecks class="size-4" />
            <span class="hidden sm:inline">{{ oc('queue') }}</span>
          </RouterLink>
        </div>
      </div>

      <TaskState v-if="ordersApi.error.value && !filteredOrders.length" kind="error" :title="oc('failed')">
        <Button :disabled="ordersApi.loading.value" @click="refresh()">{{ t('common.refresh') }}</Button>
      </TaskState>
      <div
        v-else-if="delayed || ordersApi.error.value"
        role="alert"
        class="flex flex-wrap items-center justify-between gap-2 bg-destructive/5 px-4 py-2 text-sm text-destructive"
      >
        {{ delayed ? t('orders.slow') : ordersApi.error.value }}
        <Button v-if="!ordersApi.loading.value" variant="outline" @click="refresh()">{{ t('common.refresh') }}</Button>
      </div>
      <div
        v-loading-surface
        v-if="!ordersApi.fetched.value && !ordersApi.error.value"
        role="status"
        class="overflow-hidden lg:divide-y"
      >
        <span class="sr-only">{{ t('common.loading') }}</span>
        <div class="grid gap-2 bg-muted/40 p-2 lg:hidden">
          <div v-for="i in 3" :key="i" class="order-tile grid gap-1.5 p-3">
            <div class="flex h-7 items-center justify-between gap-2">
              <Skeleton class="h-4 w-2/5" />
              <Skeleton class="h-5 w-16 rounded-full" />
            </div>
            <div class="flex h-9 flex-col justify-between">
              <Skeleton class="h-4 w-1/3" />
              <Skeleton class="h-3 w-2/3" />
            </div>
            <Skeleton class="h-4 w-3/5" />
            <Skeleton v-if="buyerView" class="h-8 w-full rounded-lg" />
            <div class="flex h-5 items-center justify-between">
              <Skeleton class="h-3 w-1/3" />
              <Skeleton class="h-4 w-1/4" />
            </div>
            <div class="flex items-center justify-between border-t pt-2">
              <Skeleton class="h-4 w-20" />
              <Skeleton class="size-11 rounded-lg" />
            </div>
            <Skeleton v-if="draftAccess" class="mt-1.5 h-11 rounded-lg" />
          </div>
        </div>
        <div
          v-for="i in 8"
          :key="i"
          class="hidden items-center gap-3 p-4 lg:grid lg:grid-cols-[1.3fr_1fr_1.5fr_.6fr_.8fr_.8fr_.4fr]"
        >
          <Skeleton class="h-4 w-32 max-w-full" />
          <Skeleton class="h-5 w-16 rounded-full lg:order-6" />
          <Skeleton class="h-3 w-24 max-w-full" />
          <Skeleton class="h-3 w-14 lg:order-5" />
          <Skeleton class="hidden h-4 w-4/5 lg:block" />
          <Skeleton class="hidden h-3 w-8 lg:block" />
          <Skeleton class="hidden size-7 rounded-full lg:order-7 lg:block" />
        </div>
      </div>
      <TaskState
        v-else-if="!filteredOrders.length && !ordersApi.error.value"
        :kind="hasFilters ? 'search' : 'orders'"
        :title="t(hasFilters ? 'orders.noResults' : 'orders.empty')"
      >
        <Button v-if="hasFilters" variant="outline" @click="clearFilters">{{ t('ledgerHistory.clear') }}</Button>
        <Button v-else-if="canBrowse" @click="router.push('/catalog')">
          {{ t('customer.checkout.emptyCartBack') }}
        </Button>
      </TaskState>
      <template v-else-if="filteredOrders.length">
        <div class="grid gap-2 bg-muted/40 p-2 md:min-h-0 md:flex-1 md:overflow-y-auto lg:hidden content-start">
          <article v-for="o in filteredOrders" :key="o.id" data-critical class="order-tile relative">
            <RouterLink
              :to="'/orders/' + o.id"
              :data-row-order="o.id"
              @click="remember(o.id)"
              :class="['cancelled', 'shipped'].includes(o.status) ? 'bg-muted/30 text-muted-foreground' : ''"
              class="block p-3 space-y-1.5 active:bg-accent [overflow-wrap:anywhere]"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-[15px] leading-5 tabular-nums">
                  {{ o.order_no }}
                </strong>
                <Badge
                  v-change="historyStatus(o)"
                  :data-order-status="historyStatus(o)"
                  class="max-w-full whitespace-normal text-left leading-4"
                >
                  {{ statusText(o) }}
                </Badge>
              </div>
              <p class="text-xs text-muted-foreground">
                <strong class="block text-sm text-foreground">{{ orderCustomer(o).name || '—' }}</strong>
                {{ fmtDate(o.created_at) }}
                <span class="ml-2 inline-block font-mono text-xs">
                  {{ t('admin.accounts.subInnLabel') }} · {{ orderCustomer(o).inn || '—' }}
                </span>
              </p>
              <p v-if="orderCustomer(o).company" class="break-words text-xs text-muted-foreground">
                {{ orderCustomer(o).company }}
              </p>
              <p
                v-if="o.items?.[0]?.product?.model"
                class="flex flex-wrap items-center gap-x-2 rounded-lg bg-muted/50 px-2 py-1.5 text-xs"
              >
                <strong class="text-sm text-foreground">{{ o.items[0].product.model }}</strong>
                <span class="text-muted-foreground">
                  {{ shadeLabel(o.items[0].color_code, t) }} · L{{ o.items[0].stock_level }}
                </span>
                <span v-if="o.items.length > 1" class="ml-auto font-medium text-primary">
                  +{{ o.items.length - 1 }}
                </span>
              </p>
              <div class="flex flex-wrap gap-x-3 gap-y-1 justify-between text-sm tabular-nums">
                <span>
                  {{ new Set(o.items?.map((i) => i.product_id)).size }}
                  {{ t(catalogUnit(locale, new Set(o.items?.map((i) => i.product_id)).size, 'model')) }} ·
                  {{ (o.items ?? []).reduce((s, i) => s + Number(i.boxes), 0) }} {{ t('customer.catalog.box') }}
                </span>
                <strong>{{ fmtM2((o.items ?? []).reduce((sum, i) => sum + Number(i.m2_total ?? 0), 0)) }}</strong>
              </div>
              <div
                class="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm"
                :class="{ 'pr-12': chatTarget(o) && !canDraft(o) }"
              >
                <span class="text-primary inline-flex items-center min-h-11 font-medium">
                  {{ t('chat.viewOrder') }}
                  <ChevronRight class="size-4" />
                </span>
                <span v-if="showPrice" class="ml-auto text-right tabular-nums [overflow-wrap:anywhere]">
                  <small class="block text-muted-foreground">{{ t('workspace.estimate') }}</small>
                  <strong>{{ estimate(o) }}</strong>
                </span>
              </div>
            </RouterLink>
            <div v-if="canDraft(o)" class="px-3 pb-3" :class="{ 'pr-16': chatTarget(o) }">
              <Button class="w-full min-h-11" variant="outline" :disabled="drafting" @click="draft(o)">
                {{ archiveWord('again') }}
              </Button>
            </div>
            <RouterLink
              v-if="chatTarget(o)"
              :to="chatTarget(o)!"
              class="absolute bottom-3 right-2 grid size-11 place-items-center rounded-lg bg-primary/5 text-primary active:bg-primary/15"
            >
              <MessageCircle class="size-4" />
              <span class="sr-only">{{ chatTarget(o)?.query.order ? oc('consult') : t('chat.openChat') }}</span>
            </RouterLink>
          </article>
        </div>
        <div class="hidden min-h-0 flex-1 lg:flex [&>div]:min-h-0">
          <Table>
            <colgroup>
              <col style="width: 130px" />
              <col style="width: 130px" />
              <col style="width: 185px" />
              <col style="width: 70px" />
              <col style="width: 90px" />
              <col style="width: 115px" />
              <col v-if="showPrice" style="width: 115px" />
              <col style="width: 154px" />
            </colgroup>
            <TableHeader class="sticky top-0 z-10 bg-muted">
              <TableRow>
                <TableHead>{{ t('orders.colNo') }}</TableHead>
                <TableHead>{{ t('orders.colDate') }}</TableHead>
                <TableHead>{{ t('customer.orderHistory.subAccount') }}</TableHead>
                <TableHead>{{ t('orders.colItems') }}</TableHead>
                <TableHead>{{ t('orders.colM2') }}</TableHead>
                <TableHead>{{ t('orders.colStatus') }}</TableHead>
                <TableHead v-if="showPrice" class="text-right">{{ t('workspace.estimate') }}</TableHead>
                <TableHead class="text-right">{{ t('orders.colAction') }}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow
                v-for="o in filteredOrders"
                :key="o.id"
                data-critical
                class="order-row"
                @click="openRow($event, o.id)"
                :class="['cancelled', 'shipped'].includes(o.status) ? 'bg-muted/30 text-muted-foreground' : ''"
              >
                <TableCell class="text-sm font-semibold tabular-nums">
                  <span>{{ o.order_no }}</span>
                </TableCell>
                <TableCell class="text-xs text-muted-foreground">{{ fmtDate(o.created_at) }}</TableCell>
                <TableCell>
                  <div class="max-w-xs whitespace-normal text-xs [overflow-wrap:anywhere]">
                    <strong>{{ orderCustomer(o).name || '—' }}</strong>
                    <span class="ml-2 inline-block font-mono text-xs text-muted-foreground">
                      {{ t('admin.accounts.subInnLabel') }} · {{ orderCustomer(o).inn || '—' }}
                    </span>
                    <p v-if="orderCustomer(o).company" class="mt-0.5 text-muted-foreground">
                      {{ orderCustomer(o).company }}
                    </p>
                  </div>
                </TableCell>
                <TableCell>{{ o.items?.length ?? 0 }}</TableCell>
                <TableCell>
                  {{ fmtM2((o.items ?? []).reduce((s, i) => s + Number(i.m2_total ?? 0), 0)) }}
                </TableCell>
                <TableCell>
                  <Badge v-change="historyStatus(o)" :data-order-status="historyStatus(o)">
                    {{ statusText(o) }}
                  </Badge>
                </TableCell>
                <TableCell v-if="showPrice" class="text-right font-semibold tabular-nums whitespace-normal">
                  {{ estimate(o) }}
                </TableCell>
                <TableCell class="text-right">
                  <div class="flex items-center justify-end gap-1">
                    <button
                      v-if="canDraft(o)"
                      type="button"
                      class="whitespace-normal rounded-lg bg-primary/5 text-xs text-primary hover:bg-primary/10 px-2 py-2"
                      :disabled="drafting"
                      @click.stop="draft(o)"
                    >
                      {{ archiveWord('again') }}
                    </button>
                    <Button
                      size="sm"
                      variant="ghost"
                      :aria-label="t('chat.viewOrder') + ' ' + o.order_no"
                      :data-row-order="o.id"
                      @click="viewOrder(o.id)"
                    >
                      <ChevronRight class="size-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </template>
      <Button
        v-if="ordersApi.hasMore.value"
        class="m-2 shrink-0 self-center"
        :disabled="ordersApi.loading.value || exporting"
        variant="outline"
        @click="refresh(true)"
      >
        <Loader2 v-if="ordersApi.loading.value" class="mr-2 size-4 animate-spin" />
        {{ oc('more') }}
      </Button>
    </Card>
  </div>
</template>

<style scoped>
.order-tools {
  max-height: min(54dvh, 26rem);
  overflow-y: auto;
}
.tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  height: 2.5rem;
  min-width: 2.5rem;
  padding: 0 0.75rem;
  border: 1px solid hsl(var(--border));
  border-radius: 10px;
  font-weight: 600;
  font-size: 0.875rem;
}
@media (min-width: 640px) {
  .filters summary[data-buyer='true'] {
    width: auto;
    padding-inline: 0.75rem;
  }
}
.filters summary::-webkit-details-marker {
  display: none;
}
.filters[open] summary,
.tool:hover {
  color: hsl(var(--primary));
  background: hsl(var(--primary) / 0.08);
}
.rails {
  position: relative;
  mask-image: linear-gradient(
    to right,
    transparent,
    black var(--fade-start, 0px),
    black calc(100% - var(--fade-end, 0px)),
    transparent
  );
  display: flex;
  align-items: center;
  gap: 4px;
  flex-basis: 100%;
  min-width: 0;
  overflow-x: auto;
  white-space: nowrap;
  scrollbar-width: none;
}
.rails::-webkit-scrollbar {
  display: none;
}
.rails > * {
  flex-shrink: 0;
}
.lanes {
  gap: 0.5rem;
}
.lanes button[aria-pressed='false'] .count {
  background: hsl(var(--card));
  color: hsl(var(--primary));
  font-weight: 600;
}
.states {
  border-bottom: 1px solid hsl(var(--border));
}
.states button {
  border-radius: 0;
  color: hsl(var(--muted-foreground));
  border: none;
}
.states button[aria-pressed='true'] {
  color: hsl(var(--primary));
  background: hsl(var(--primary) / 0.06);
}
.states::before {
  content: '';
  position: absolute;
  bottom: 0;
  left: 0;
  width: var(--choice-width);
  height: 2px;
  background: hsl(var(--primary));
  transform: translateX(var(--choice-x));
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .states::before {
    transition:
      transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1),
      width 200ms;
  }
}
.lanes button[aria-pressed] {
  display: flex;
  gap: 6px;
  align-items: center;
  font-weight: 500;
}
.count {
  border-radius: 6px;
  background: hsl(var(--muted));
  color: hsl(var(--muted-foreground));
  padding: 2px 6px;
  font-variant-numeric: tabular-nums;
}
[aria-pressed='true'] .count {
  background: hsl(var(--primary-foreground) / 0.2);
  color: inherit;
}
.order-row {
  cursor: pointer;
}
.order-row:hover,
.order-row:focus-within {
  background: hsl(var(--primary) / 0.06);
  box-shadow: inset 3px 0 hsl(var(--primary));
}
.order-tile {
  min-width: 0;
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  background: hsl(var(--card));
}
.order-tile > a:first-child {
  border-radius: inherit;
}
.order-tile:focus-within {
  border-color: hsl(var(--primary));
}
@media (max-width: 1279px) {
  .tool {
    padding: 0;
    width: 2.75rem;
    height: 2.75rem;
  }
  .order-tools {
    gap: 6px;
  }
}
@media (max-width: 767px) {
  .rails button {
    min-width: 44px;
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .filter-fields {
    animation: reveal 0.16s ease-out;
  }
  @keyframes reveal {
    from {
      opacity: 0;
      transform: translateY(-3px);
    }
  }
  .order-row,
  .lanes button,
  .tool {
    transition:
      background-color 0.16s,
      color 0.16s,
      box-shadow 0.16s;
  }
  .order-row:hover svg {
    transform: translateX(2px);
  }
}
</style>

<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import TableSkeleton from '@/components/ui/TableSkeleton.vue'
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import Select from '@/components/ui/Select.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useFulfillmentWords } from '@/lib/fulfillment'
import FulfillmentPanel from './FulfillmentPanel.vue'
import { useLedgerRefresh } from '@/lib/useLedgerRefresh'
import { useArchiveWords } from '@/lib/archiveWords'
import { archiveStats } from '@/lib/purchaseArchive'
const aw = useArchiveWords()
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import SalesTable from './SalesTable.vue'
import { readSalesGrid } from '@/lib/readSalesGrid'
import { postedPages, salesPages } from '@/lib/salesPages'
import SalesFilters from './SalesFilters.vue'
import InlineHistory from './InlineHistory.vue'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { orderMoney } from '@/lib/orderPricing'
import StatementDetail from './StatementDetail.vue'
import { ChevronDown, Search, SlidersHorizontal, Download, LoaderCircle } from 'lucide-vue-next'
import type { Result, Query, createStatementReader } from '@/lib/financeHistory'
const props = defineProps<{
  inline?: boolean
  reader?: ReturnType<typeof createStatementReader>
  account?: { id: number; name: string; currency: string; company?: string | null; tax_number?: string | null }
}>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const { appUser, account: identity } = useAuth()
const h = (key: string) => t('ledgerHistory.' + key)
const modes = props.account
  ? ['ledger', 'posted', 'receipts', 'open', 'statements']
  : ['orders', 'sales', 'returns', 'pending', 'void']
const mode = ref(props.inline ? 'posted' : modes[0]!)
const term = ref(''),
  start = ref(''),
  end = ref(''),
  customer = ref<number | undefined>(props.account?.id)
const page = ref(1),
  busy = ref(false),
  failed = ref(false)
// Grid pages are replaced atomically; avoid deep proxies for every item and invoice.
const result = props.inline ? shallowRef<Result>() : ref<Result>()
const accounts = ref<Result['accounts']>([])
const sources = computed(() => {
  const groups = new Map<string, typeof all>()
  const all = result.value?.rows ?? []
  for (const r of all) {
    if (r.kind !== 'sale' || !r.origin) continue
    const key = JSON.stringify([r.customer, r.origin])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(r)
  }
  return Array.from(groups, ([key, docs]) => ({
    key,
    docs,
    origin: docs[0]!.origin!,
    customer: docs[0]!.customer,
    stats: archiveStats(docs),
  })).filter((x) => x.docs.length > 1)
})
const pageStats = computed(() => archiveStats(result.value?.rows ?? []))
const summary = computed(() => result.value?.summary)
const mismatch = computed(() => result.value?.rows.some((r) => r.matched === false))
const money = (n?: number | null) => orderMoney(n, props.account?.currency ?? 'USD')
const filters = ref(false)
const compactLabels: Record<string, string> = {
  ledger: 'shortLedger',
  posted: 'shortPosted',
  receipts: 'shortReceipts',
  open: 'shortOpen',
  statements: 'shortStatements',
}
const top = ref<HTMLElement>()
const expanded = ref(new Set<number>())
function toggleStatement(event: Event, i: number) {
  if ((event.currentTarget as HTMLDetailsElement).open) expanded.value.add(i)
  else expanded.value.delete(i)
}
const filtering = ref(false)
let ticket = 0
let gridRead: AbortController | undefined
const combined = postedPages(
  (q, rule) => readSalesGrid(q, rule, gridRead?.signal),
  salesPages((q) => invokeCustomerService<Result>({ action: 'history', ...q })),
)
function readHistory(request: Query, id: number) {
  return props.inline
    ? combined(request, () => id === ticket)
    : invokeCustomerService<Result>({ action: props.account ? 'statement' : 'history', ...request })
}
function changeMode(value: string) {
  if (value === mode.value && !failed.value) return
  filters.value = false
  mode.value = value
  void load()
}
function query(n: number): Query {
  return {
    mode: mode.value,
    customer: customer.value,
    start: start.value || undefined,
    end: end.value || undefined,
    search: term.value.trim(),
    page: n,
  }
}
const applied = ref<Query>()
const dirty = computed(() => JSON.stringify(applied.value) !== JSON.stringify(query(page.value)))
const exporting = ref(false),
  exportFailed = ref(false)
async function download() {
  if (!props.account || !props.reader || !applied.value || dirty.value || exporting.value || !result.value?.rows.length)
    return
  const id = ticket
  const request = applied.value
  const account = props.account
  exporting.value = true
  exportFailed.value = false
  try {
    const rows = []
    let n = 1
    for (;;) {
      const data = await props.reader.read({ ...request, page: n })
      if (id !== ticket) return
      if (!data.rows.length && (data.more || n === 1)) throw Error()
      rows.push(...data.rows)
      if (!data.more) break
      n++
    }
    const { exportHistory } = await import('@/lib/exportHistory')
    if (id === ticket) await exportHistory(rows, account, request, t, () => id === ticket)
  } catch {
    if (id === ticket) exportFailed.value = true
  } finally {
    exporting.value = false
  }
}
async function load(n = 1) {
  if (closing) return
  filtering.value = false
  const id = ++ticket
  if (props.inline) {
    gridRead?.abort()
    gridRead = new AbortController()
  }
  const started = props.inline && n === 1 ? performance.now() : undefined
  page.value = n
  const request = query(n)
  top.value?.closest('.dialog-body, .history-scroll')?.scrollTo(0, 0)
  const ready = props.reader?.peek(request)
  busy.value = !ready
  hiddenHistory.value = false
  failed.value = exportFailed.value = false
  result.value = ready
  expanded.value.clear()
  try {
    const response =
      ready ?? (props.account && props.reader ? await props.reader.read(request) : await readHistory(request, id))
    if (id !== ticket) return
    if (!Array.isArray(response.rows)) throw Error()
    applied.value = request
    result.value = response
    if (started !== undefined && !document.hidden) {
      const received = performance.now()
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (ticket !== id || document.hidden) return
          try {
            const end = performance.now()
            performance.clearMeasures('tileport.sales.firstPage')
            performance.measure('tileport.sales.firstPage', {
              start: started,
              end,
              detail: { loadMs: received - started, renderMs: end - received, rows: response.rows.length },
            })
          } catch {
            /* Unsupported User Timing API */
          }
        }),
      )
    }
    accounts.value = response.accounts ?? []
    if (n === 1 && request.mode === 'ledger' && props.reader)
      void props.reader.read({ ...request, mode: 'statements' }).catch(() => {})
    if (response.more && props.reader) void props.reader.read({ ...request, page: n + 1 }).catch(() => {})
  } catch {
    if (id === ticket) failed.value = true
  } finally {
    if (id === ticket) busy.value = false
  }
}
function searchHistory() {
  filters.value = false
  props.reader?.clear()
  void load()
}
function period(range: 'week' | 'month' | 'previousMonth') {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date())
  const date = new Date(today + 'T00:00:00Z')
  end.value = today
  if (range === 'week') date.setUTCDate(date.getUTCDate() - 6)
  else {
    date.setUTCDate(1)
    if (range === 'previousMonth') {
      date.setUTCDate(0)
      end.value = date.toISOString().slice(0, 10)
      date.setUTCDate(1)
    }
  }
  start.value = date.toISOString().slice(0, 10)
  searchHistory()
}
function trace(origin: string, id: number) {
  customer.value = id
  term.value = origin
  mode.value = 'orders'
  start.value = end.value = ''
  void load()
}
function reset() {
  filters.value = false
  term.value = ''
  start.value = ''
  end.value = ''
  customer.value = props.account?.id
  void load()
}
watch(
  [
    () => appUser.value?.id,
    () => appUser.value?.account_id,
    () => appUser.value?.role,
    () => appUser.value?.staff_permissions,
    () => identity.value?.status,
    () => identity.value?.can_view_balance,
    () => identity.value?.can_view_prices,
  ],
  () => {
    if (props.inline) withdrawHistory()
    else emit('close')
  },
  { flush: 'sync' },
)
let closing = false
async function dismiss() {
  if (closing) return
  closing = true
  ticket++
  const panel = top.value?.closest<HTMLElement>('.dialog-content')
  if (props.account && panel?.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const exit = panel.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(18px) scale(.99)' },
      ],
      { duration: 150, easing: 'ease-in', fill: 'forwards' },
    )
    await exit.finished.catch(() => {})
  }
  emit('close')
}
useLedgerRefresh(async () => {
  if (!applied.value || busy.value || dirty.value || exporting.value || closing) return
  const id = ticket,
    request = applied.value
  try {
    const next = await readHistory(request, id)
    if (id !== ticket) return
    if (!Array.isArray(next.rows) || next.rows.some((r) => request.customer != null && r.customer !== request.customer))
      throw Error()
    props.reader?.clear()
    if (JSON.stringify(next.rows) !== JSON.stringify(result.value?.rows)) {
      filtering.value = false
      ticket++
      expanded.value.clear()
    }
    result.value = next
    accounts.value = next.accounts ?? []
  } catch {
    if (id === ticket) {
      result.value = undefined
      failed.value = true
      props.reader?.clear()
    }
  }
})
onMounted(() => load())
onBeforeUnmount(() => {
  gridRead?.abort()
  ticket++
})
const hiddenHistory = ref(false)
const fulfillmentWord = useFulfillmentWords()
function withdrawHistory() {
  gridRead?.abort()
  applied.value = undefined
  filtering.value = false
  hiddenHistory.value = true
  ticket++
  props.reader?.clear()
  result.value = undefined
  accounts.value = []
  expanded.value.clear()
  busy.value = false
  failed.value = true
}

onPageRefresh(
  async () => {
    await load(page.value)
    return !failed.value
  },
  { busy: () => busy.value || exporting.value, when: () => !!props.inline },
)
</script>
<template>
  <component
    :is="inline ? InlineHistory : Dialog"
    open
    mobile-fullscreen
    follow-keyboard
    :lightbox="!!account"
    size="xl"
    :title="account ? h('center') + ' · ' + account.name : h('archive')"
    :description="account ? undefined : h('hint')"
    focus-content
    :class="
      [
        account && 'finance-history-panel',
        '![--opacity:1] max-sm:[&>header]:py-3 max-sm:[&>.dialog-body]:p-3 max-sm:[&>footer]:py-2',
      ].join(' ')
    "
    @update:open="dismiss"
  >
    <div ref="top" class="text-sm tabular-nums" :class="inline ? 'flex flex-col min-h-0 flex-1 gap-2' : 'space-y-2.5'">
      <div v-if="!inline" :class="account && 'sticky -top-3 z-10 bg-card py-1 sm:-top-5'">
        <nav :class="account ? 'grid grid-cols-5 rounded-xl bg-muted p-1' : 'flex flex-wrap gap-1'">
          <button
            v-for="m in modes"
            :key="m"
            :aria-pressed="mode === m"
            :aria-label="h(m)"
            :title="h(m)"
            class="min-h-11 min-w-0 rounded-lg px-0.5 text-xs font-medium [overflow-wrap:anywhere] aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:px-2 sm:text-sm"
            @click="changeMode(m)"
          >
            <span v-if="account" class="sm:hidden">{{ h(compactLabels[m]!) }}</span>
            <span :class="{ 'hidden sm:inline': account }">{{ h(m) }}</span>
          </button>
        </nav>
      </div>
      <details v-if="summary && mode !== 'statements'" class="group rounded-xl bg-primary/5 px-3">
        <summary
          class="flex cursor-pointer list-none items-center justify-between gap-1 py-2 [&::-webkit-details-marker]:hidden"
        >
          <span class="text-xs text-muted-foreground">
            {{ h('balance') }}
            <span class="block">{{ summary.asOf }}</span>
          </span>
          <strong
            class="ml-auto text-right text-base sm:text-lg [overflow-wrap:anywhere]"
            :class="summary.balance < 0 ? 'text-destructive' : 'text-primary'"
          >
            {{ money(summary.balance) }}
          </strong>
          <ChevronDown class="size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div class="space-y-1 border-t py-2 text-xs sm:text-sm">
          <div
            v-for="f in ['opening', 'sales', 'received'] as const"
            :key="f"
            class="flex flex-wrap justify-between gap-x-1"
          >
            <span>
              {{ h({ opening: 'last', sales: 'net', received: 'incoming' }[f]) }}
              {{ f === 'opening' ? summary.cutoff : '' }}
            </span>
            <strong class="ml-auto">{{ money(summary[f]) }}</strong>
          </div>
          <p class="text-xs text-muted-foreground">{{ h('scope') }}</p>
        </div>
      </details>
      <SalesFilters
        v-if="inline"
        v-model:term="term"
        v-model:start="start"
        v-model:end="end"
        :busy="busy"
        :dirty="!!applied && dirty"
        @refresh="load(page)"
        @search="searchHistory"
        @period="period"
      />
      <form v-else class="space-y-2" @submit.prevent="searchHistory">
        <Select
          v-if="!account"
          :model-value="customer ?? ''"
          class="w-full px-2"
          :aria-label="h('all')"
          :options="[
            { value: '', label: h('all') },
            ...accounts.map((a) => ({ value: a.id, label: a.name + ' · #' + a.id })),
          ]"
          @update:model-value="
            (value) => {
              customer = typeof value === 'number' ? value : undefined
              load()
            }
          "
        />
        <div class="flex gap-2">
          <input
            v-model="term"
            type="search"
            maxlength="80"
            :placeholder="mode === 'statements' ? h('docNo') : h('query')"
            :aria-label="h('query')"
            class="field-control h-11 min-w-0 flex-1 px-2 text-base sm:text-sm"
          />
          <Button
            type="button"
            :variant="filters || start || end ? 'default' : 'outline'"
            class="size-11 shrink-0 p-0"
            :aria-expanded="filters"
            :aria-label="h('filters')"
            @click="filters = !filters"
          >
            <SlidersHorizontal class="size-4" />
          </Button>
          <Button type="submit" :disabled="busy" class="size-11 shrink-0 p-0" :aria-label="t('common.search')">
            <Search class="size-4" />
          </Button>
          <Button
            v-if="account && reader"
            type="button"
            variant="outline"
            class="size-11 shrink-0 p-0 sm:w-auto sm:px-3"
            :aria-label="t('funds.export')"
            :title="t('funds.export')"
            :disabled="busy || exporting || dirty || !result?.rows.length"
            @click="download"
          >
            <LoaderCircle v-if="exporting" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span class="hidden sm:inline">{{ t('funds.export') }}</span>
          </Button>
        </div>
        <button
          v-if="account && !filters && (start || end)"
          type="button"
          class="flex min-h-10 w-full items-center justify-between rounded-lg bg-primary/5 px-3 text-xs text-primary"
          @click="filters = true"
        >
          <span>{{ start || '…' }} – {{ end || '…' }}</span>
          {{ h('filters') }}
        </button>
        <div v-show="filters" class="grid grid-cols-2 gap-2" :class="{ 'sm:col-span-2': inline }">
          <div v-if="account" class="col-span-2 grid grid-cols-3 gap-1">
            <Button
              v-for="range in ['week', 'month', 'previousMonth'] as const"
              :key="range"
              type="button"
              variant="outline"
              class="min-h-11 h-auto px-1 text-xs whitespace-normal"
              @click="period(range)"
            >
              {{ h(range) }}
            </Button>
          </div>
          <label class="min-w-0 text-xs">
            {{ h('start') }}
            <input
              v-model="start"
              type="date"
              :max="end || undefined"
              class="field-control block h-11 w-full min-w-0 px-1 text-base sm:text-sm"
            />
          </label>
          <label class="min-w-0 text-xs">
            {{ h('end') }}
            <input
              v-model="end"
              type="date"
              :min="start || undefined"
              class="field-control block h-11 w-full min-w-0 px-1 text-base sm:text-sm"
            />
          </label>
          <Button type="button" variant="outline" @click="reset">{{ h('clear') }}</Button>
          <Button type="submit" :disabled="busy">{{ t('common.search') }}</Button>
        </div>
      </form>
      <PagePullPanel v-if="inline" :target="top" class="-mb-2" />
      <p v-if="exportFailed" role="alert" class="text-destructive">{{ t('funds.exportFailed') }}</p>
      <TableSkeleton v-if="busy && inline" tall-rows class="min-h-24 flex-1 rounded-lg border" />
      <div v-loading-surface v-else-if="busy" role="status" class="space-y-2">
        <span class="sr-only">{{ t('common.loading') }}</span>
        <div v-for="i in 5" :key="i" class="grid grid-cols-2 gap-3 rounded-xl border p-3" aria-hidden="true">
          <div class="h-4 rounded bg-muted loading-placeholder" />
          <div class="ml-auto h-4 w-2/3 rounded bg-muted loading-placeholder" />
          <div class="h-3 w-3/4 rounded bg-muted loading-placeholder" />
          <div class="ml-auto h-3 w-1/2 rounded bg-muted loading-placeholder" />
        </div>
      </div>
      <p v-else-if="failed" role="alert" class="text-destructive">
        {{ hiddenHistory ? fulfillmentWord('hidden') : h('failed') }}
      </p>
      <template v-else-if="result">
        <p v-if="mismatch" role="alert" class="text-destructive">{{ h('check') }}</p>
        <p v-if="!result.rows.length" class="p-4 text-center text-muted-foreground">
          {{ t('externalCustomers.noResults') }}
        </p>
        <section
          v-if="!inline && !account && (pageStats.sales || pageStats.returns)"
          class="rounded-xl bg-muted/60 p-3 text-xs"
        >
          <div class="grid grid-cols-2 gap-2">
            <div>
              {{ aw('sale') }} · {{ pageStats.sales }}
              <b class="block text-base text-primary">{{ pageStats.boxes }} {{ t('customer.catalog.box') }}</b>
            </div>
            <div>
              {{ aw('returns') }} · {{ pageStats.returns }}
              <b class="block text-base">{{ pageStats.returned }} {{ t('customer.catalog.box') }}</b>
            </div>
          </div>
          <p class="text-muted-foreground">{{ aw('note') }}</p>
          <p v-if="pageStats.partial">{{ t('desk.partial') }}</p>
          <div v-for="group in sources" :key="group.key" class="mt-2 border-t pt-2">
            <button type="button" class="text-primary font-semibold" @click="trace(group.origin, group.customer)">
              {{ group.origin }} ↗
            </button>
            <span class="ml-2">
              {{ aw('sale') }} × {{ group.docs.length }} · {{ group.stats.boxes }} {{ t('customer.catalog.box') }}
            </span>
            <p class="mt-1 text-muted-foreground">{{ group.docs.map((r) => r.doc).join(' · ') }}</p>
          </div>
        </section>
        <SalesTable
          v-if="inline && applied && result.rows.length"
          :multiple="page > 1 || result.more"
          :request="applied"
          @filtering="filtering = $event"
          :key="ticket"
          :rows="result.rows"
          @unavailable="withdrawHistory"
        />
        <template v-else-if="!inline">
          <details
            v-for="(r, i) in result.rows"
            :key="ticket + '-' + i"
            @toggle="toggleStatement($event, i)"
            class="group rounded-xl border open:border-primary/40 open:bg-primary/5 [overflow-wrap:anywhere]"
          >
            <summary class="cursor-pointer list-none p-3 [&::-webkit-details-marker]:hidden">
              <div class="flex flex-wrap items-center gap-1.5">
                <ChevronDown class="size-4 text-muted-foreground group-open:rotate-180" />
                <strong>{{ r.doc }}</strong>
                <span v-if="!inline && r.kind !== 'statement'" class="rounded-md bg-muted px-1.5 py-0.5 text-xs">
                  {{ h(r.kind) }}
                </span>
                <span v-if="r.unsettled" class="text-amber-700">{{ h('open') }}</span>
              </div>
              <div class="mt-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
                <span>
                  {{ r.day }}
                  <template v-if="!account">· {{ r.name }}</template>
                  <template v-if="r.boxes != null">
                    · {{ r.boxes }} {{ t('orders.colBoxes') }} · {{ r.sqm }} m²
                  </template>
                </span>
                <strong v-if="account && r.amount != null" class="ml-auto text-right text-sm text-foreground">
                  {{ r.kind === 'statement' ? h('closing') : '' }} {{ money(r.amount) }}
                </strong>
                <strong v-else-if="r.usd != null" class="ml-auto text-right text-sm text-foreground">
                  {{ ['pending', 'void', 'converted'].includes(r.kind) ? h('estimate') : '' }}
                  {{ orderMoney(r.usd, 'USD') }}
                </strong>
              </div>
              <p v-if="r.running != null && r.matched" class="text-right text-xs">
                {{ h('running') }} · {{ money(r.running) }}
              </p>
            </summary>
            <div v-if="expanded.has(i)" class="space-y-2 border-t bg-muted/20 p-3">
              <button
                v-if="!inline && !account && r.origin"
                type="button"
                class="text-primary underline min-h-10"
                @click="trace(r.origin, r.customer)"
              >
                {{ aw('source') }} · {{ r.origin }} ↗
              </button>
              <p v-if="r.plate">{{ t('workspace.plate') }} · {{ r.plate }}</p>
              <template v-if="Array.isArray(r.lines)">
                <div
                  v-for="(l, j) in r.lines"
                  :key="j"
                  class="flex flex-wrap justify-between gap-1 border-b pb-2 last:border-0"
                >
                  <div>
                    <strong>{{ l.model }}</strong>
                    ·
                    {{
                      [l.grade && gradeLabel(l.grade), l.color && shadeLabel(l.color, t), l.spec]
                        .filter(Boolean)
                        .join(' · ')
                    }}
                    <p v-if="l.boxes != null" class="text-xs text-muted-foreground">
                      {{ l.boxes }} {{ t('orders.colBoxes') }} · {{ l.sqm }} m²
                    </p>
                  </div>
                  <div v-if="l.usd != null" class="ml-auto text-right">
                    {{ orderMoney(l.usd, 'USD') }}
                    <p v-if="l.price != null" class="text-xs">{{ orderMoney(l.price, 'USD', 2) }} / m²</p>
                    <p v-if="l.rate" class="text-xs">{{ t('pricing.salesRate') }} · {{ l.rate }}</p>
                  </div>
                </div>
              </template>
              <StatementDetail
                v-else-if="r.lines && account && r.kind === 'statement' && expanded.has(i)"
                :customer="account.id"
                :statement="r.lines"
                :name="account.name"
                :company="account.company"
                :tax-number="account.tax_number"
                :doc="r.doc"
                :end="r.day"
                :closing="r.amount"
                :currency="account.currency"
              />
              <p v-else-if="r.kind !== 'statement'">
                {{ r.day }}
                <span v-if="!inline && r.kind !== 'statement'" class="rounded-md bg-muted px-1.5 py-0.5 text-xs">
                  {{ h(r.kind) }}
                </span>
                · {{ r.doc }}
                <strong v-if="r.amount != null">{{ money(r.amount) }}</strong>
              </p>
              <FulfillmentPanel
                @unavailable="withdrawHistory"
                :source="r"
                v-if="r.kind === 'sale' || r.kind === 'return'"
                :finance="!!account"
                :customer="r.customer"
                :doc="r.doc"
              />
            </div>
          </details>
        </template>
      </template>
    </div>
    <template v-if="!filtering && (page > 1 || result?.more)" #footer>
      <div class="flex items-center justify-center gap-4">
        <Button variant="outline" :disabled="busy || page === 1 || dirty" @click="load(page - 1)">
          {{ t('externalCustomers.previous') }}
        </Button>
        <span>{{ page }}</span>
        <Button variant="outline" :disabled="busy || !result?.more || dirty" @click="load(page + 1)">
          {{ t('externalCustomers.next') }}
        </Button>
      </div>
    </template>
  </component>
</template>

<style>
@media (max-width: 639px), (max-width: 1023px) and (pointer: coarse) {
  /* Transparent borders inset both normal flow and the absolute close control. */
  .dialog-content.dialog-fullscreen-content.finance-history-panel {
    box-sizing: border-box;
    border: solid transparent;
    border-width: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
    background-clip: border-box;
  }
  .finance-history-panel > header {
    min-height: 60px;
  }
  .finance-history-panel > button {
    touch-action: manipulation;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .dialog-content.finance-history-panel[data-state='open'] {
    animation: finance-history-enter 240ms cubic-bezier(0.2, 0.8, 0.25, 1);
  }
  @keyframes finance-history-enter {
    from {
      opacity: 0;
      transform: translateY(24px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
}
</style>

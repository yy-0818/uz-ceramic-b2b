<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import Differences from './Differences.vue'
import { useDiffLabels } from '@/lib/diffLabels'
import { createStatementReader, ledgerQuery } from '@/lib/financeHistory'
import { useRoute } from 'vue-router'
import ReviewPage from './ReviewPage.vue'
import { useReviewLabels } from '@/lib/reviewLabels'
import LedgerHistory from '@/components/LedgerHistory.vue'
import Select from '@/components/ui/Select.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import DataLoading from '@/components/ui/DataLoading.vue'

import { computed, nextTick, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ChevronDown, Download, RefreshCw, Wallet } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { pageRead } from '@/lib/pageCache'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { orderMoney } from '@/lib/orderPricing'

interface Row {
  id: number
  category: string
  name: string
  company: string | null
  tax_number: string | null
  level: number
  currency: 'USD' | 'UZS'
  balance: number | null
  as_of: string | null
  last_ship: string | null
  active: boolean
}
const { t } = useI18n()
const { appUser, account: identity } = useAuth()
const canReconcile = computed(
  () => !identity.value?.parent_id || (identity.value.can_view_prices && identity.value.can_view_balance),
)
const route = useRoute()
const compare = ref(false)
const labels = useDiffLabels()
const privileged = computed(() => appUser.value?.role === 'admin' && appUser.value.is_super_admin === true)
const l = useReviewLabels()
const rows = ref<Row[]>([])
const reviewing = ref<Row>()
const inbox = ref(false)
watch([rows, () => route.query.review], () => {
  const hit = rows.value.find((r) => r.active && r.id === Number(route.query.review))
  if (hit && canReconcile.value && !reviewing.value && !inbox.value) {
    inbox.value = true
    reviewing.value = hit
  }
})
const selectedHistory = ref<Row>()
const busy = ref(false)
const failed = ref(false)
const search = ref('')
const currency = ref('')
const state = ref('')
const page = ref(1)
const size = 20
const desktop = useMediaQuery('(min-width: 768px)')
function balanceColor(value: Row['balance']) {
  return !value ? 'text-muted-foreground' : value < 0 ? 'text-destructive' : 'text-primary'
}
const reader = createStatementReader()
function warm(r: Row) {
  if (r.active && canReconcile.value) void reader.read(ledgerQuery(r.id)).catch(() => {})
}
let revision = 0
async function load(force = false) {
  if (busy.value || !appUser.value) return
  reader.clear()
  const ticket = ++revision
  busy.value = true
  try {
    const result = await pageRead(
      ['balances', appUser.value.id, appUser.value.account_id, appUser.value.role].join(':'),
      60000,
      async () => {
        const value = await invokeCustomerService<{ rows: Row[] }>({ action: 'balances' })
        if (!Array.isArray(value.rows)) throw Error('Missing balances')
        return value
      },
      force,
    )
    if (ticket !== revision) return
    if (
      reviewing.value &&
      !result.rows.some((r) => r.id === reviewing.value?.id && r.active && r.currency === reviewing.value?.currency)
    ) {
      reviewing.value = undefined
      selectedHistory.value = undefined
    }
    rows.value = result.rows
      .slice()
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
    failed.value = false
  } catch {
    if (ticket === revision) failed.value = true
  } finally {
    if (ticket === revision) busy.value = false
  }
}
watch(
  () =>
    [
      appUser.value?.id,
      appUser.value?.account_id,
      appUser.value?.role,
      appUser.value?.is_super_admin,
      appUser.value?.staff_permissions,
      identity.value?.id,
      identity.value?.status,
      identity.value?.parent_id,
      identity.value?.can_view_balance,
      identity.value?.can_view_prices,
    ].join('/'),
  () => {
    reviewing.value = undefined
    selectedHistory.value = undefined
    reader.clear()
    revision++
    busy.value = false
    rows.value = []
    search.value = currency.value = state.value = ''
    void load()
  },
  { immediate: true, flush: 'sync' },
)
let timer: number
onMounted(() => {
  timer = window.setInterval(() => {
    if (!document.hidden) void load()
  }, 300000)
})
onBeforeUnmount(() => {
  revision++
  window.clearInterval(timer)
})
function companyName(row: Row) {
  return row.level === 2 ? '' : row.company?.trim() || ''
}
function kind(value: number | null) {
  return value === null ? 'missing' : value > 0 ? 'deposit' : value < 0 ? 'debt' : 'zero'
}
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  const matches = rows.value.filter(
    (r) =>
      (!currency.value || r.currency === currency.value) &&
      (!state.value || kind(r.balance) === state.value) &&
      (!q || [r.category, r.name, companyName(r), r.tax_number ?? ''].some((s) => s.toLowerCase().includes(q))),
  )
  // Debt balances are negative, so the lowest balance represents the largest debt.
  if (state.value === 'debt') matches.sort((a, b) => (a.balance ?? 0) - (b.balance ?? 0))
  return matches
})
const summaries = computed(() =>
  ['UZS', 'USD'].flatMap((code) => {
    const items = filtered.value.filter((r) => r.currency === code)
    if (!items.length) return []
    let deposit = 0,
      debt = 0,
      missing = 0
    for (const r of items) {
      if (r.balance === null) {
        missing++
        continue
      }
      const cents = Math.round(r.balance * 100)
      if (cents > 0) deposit += cents
      else debt += cents
    }
    return [{ code, deposit: deposit / 100, debt: debt / 100, missing, count: items.length }]
  }),
)
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / size)))
watch([search, currency, state], () => {
  page.value = 1
})
watch(pages, (n) => {
  page.value = Math.min(n, page.value)
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const list = ref<HTMLElement>()
const details = ref<HTMLElement>()
watch([page, search, currency, state], () => {
  if (details.value) details.value.scrollTop = 0
})
function turn(step: number) {
  page.value += step
  if (!desktop.value) list.value?.scrollIntoView({ block: 'start' })
}
const exporting = ref(false)
const exportFailed = ref(false)
async function exportBalances() {
  if (busy.value || failed.value || exporting.value || !filtered.value.length) return
  exporting.value = true
  exportFailed.value = false
  try {
    const header = (...keys: string[]) =>
      keys.map((key) => ({
        value: key === 'ID' ? key : t(key.includes('.') ? key : 'funds.' + key),
        fontWeight: 'bold' as const,
        backgroundColor: '#075B49',
        color: '#FFFFFF',
      }))
    const money = (value: number | null) => (value === null ? null : { value, format: '#,##0.00;[Red]-#,##0.00;0.00' })
    const columns = (...widths: number[]) => widths.map((width) => ({ width }))
    const details = {
      sheet: t('funds.all'),
      stickyRowsCount: 1,
      columns: columns(12, 28, 36, 26, 15, 24, 24, 50, 21, 24, 20),
      data: [
        header(
          'ID',
          'customer',
          'account',
          'accountType',
          'currency',
          'balance',
          'status',
          'company',
          'admin.accounts.subInnLabel',
          'ship',
          'asOf',
        ),
        ...filtered.value.map((r) => [
          String(r.id),
          r.category,
          r.name,
          t('funds.level' + r.level),
          r.currency,
          money(r.balance),
          t('funds.' + kind(r.balance)),
          companyName(r),
          r.tax_number,
          r.last_ship ?? null,
          r.as_of,
        ]),
      ],
    }
    const summary = {
      sheet: t('funds.summary'),
      columns: columns(16, 24, 25, 25, 32),
      data: [
        header('currency', 'accounts', 'deposit', 'debt', 'missing'),
        ...summaries.value.map((r) => [r.code, r.count, money(r.deposit), money(r.debt), r.missing]),
        [],
        [t('funds.note')],
      ],
    }
    const { default: writeExcel } = await import('write-excel-file/browser')
    await writeExcel([details, summary]).toFile(
      'TilePort-' + details.sheet + '-' + new Date().toISOString().slice(0, 10) + '.xlsx',
    )
  } catch {
    exportFailed.value = true
  } finally {
    exporting.value = false
  }
}

const differences = ref<InstanceType<typeof Differences>>()
const pullEnabled = onPageRefresh(
  async () => {
    await load(true)
    if (failed.value) return false
    // The comparison panel reads its own data when the new rows arrive.
    await nextTick()
    return differences.value?.settled() ?? true
  },
  { busy: () => busy.value || !!differences.value?.loading, when: () => !selectedHistory.value && !reviewing.value },
)
</script>
<template>
  <section class="space-y-3 min-w-0 tabular-nums md:flex md:flex-col md:flex-1 md:min-h-0">
    <LedgerHistory
      v-if="selectedHistory"
      :reader="reader"
      :account="selectedHistory"
      @close="selectedHistory = undefined"
    />
    <ReviewPage
      v-if="reviewing"
      :account="reviewing"
      :inbox="inbox && Number(route.query.review) === reviewing.id"
      :doc="String(route.query.doc || '').slice(0, 80)"
      @back="reviewing = undefined"
      @details="selectedHistory = reviewing"
    />
    <nav v-if="privileged && !reviewing" class="inline-flex self-start rounded-xl border bg-card p-1 text-sm">
      <button
        v-for="v in [false, true]"
        :key="Number(v)"
        :aria-pressed="compare === v"
        class="rounded-lg px-4 min-h-10 font-medium transition-colors"
        :class="compare === v ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'"
        @click="compare = v"
      >
        {{ v ? labels('title') : t('funds.title') }}
      </button>
    </nav>
    <Differences
      ref="differences"
      v-if="privileged && compare && !reviewing"
      :rows="rows"
      :busy="busy"
      :failed="failed"
      @refresh="load(true)"
      @details="selectedHistory = rows.find((r) => r.id === $event)"
    />
    <div v-show="!reviewing && !(privileged && compare)" class="contents">
      <p v-if="failed" role="alert" class="text-destructive text-sm">{{ t('funds.failed') }}</p>
      <p v-if="exportFailed" role="alert" class="text-destructive text-sm">{{ t('funds.exportFailed') }}</p>
      <div ref="list" class="glass scroll-mt-28 funds-panel shrink-0">
        <div
          class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 p-2 md:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] sm:px-3"
          :class="{ 'max-md:grid-cols-[minmax(0,1fr)_auto_auto]': !pullEnabled }"
        >
          <Input
            v-model="search"
            type="search"
            :placeholder="t('funds.search')"
            :aria-label="t('funds.search')"
            class="h-11 md:h-9"
          />

          <Button
            v-if="!pullEnabled"
            variant="outline"
            size="sm"
            class="size-11 p-0 md:col-start-4 md:row-start-1 md:h-9 md:w-auto md:px-3"
            :aria-label="t('common.refresh')"
            :disabled="busy"
            @click="load(true)"
          >
            <RefreshCw class="size-4 sm:mr-2" :class="{ 'animate-spin': busy }" />
            <span class="hidden sm:inline">{{ t('common.refresh') }}</span>
          </Button>
          <div class="col-span-full grid grid-cols-2 gap-2 md:contents">
            <Select
              v-model="currency"
              class="h-11 px-2 md:h-9 md:px-3"
              :aria-label="t('funds.currencies')"
              :options="['', 'UZS', 'USD'].map((value) => ({ value, label: value || t('funds.currencies') }))"
            />
            <Select
              v-model="state"
              class="h-11 px-2 md:h-9 md:px-3"
              :aria-label="t('funds.states')"
              :options="
                ['', 'deposit', 'debt', 'zero', 'missing'].map((value) => ({
                  value,
                  label: t('funds.' + (value || 'states')),
                }))
              "
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            class="size-11 p-0 max-md:col-start-[-2] max-md:row-start-1 md:h-9 md:w-auto md:px-3"
            :aria-label="t('funds.export')"
            :title="t('funds.export')"
            :disabled="busy || failed || exporting || !filtered.length"
            @click="exportBalances"
          >
            <Download class="size-4 sm:mr-2" />
            <span class="hidden sm:inline">{{ exporting ? t('common.loading') : t('funds.export') }}</span>
          </Button>
        </div>

        <div v-if="!desktop && busy && !rows.length" class="border-t bg-muted/30" aria-hidden="true">
          <div
            v-for="i in currency ? 1 : 2"
            :key="i"
            class="funds-currency grid min-w-0 items-center gap-x-3 px-3 py-2"
          >
            <div class="space-y-2">
              <Skeleton class="h-4 w-4/5" />
              <Skeleton class="h-3 w-2/3" />
            </div>
            <div class="funds-values grid gap-x-3 gap-y-1">
              <div v-for="j in 2" :key="j" class="flex h-5 items-center justify-between">
                <Skeleton class="h-3 w-1/5" />
                <Skeleton class="h-4 w-1/2" />
              </div>
            </div>
          </div>
          <p class="px-3 pb-2 text-xs text-muted-foreground">{{ t('funds.note') }}</p>
        </div>
        <div v-else-if="summaries.length" class="border-t bg-muted/30">
          <div class="funds-summary grid tabular-nums">
            <article
              v-for="s in summaries"
              :key="s.code"
              class="funds-currency grid min-w-0 items-center gap-x-3 gap-y-1 px-3 py-2"
            >
              <div>
                <h2 class="flex items-center gap-1.5 text-sm font-semibold">
                  <Wallet class="size-4 text-primary" />
                  {{ s.code }}
                </h2>
                <p class="text-xs text-muted-foreground">{{ t('funds.count', { n: s.count }) }}</p>
              </div>
              <dl class="funds-values grid min-w-0 gap-x-3 gap-y-1">
                <div
                  v-for="key in ['deposit', 'debt'] as const"
                  :key="key"
                  class="flex min-w-0 items-baseline justify-between gap-x-2"
                >
                  <dt class="text-xs text-muted-foreground">{{ t('funds.' + key) }}</dt>
                  <dd
                    class="text-right text-sm font-semibold [overflow-wrap:anywhere]"
                    :class="s[key] < 0 ? 'text-destructive' : s[key] > 0 ? 'text-primary' : 'text-muted-foreground'"
                  >
                    {{ orderMoney(s[key], s.code).replace(' ' + s.code, '') }}
                  </dd>
                </div>
              </dl>
              <p v-if="s.missing" class="col-span-full text-xs">{{ t('funds.excluded', { n: s.missing }) }}</p>
            </article>
          </div>
          <p class="px-3 pb-2 text-xs text-muted-foreground">{{ t('funds.note') }}</p>
        </div>
      </div>
      <div class="glass funds-details md:flex md:flex-col md:min-h-32 md:flex-1 md:overflow-hidden">
        <div ref="details" class="rounded-t-[inherit] md:overflow-auto md:min-h-0 md:flex-1">
          <div
            v-if="!desktop && busy && !rows.length"
            role="status"
            :aria-label="t('common.loading')"
            class="divide-y px-3"
          >
            <div v-for="i in 4" :key="i">
              <div class="relative py-3">
                <Skeleton v-if="canReconcile" class="absolute right-0 top-1 h-11 w-16 rounded-xl" />
                <div class="flex h-7 items-center"><Skeleton class="h-4 w-2/5" /></div>
                <div class="mt-1 flex h-6 items-center justify-between">
                  <Skeleton class="h-3 w-1/5" />
                  <Skeleton class="h-4 w-1/3" />
                </div>
              </div>
              <Skeleton v-if="canReconcile" class="mb-2 h-11 rounded-lg" />
            </div>
          </div>
          <DataLoading v-else-if="busy && !rows.length" />
          <p v-else-if="!shown.length" class="py-10 text-center text-muted-foreground">
            {{ busy ? t('common.loading') : failed ? '—' : t('externalCustomers.noResults') }}
          </p>
          <ul v-else-if="!desktop" class="divide-y px-3 [overflow-wrap:anywhere]">
            <li v-for="r in shown" :key="r.id" class="relative">
              <Button
                v-if="r.active && canReconcile"
                variant="outline"
                size="sm"
                class="absolute right-0 top-1 h-11 w-16 px-1 text-xs text-primary"
                @pointerdown="warm(r)"
                @click="selectedHistory = r"
              >
                {{ t('funds.details') }}
              </Button>
              <details class="group" @toggle="($event.currentTarget as HTMLDetailsElement).open && warm(r)">
                <summary class="cursor-pointer list-none py-3 [&::-webkit-details-marker]:hidden">
                  <div class="flex min-h-7 items-center gap-2" :class="r.active && canReconcile && 'pr-[4.5rem]'">
                    <span class="min-w-0 flex-1 text-sm font-semibold">{{ r.name }}</span>
                    <span class="text-xs text-muted-foreground">#{{ r.id }}</span>
                    <ChevronDown
                      aria-hidden="true"
                      class="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
                    />
                  </div>
                  <div
                    class="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1"
                    :class="balanceColor(r.balance)"
                  >
                    <span class="text-xs">{{ t('funds.' + kind(r.balance)) }}</span>
                    <strong class="ml-auto text-right tabular-nums text-base font-semibold">
                      {{ orderMoney(r.balance, r.currency) }}
                    </strong>
                  </div>
                  <span v-if="!r.active" class="text-xs text-muted-foreground">{{ t('admin.accounts.inactive') }}</span>
                </summary>
                <div class="mb-3 rounded-xl bg-muted/50 p-3 text-xs">
                  <p class="mb-2 font-medium">{{ r.category }} · {{ t('funds.level' + r.level) }}</p>
                  <dl class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
                    <dt class="text-muted-foreground">{{ t('funds.company') }}</dt>
                    <dd class="text-right">{{ companyName(r) || '—' }}</dd>
                    <dt class="text-muted-foreground">{{ t('admin.accounts.subInnLabel') }}</dt>
                    <dd class="text-right">{{ r.tax_number || '—' }}</dd>
                    <dt class="text-muted-foreground">{{ t('funds.ship') }}</dt>
                    <dd class="text-right">{{ r.last_ship || '—' }}</dd>
                    <dt class="text-muted-foreground">{{ t('funds.asOf') }}</dt>
                    <dd class="text-right">{{ r.as_of || '—' }}</dd>
                  </dl>
                </div>
              </details>
              <button
                v-if="r.active && canReconcile"
                class="block w-full rounded-lg bg-accent mb-2 min-h-11 text-sm text-primary font-medium"
                @click="reviewing = r"
              >
                {{ l('title') }}
              </button>
            </li>
          </ul>
          <table
            v-else
            class="funds-table tabular-nums hidden md:table w-full text-left text-sm border-separate border-spacing-0"
          >
            <thead class="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
              <tr>
                <th scope="col">{{ t('funds.account') }}</th>
                <th scope="col" class="text-right">{{ t('funds.balance') }}</th>
                <th scope="col">{{ t('funds.status') }}</th>
                <th scope="col">{{ t('funds.company') }}</th>
                <th scope="col">{{ t('admin.accounts.subInnLabel') }}</th>
                <th scope="col">{{ t('funds.ship') }}</th>
                <th scope="col">{{ t('funds.asOf') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in shown" :key="r.id" class="hover:bg-muted/40">
                <th scope="row" class="font-semibold min-w-36 [overflow-wrap:anywhere]">
                  <span>{{ r.name }}</span>
                  <Button
                    v-if="r.active && canReconcile"
                    size="sm"
                    variant="outline"
                    class="ml-2"
                    @pointerdown="warm(r)"
                    @click="selectedHistory = r"
                  >
                    {{ t('funds.details') }}
                  </Button>
                  <Button v-if="r.active && canReconcile" class="ml-2" size="sm" @click="reviewing = r">
                    {{ l('title') }}
                  </Button>
                  <div class="mt-0.5 text-xs font-normal text-muted-foreground">
                    {{ r.category }} · {{ t('funds.level' + r.level) }} · #{{ r.id }}
                    <span v-if="!r.active">· {{ t('admin.accounts.inactive') }}</span>
                  </div>
                </th>
                <td class="text-right whitespace-nowrap font-semibold" :class="balanceColor(r.balance)">
                  {{ orderMoney(r.balance, r.currency) }}
                </td>
                <td class="text-xs text-muted-foreground">{{ t('funds.' + kind(r.balance)) }}</td>
                <td class="min-w-48 [overflow-wrap:anywhere]">{{ companyName(r) || '—' }}</td>
                <td class="whitespace-nowrap">{{ r.tax_number || '—' }}</td>
                <td class="whitespace-nowrap">{{ r.last_ship || '—' }}</td>
                <td class="whitespace-nowrap">{{ r.as_of || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <nav v-if="pages > 1" class="flex shrink-0 flex-wrap justify-center items-center gap-3 text-sm border-t py-2">
          <Button variant="outline" size="sm" :disabled="page === 1" @click="turn(-1)">
            {{ t('externalCustomers.previous') }}
          </Button>
          {{ page }} / {{ pages }}
          <Button variant="outline" size="sm" :disabled="page === pages" @click="turn(1)">
            {{ t('externalCustomers.next') }}
          </Button>
        </nav>
      </div>
    </div>
  </section>
</template>

<style scoped>
.funds-table :is(th, td) {
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid hsl(var(--border));
}
.funds-table thead th {
  white-space: nowrap;
  font-weight: 500;
}
.funds-table tbody tr:last-child > * {
  border-bottom: 0;
}
.funds-panel {
  container-type: inline-size;
}
.funds-currency {
  grid-template-columns: minmax(4rem, 24%) minmax(0, 1fr);
}
.funds-currency + .funds-currency {
  border-top-width: 1px;
}
@container (min-width: 31rem) {
  .funds-currency {
    grid-template-columns: minmax(5rem, 20%) minmax(0, 1fr);
  }
  .funds-values {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .funds-values > div {
    display: block;
    text-align: right;
  }
  .funds-values dd {
    font-size: 1rem;
  }
}
@container (min-width: 62rem) {
  .funds-summary {
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
  }
  .funds-currency + .funds-currency {
    border-top-width: 0;
    border-inline-start-width: 1px;
  }
}
</style>

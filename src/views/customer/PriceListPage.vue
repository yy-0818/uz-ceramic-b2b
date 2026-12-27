<script setup lang="ts">
import { PopoverRoot, PopoverTrigger, PopoverContent, PopoverPortal } from 'radix-vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useWords } from '@/components/finder/tools'
const fw = useWords()
import { useRoute } from 'vue-router'
import { allows } from '@/lib/staffPermissions'
const priceRoute = useRoute()

import Card from '@/components/ui/Card.vue'
import Dialog from '@/components/ui/Dialog.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import AccountPicker from '@/components/ui/AccountPicker.vue'
import Skeleton from '@/components/ui/Skeleton.vue'

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RefreshCw, ChartLine, ChevronDown } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { displayValue, type SalesRate } from '@/lib/orderPricing'
import { pageRead } from '@/lib/pageCache'
import { customerDirectory, invokeCustomerService, readCustomerDirectory } from '@/lib/customerDirectory'

interface PricePoint {
  from: string
  no?: string
  order?: string
  value: number
  invoice?: number
  cash?: number
}
interface Sheet {
  trends?: { code: string; points: PricePoint[] }[]
  id: number
  no: string
  grade: number
  country: string
  from: string
}
interface PriceList {
  historyUnavailable?: boolean
  salesRate?: SalesRate | null
  date: string
  accounts: {
    id: string
    category: string
    name: string
    level: number
    inn?: string | null
    company?: string | null
    sheets: Sheet[]
  }[]
  prices: { table: number; code: string; kind: string; value: number }[]
}
const { appUser, account: identity } = useAuth()
const { t, numberLocale } = useI18n()
const data = ref<PriceList>()
const accountId = ref('')
const sheetIndex = ref(0)
const busy = ref(false)
const failed = ref(false)
const account = computed(() => data.value?.accounts.find((a) => a.id === accountId.value))
const currency = ref<'USD' | 'UZS'>('USD')
const availableRate = computed(() => {
  const value = data.value?.salesRate
  return value && Number.isFinite(value.per_usd) && value.per_usd > 0 ? value : undefined
})
const rate = computed(() => (currency.value === 'UZS' ? availableRate.value : undefined))
watch(availableRate, (r) => {
  if (!r) currency.value = 'USD'
})
const sheet = computed(() => account.value?.sheets[sheetIndex.value])
// Older price responses lack identity fields. Only enrich accounts already authorized for prices.
const accountOptions = computed(() => {
  const directory = new Map(
    customerDirectory.value.filter((row) => row.status === 'active' && row.parent_id).map((row) => [row.id, row]),
  )
  return (
    data.value?.accounts.map((a) => {
      const row = directory.get(a.id)
      const inn = (a.inn === undefined ? row?.inn : a.inn)?.trim()
      return {
        value: a.id,
        label: a.name.trim() || a.category.trim(),
        inn: inn && !['-', '0', '无'].includes(inn) ? inn : null,
        company: a.level === 2 ? null : a.company === undefined ? row?.contract_company : a.company,
        search: [a.category, t('funds.level' + a.level)].join(' '),
      }
    }) ?? []
  )
})
const sheetOptions = computed(
  () =>
    account.value?.sheets.map((s, i) => ({
      value: i,
      label: [s.no, t('accountPricing.grade', { n: s.grade }), s.country].filter(Boolean).join(' · '),
    })) ?? [],
)
// 省略美元报价多余的尾零，保留厘位等有效报价，避免显示价与实际计价不符。
const money = computed(
  () => new Intl.NumberFormat(numberLocale.value, { minimumFractionDigits: 2, maximumFractionDigits: 4 }),
)
const rows = computed(() => {
  const result = new Map<string, Map<string, number>>()
  for (const row of data.value?.prices ?? []) {
    if (row.table !== sheet.value?.id) continue
    const values = result.get(row.code) ?? new Map<string, number>()
    values.set(row.kind, row.value)
    result.set(row.code, values)
  }
  return [...result].map(([code, values]) => {
    const base = values.get('标准'),
      total = values.get('原价')
    return {
      code,
      total: total ?? base,
      invoice: total != null ? base : undefined,
      cash: total != null && base != null ? Math.round((total - base) * 10000) / 10000 : undefined,
      processing: values.get('处理'),
      special: values.get('特价'),
    }
  })
})
const columns = computed(() =>
  (['total', 'invoice', 'cash', 'processing', 'special'] as const).filter((key) =>
    rows.value.some((r) => r[key] != null),
  ),
)
const query = ref('')
const selected = ref('')
const priceMin = ref(''),
  priceMax = ref('')
// Preserve filters when refreshing the same price sheet.
const sheetKey = computed(() => [accountId.value, sheet.value?.grade, sheet.value?.country].join(':'))
watch([currency, sheetKey], () => {
  priceMin.value = ''
  priceMax.value = ''
})
function inRange(total?: number) {
  if (!priceMin.value && !priceMax.value) return true
  if (total == null) return false
  const shown = displayValue(total, rate.value, true)
  return (
    (!priceMin.value || shown >= Number(priceMin.value.replace(',', '.'))) &&
    (!priceMax.value || shown <= Number(priceMax.value.replace(',', '.')))
  )
}
const visibleRows = computed(() =>
  rows.value.filter((r) => inRange(r.total) && r.code.toUpperCase().includes(query.value.trim().toUpperCase())),
)
const trends = computed(() => new Map(sheet.value?.trends?.map((t) => [t.code, t.points])))
const hasPriceChanges = computed(() =>
  rows.value.some(({ code }) => {
    const series = trends.value.get(code)
    return series?.some((point) => point.value !== series[0]?.value)
  }),
)
const metric = ref<'total' | 'invoice' | 'cash'>('total')
const months = ref(0)
const history = computed(() => trends.value.get(selected.value) ?? [])
const metrics = computed(() =>
  (['total', 'invoice', 'cash'] as const).filter((k) => k === 'total' || history.value.some((p) => p[k] != null)),
)
watch(selected, () => {
  metric.value = 'total'
  months.value = 0
})
function change(value: number, previous?: number) {
  if (previous == null) return '—'
  const diff = Math.round((value - previous) * 10000) / 10000
  const sign = diff > 0 ? '+' : ''
  return (
    sign + money.value.format(diff) + (previous > 0 ? ' (' + sign + ((100 * diff) / previous).toFixed(2) + '%)' : '')
  )
}
function latest(code: string) {
  const a = trends.value.get(code)
  return a && a.length > 1 ? change(a.at(-1)!.value, a.at(-2)!.value) : '—'
}
const points = computed(() => {
  const list = history.value.flatMap((p) => {
    const value = metric.value === 'total' ? p.value : p[metric.value]
    return value == null ? [] : [{ ...p, value }]
  })
  const start = new Date(data.value?.date ?? '1970-01-01')
  const day = start.getUTCDate()
  start.setUTCMonth(start.getUTCMonth() - months.value + 1, 0)
  start.setUTCDate(Math.min(day, start.getUTCDate()))
  return list
    .map((p, i) => ({ ...p, delta: change(p.value, list[i - 1]?.value) }))
    .filter((p) => !months.value || p.from >= start.toISOString().slice(0, 10))
})
watch([sheetKey, () => priceRoute.query.code], () => {
  selected.value = ''
  query.value = typeof priceRoute.query.code === 'string' ? priceRoute.query.code : ''
})
const chart = computed(() => {
  const values = points.value.map((p) => p.value)
  const min = Math.min(...values),
    range = Math.max(...values) - min
  const dates = points.value.map((p) => Date.parse(p.from))
  const sameDay = new Set(dates).size !== dates.length
  const start = dates[0]!,
    span = dates[dates.length - 1]! - start
  return points.value.map((p, i) => ({
    x: 8 + 304 * (sameDay ? i / (dates.length - 1) : (dates[i]! - start) / (span || 1)),
    y: range ? 100 - (88 * (p.value - min)) / range : 56,
  }))
})
let sequence = 0
let timer = 0
async function load(force = false) {
  const ticket = ++sequence
  clearTimeout(timer)
  busy.value = true
  failed.value = false
  try {
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date())
    const next = await pageRead(
      ['prices', appUser.value?.id, appUser.value?.account_id, appUser.value?.role, date].join(':'),
      300000,
      async () => {
        const result = await invokeCustomerService<PriceList>({ action: 'prices' })
        if (!Array.isArray(result.accounts) || !Array.isArray(result.prices)) throw Error('Invalid price list')
        return result
      },
      force,
    )
    if (ticket !== sequence) return
    const previousSheet = sheet.value
    data.value = next
    if (next.accounts.some((a) => a.inn === undefined || a.company === undefined)) {
      void readCustomerDirectory(false, false, !force).catch(() => {
        /* Keep quotes usable if the directory is unavailable. */
      })
    }
    if (!account.value) accountId.value = next.accounts[0]?.id ?? ''
    sheetIndex.value = Math.max(
      0,
      account.value?.sheets.findIndex((s) => s.grade === previousSheet?.grade && s.country === previousSheet.country) ??
        0,
    )
    const midnight = Date.parse(next.date + 'T00:00:00+05:00') + 86400000
    timer = window.setTimeout(
      () => {
        data.value = undefined
        void load(true)
      },
      midnight > Date.now() ? midnight - Date.now() + 500 : 60000,
    )
  } catch {
    if (ticket === sequence) {
      data.value = undefined
      failed.value = true
    }
  } finally {
    if (ticket === sequence) busy.value = false
  }
}
watch(
  () =>
    [
      appUser.value?.id,
      appUser.value?.account_id,
      appUser.value?.role,
      identity.value?.id,
      identity.value?.status,
      identity.value?.parent_id,
      identity.value?.can_view_prices,
    ].join('/'),
  () => {
    sequence++
    clearTimeout(timer)
    data.value = undefined
    accountId.value = ''
    busy.value = false
    if (appUser.value) void load()
  },
  { immediate: true, flush: 'sync' },
)
onBeforeUnmount(() => {
  sequence++
  clearTimeout(timer)
})

const pullEnabled = onPageRefresh(
  async () => {
    await load(true)
    return !failed.value
  },
  { busy: () => busy.value },
)
</script>
<template>
  <section class="flex min-w-0 flex-col gap-3 md:min-h-[25rem] md:flex-1 md:gap-4">
    <Card class="flex min-w-0 flex-col overflow-hidden md:min-h-0 md:flex-1" :aria-busy="busy">
      <div
        class="grid shrink-0 border-b p-2 sm:p-3 grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_auto] items-center gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:gap-2"
      >
        <template v-if="busy && !data">
          <Skeleton class="col-span-2 h-11 rounded-xl sm:col-span-1" />
          <Skeleton class="h-11 rounded-xl" />
          <Skeleton class="h-11 rounded-xl max-sm:col-span-2" />
        </template>
        <template v-else-if="data?.accounts.length">
          <div class="col-span-2 min-w-0 sm:col-span-1">
            <AccountPicker
              v-model="accountId"
              :label="t('accountPricing.customer')"
              :options="accountOptions"
              @update:model-value="sheetIndex = 0"
            />
          </div>
          <Select
            v-model="sheetIndex"
            :aria-label="t('accountPricing.table')"
            class="w-full"
            :options="sheetOptions"
            :disabled="!sheetOptions.length"
          />

          <Input
            type="search"
            class="max-sm:col-span-2 max-sm:px-2 max-sm:placeholder:text-xs"
            v-model="query"
            :aria-label="t('accountPricing.series')"
            :placeholder="t('common.search') + ' · ' + t('accountPricing.series')"
          />
        </template>
        <div class="flex gap-1 items-center justify-end max-sm:col-start-3 max-sm:row-start-1 sm:col-start-4">
          <Skeleton v-if="busy && !data" class="h-11 w-16 rounded-xl" />
          <PopoverRoot v-else-if="sheet">
            <PopoverTrigger
              type="button"
              :aria-label="currency + ' · ' + fw('minimum') + ' / ' + fw('maximum')"
              class="field-control group flex h-11 items-center gap-1 whitespace-nowrap px-2 text-sm data-[state=open]:border-primary"
              :class="{ 'text-primary font-semibold': priceMin || priceMax }"
            >
              {{ currency }} {{ priceMin || priceMax ? '●' : '' }}
              <ChevronDown class="size-4 motion-safe:transition-transform group-data-[state=open]:rotate-180" />
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                align="end"
                :side-offset="5"
                :collision-padding="12"
                @open-auto-focus.prevent
                :aria-label="currency"
                class="menu-surface max-h-[var(--radix-popover-content-available-height)] w-56 space-y-2 overflow-y-auto overscroll-contain p-3 text-sm"
              >
                <input
                  :aria-label="fw('minimum')"
                  v-model.trim="priceMin"
                  class="field-control h-11 w-full px-3 text-base sm:text-sm"
                  inputmode="decimal"
                  :placeholder="fw('minimum')"
                />
                <input
                  :aria-label="fw('maximum')"
                  v-model.trim="priceMax"
                  class="field-control h-11 w-full px-3 text-base sm:text-sm"
                  inputmode="decimal"
                  :placeholder="fw('maximum')"
                />
                <button
                  class="w-full min-h-11 rounded-xl bg-accent font-medium text-primary"
                  @click="
                    () => {
                      priceMin = ''
                      priceMax = ''
                    }
                  "
                >
                  {{ fw('reset') }}
                </button>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
          <Button
            v-if="!pullEnabled"
            class="max-sm:col-start-3 max-sm:row-start-1 max-sm:justify-self-end size-11 p-0 sm:col-start-4"
            size="sm"
            :aria-label="t('common.refresh')"
            variant="outline"
            :disabled="busy"
            @click="load(true)"
          >
            <RefreshCw class="size-4" :class="{ 'animate-spin': busy }" />
          </Button>
        </div>
      </div>
      <div v-if="busy && !data" class="min-h-0 overflow-hidden" role="status" :aria-label="t('common.loading')">
        <div class="flex flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/30 px-3 py-2.5">
          <Skeleton class="h-[50px] w-28 rounded-lg md:h-9" />
          <Skeleton class="h-6 w-24" />
          <Skeleton class="h-4 w-1/3" />
          <Skeleton class="h-4 w-2/5" />
        </div>
        <div class="flex h-8 items-center justify-between bg-muted px-3">
          <Skeleton class="h-3 w-16" />
          <Skeleton class="h-3 w-12" />
        </div>
        <div class="price-grid grid">
          <div v-for="i in 12" :key="i" class="flex min-h-11 items-center justify-between gap-2 border-b border-r px-2">
            <Skeleton class="h-4 w-1/3" />
            <Skeleton class="h-4 w-2/5" />
          </div>
        </div>
      </div>
      <p v-else-if="failed" role="alert" class="p-6 text-center text-destructive">
        {{ t('accountPricing.loadFailed') }}
      </p>
      <p v-else-if="!data?.accounts.length" class="p-6 text-center text-muted-foreground">
        {{ t('accountPricing.empty') }}
      </p>
      <template v-else>
        <div
          class="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground"
        >
          <div v-if="account" class="flex rounded-lg border bg-card p-0.5">
            <button
              v-for="unit in ['USD', 'UZS'] as const"
              :key="unit"
              type="button"
              :aria-pressed="currency === unit"
              :disabled="unit === 'UZS' && !availableRate"
              class="rounded-md max-md:min-h-11 px-3 py-2 font-semibold aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-40"
              @click="currency = unit"
            >
              {{ unit }}
            </button>
          </div>
          <span v-if="account" class="rounded-lg bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
            {{ t('workspace.quote') }} · {{ rate ? 'UZS' : 'USD' }} / {{ t('common.m2') }}
          </span>
          <span>
            {{ t('accountPricing.series') }} ·
            <strong class="tabular-nums text-primary">{{ visibleRows.length }}</strong>
          </span>
          <span v-if="sheet">{{ t('accountPricing.effectiveDate') }} · {{ sheet.from }}</span>
          <span v-if="data.historyUnavailable" role="status">{{ t('accountPricing.unavailable') }}</span>
          <span v-if="rate" class="sm:ml-auto text-right tabular-nums font-semibold">
            {{ t('pricing.salesRate') }} · {{ rate.eff_date }} · 1 USD = {{ rate.per_usd }} UZS
          </span>
          <span v-else-if="!availableRate" role="status" class="sm:ml-auto">{{ t('pricing.usdFallback') }}</span>
        </div>
        <div
          v-if="visibleRows.length && columns.length === 1 && columns[0] === 'total'"
          class="min-h-0 flex-1 overflow-y-auto"
        >
          <div
            class="sticky top-0 z-10 flex justify-between bg-muted px-3 py-2 text-xs font-medium text-muted-foreground"
          >
            <span>{{ t('accountPricing.series') }}</span>
            {{ t('accountPricing.total') }}
          </div>
          <ul class="price-grid grid text-sm tabular-nums">
            <li v-for="r in visibleRows" :key="r.code" class="flex items-start bg-card border-b border-r">
              <component
                :is="trends.has(r.code) ? 'button' : 'div'"
                class="flex w-full items-center gap-1 px-2 py-2 max-sm:min-h-9 flex-wrap sm:gap-2 sm:px-3 sm:py-2.5"
                :class="{ 'hover:bg-primary/10': trends.has(r.code) }"
                :aria-label="trends.has(r.code) ? r.code + ' ' + t('accountPricing.trend') : undefined"
                @click="selected = r.code"
              >
                <strong class="font-mono [overflow-wrap:anywhere]">{{ r.code }}</strong>
                <span v-if="trends.has(r.code)" class="inline-flex items-center gap-1 text-xs text-primary">
                  <ChartLine class="size-4" />
                  {{ t('accountPricing.graph') }}
                </span>
                <strong class="ml-auto text-right text-primary [overflow-wrap:anywhere]">
                  {{ money.format(displayValue(r.total!, rate, true)) }}
                </strong>
                <small v-if="hasPriceChanges && latest(r.code) !== '—'" class="w-full text-right text-muted-foreground">
                  {{ latest(r.code) }} USD
                </small>
              </component>
              <RouterLink
                v-if="allows(appUser, 'catalog')"
                class="text-primary p-2 max-md:grid max-md:place-items-center max-md:size-11 max-md:shrink-0"
                :aria-label="fw('match') + ' ' + r.code"
                :to="{ path: '/catalog', query: { hub: 'find', code: r.code } }"
              >
                ›
              </RouterLink>
            </li>
          </ul>
        </div>
        <div v-else-if="visibleRows.length" class="min-h-0 flex-1 overflow-auto">
          <table class="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead class="sticky top-0 z-10 bg-muted text-muted-foreground">
              <tr>
                <th scope="col" class="sticky left-0 bg-muted px-3 py-2 text-left">{{ t('accountPricing.series') }}</th>
                <th v-for="key in columns" :key="key" scope="col" class="px-3 py-2">
                  {{ t('accountPricing.' + key) }}
                </th>
                <th v-if="hasPriceChanges" scope="col" class="px-3 py-2">{{ t('accountPricing.delta') }} · USD</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in visibleRows" :key="r.code" class="group border-t hover:bg-primary/5">
                <th scope="row" class="sticky left-0 bg-card px-3 py-3 text-left font-mono">
                  <button
                    v-if="trends.has(r.code)"
                    class="flex items-center gap-2 text-primary"
                    :aria-label="r.code + ' ' + t('accountPricing.trend')"
                    @click="selected = r.code"
                  >
                    {{ r.code }}
                    <ChartLine class="size-4" />
                    <span class="font-sans text-xs">{{ t('accountPricing.graph') }}</span>
                  </button>
                  <template v-else>{{ r.code }}</template>
                  <RouterLink
                    v-if="allows(appUser, 'catalog')"
                    class="block text-xs font-medium text-primary py-1"
                    :to="{ path: '/catalog', query: { hub: 'find', code: r.code } }"
                  >
                    {{ fw('match') }} ›
                  </RouterLink>
                </th>
                <td
                  v-for="key in columns"
                  :key="key"
                  class="px-3 py-2"
                  :class="{ 'font-semibold text-primary': key === 'total' }"
                >
                  {{ r[key] == null ? '—' : money.format(displayValue(r[key], rate, true)) }}
                </td>
                <td v-if="hasPriceChanges" class="px-3 py-2 text-xs">{{ latest(r.code) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="p-8 text-center text-sm text-muted-foreground">{{ t('accountPricing.empty') }}</p>
      </template>
    </Card>
    <Dialog
      :open="!!selected && history.length > 0"
      mobile-fullscreen
      size="lg"
      :title="selected + ' · ' + t('accountPricing.history')"
      :description="'USD / ' + t('common.m2')"
      @update:open="selected = ''"
    >
      <div class="flex flex-wrap gap-1">
        <button
          v-for="k in metrics"
          :key="k"
          :aria-pressed="metric === k"
          class="min-h-10 rounded-lg px-3 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          @click="metric = k"
        >
          {{ t('accountPricing.' + k) }}
        </button>
      </div>
      <div class="flex flex-wrap gap-1 text-xs">
        <button
          v-for="n in [1, 3, 6, 12, 0]"
          :key="n"
          :aria-pressed="months === n"
          class="min-h-10 rounded-lg px-2 aria-pressed:bg-muted aria-pressed:font-semibold"
          @click="months = n"
        >
          {{ n ? n + ' ' + t('accountPricing.months') : t('accountPricing.all') }}
        </button>
      </div>
      <p v-if="!points.length" class="py-4 text-muted-foreground">{{ t('accountPricing.quiet') }}</p>
      <p v-else-if="history.length === 1" class="py-4 text-muted-foreground">{{ t('accountPricing.single') }}</p>
      <svg
        v-if="points.length > 1"
        class="mx-auto max-h-48 w-full text-primary"
        viewBox="0 0 320 112"
        aria-hidden="true"
      >
        <path d="M8 12H312 M8 56H312 M8 100H312" stroke="currentColor" opacity=".16" />
        <polyline
          :points="chart.map((p) => p.x + ',' + p.y).join(' ')"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        />
        <circle v-for="p in chart" :key="p.x" :cx="p.x" :cy="p.y" r="3.5" fill="currentColor" />
      </svg>
      <dl class="mt-3 divide-y text-sm tabular-nums">
        <div
          v-for="p in [...points].reverse()"
          :key="p.from + p.order"
          class="flex flex-wrap items-center justify-between gap-2 py-2"
        >
          <dt>
            {{ p.from }}
            <span class="text-muted-foreground">{{ p.no }}</span>
            <small v-if="p.order" class="block text-muted-foreground">{{ p.order }}</small>
          </dt>
          <dd class="text-right">
            <strong>{{ money.format(p.value) }}</strong>
            <small class="block text-muted-foreground">{{ p.delta }}</small>
          </dd>
        </div>
      </dl>
    </Dialog>
  </section>
</template>

<style scoped>
.price-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
}
@media (max-width: 639px) {
  .price-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

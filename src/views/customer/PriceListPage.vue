<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RefreshCw, Tags } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { displayValue, type SalesRate } from '@/lib/orderPricing'
import { invokeCustomerService } from '@/lib/customerDirectory'

interface Sheet {
  id: number
  no: string
  grade: number
  country: string
  from: string
}
interface PriceList {
  salesRate?: SalesRate | null
  date: string
  accounts: { id: string; category: string; name: string; level: number; sheets: Sheet[] }[]
  prices: { table: number; code: string; kind: string; value: number }[]
}
const { appUser } = useAuth()
const { t, locale } = useI18n()
const data = ref<PriceList>()
const accountId = ref('')
const sheetIndex = ref(0)
const busy = ref(false)
const failed = ref(false)
const account = computed(() => data.value?.accounts.find((a) => a.id === accountId.value))
const isPublic = computed(() => account.value?.level === 1)
const sheet = computed(() => account.value?.sheets[sheetIndex.value])
const money = computed(
  () => new Intl.NumberFormat(locale.value, { minimumFractionDigits: 2, maximumFractionDigits: 4 }),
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
let sequence = 0
let timer = 0
async function load() {
  const ticket = ++sequence
  clearTimeout(timer)
  busy.value = true
  failed.value = false
  try {
    const next = await invokeCustomerService<PriceList>({ action: 'prices' })
    if (ticket !== sequence) return
    if (!Array.isArray(next.accounts) || !Array.isArray(next.prices)) throw Error('Invalid price list')
    data.value = next
    if (!account.value) accountId.value = next.accounts[0]?.id ?? ''
    sheetIndex.value = 0
    const midnight = Date.parse(next.date + 'T00:00:00+05:00') + 86400000
    timer = window.setTimeout(
      () => {
        data.value = undefined
        void load()
      },
      Math.max(60000, midnight - Date.now() + 500),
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
  () => [appUser.value?.id, appUser.value?.account_id, appUser.value?.role].join('/'),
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
</script>
<template>
  <section class="mx-auto max-w-5xl space-y-4">
    <header class="flex items-center gap-3">
      <Tags class="size-5 text-primary" />
      <h1 class="flex-1 text-xl font-semibold">{{ t('accountPricing.table') }}</h1>
      <Button size="sm" variant="outline" :disabled="busy" @click="load">
        <RefreshCw class="mr-2 size-4" :class="{ 'animate-spin': busy }" />
        {{ t('common.refresh') }}
      </Button>
    </header>
    <p v-if="busy && !data" role="status">{{ t('common.loading') }}</p>
    <p v-else-if="failed" role="alert" class="text-destructive">{{ t('accountPricing.loadFailed') }}</p>
    <p v-else-if="!data?.accounts.length" class="text-muted-foreground">{{ t('accountPricing.empty') }}</p>
    <template v-else>
      <div class="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <label class="min-w-0 space-y-2 text-sm">
          {{ t('accountPricing.customer') }}
          <select
            v-model="accountId"
            class="block w-full truncate rounded-lg border bg-background p-2.5 font-medium"
            @change="sheetIndex = 0"
          >
            <option v-for="a in data.accounts" :key="a.id" :value="a.id">
              {{ a.category }} · {{ a.name }} · {{ t('funds.level' + a.level) }}
            </option>
          </select>
        </label>
        <label class="min-w-0 space-y-2 text-sm">
          {{ t('accountPricing.table') }}
          <select v-model="sheetIndex" class="block w-full truncate rounded-lg border bg-background p-2.5 font-medium">
            <option v-for="(s, i) in account?.sheets" :key="i" :value="i">
              {{ s.no }} · {{ t('accountPricing.grade', { n: s.grade }) }} {{ s.country }}
            </option>
          </select>
        </label>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <strong class="rounded-lg bg-primary/10 px-3 py-1.5 text-primary">
          {{ isPublic ? 'UZS' : 'USD' }} / {{ t('common.m2') }}
        </strong>
        <span class="text-muted-foreground">{{ t('accountPricing.effectiveDate') }} · {{ sheet?.from }}</span>
      </div>
      <p v-if="isPublic && data.salesRate" class="text-xs">
        {{ t('pricing.salesRate') }} · {{ data.salesRate.eff_date }} · 1 USD = {{ data.salesRate.per_usd }} UZS
      </p>
      <p v-if="isPublic && !data.salesRate" role="alert">{{ t('pricing.noRate') }}</p>
      <div v-else-if="rows.length" class="overflow-auto rounded-xl border bg-card">
        <table class="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead class="bg-muted">
            <tr>
              <th scope="col" class="sticky left-0 bg-muted p-3 text-left">{{ t('accountPricing.series') }}</th>
              <th v-for="key in columns" :key="key" scope="col" class="p-3">{{ t('accountPricing.' + key) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.code" class="border-t">
              <th scope="row" class="sticky left-0 bg-card p-3 text-left font-mono">{{ r.code }}</th>
              <td
                v-for="key in columns"
                :key="key"
                class="p-3"
                :class="{ 'font-semibold text-primary': key === 'total' }"
              >
                {{
                  r[key] == null ? '—' : money.format(isPublic ? displayValue(r[key], data.salesRate!, true) : r[key])
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else>{{ t('accountPricing.empty') }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import AccountPicker from '@/components/ui/AccountPicker.vue'
import DataLoading from '@/components/ui/DataLoading.vue'

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RefreshCw, Tags } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { displayValue, type SalesRate } from '@/lib/orderPricing'
import { pageRead } from '@/lib/pageCache'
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
const { appUser, account: identity } = useAuth()
const { t, locale } = useI18n()
const data = ref<PriceList>()
const accountId = ref('')
const sheetIndex = ref(0)
const busy = ref(false)
const failed = ref(false)
const account = computed(() => data.value?.accounts.find((a) => a.id === accountId.value))
const isPublic = computed(() => account.value?.level === 1)
const sheet = computed(() => account.value?.sheets[sheetIndex.value])
const accountOptions = computed(
  () =>
    data.value?.accounts.map((a) => {
      const category = a.category.trim()
      const name = a.name.trim()
      return {
        value: a.id,
        detail: t('funds.level' + a.level),
        label: [name.startsWith(category) ? '' : category, name].filter(Boolean).join(' · '),
      }
    }) ?? [],
)
const sheetOptions = computed(
  () =>
    account.value?.sheets.map((s, i) => ({
      value: i,
      label: [s.no, t('accountPricing.grade', { n: s.grade }), s.country].filter(Boolean).join(' · '),
    })) ?? [],
)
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
    const previousSheet = sheet.value?.id
    data.value = next
    if (!account.value) accountId.value = next.accounts[0]?.id ?? ''
    sheetIndex.value = Math.max(0, account.value?.sheets.findIndex((s) => s.id === previousSheet) ?? 0)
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
</script>
<template>
  <section class="mx-auto max-w-5xl space-y-4">
    <header class="flex items-center gap-3">
      <Tags class="size-5 text-primary" />
      <h1 class="flex-1 text-xl font-semibold">{{ t('accountPricing.table') }}</h1>
      <Button size="sm" variant="outline" :disabled="busy" @click="load(true)">
        <RefreshCw class="mr-2 size-4" :class="{ 'animate-spin': busy }" />
        {{ t('common.refresh') }}
      </Button>
    </header>
    <DataLoading v-if="busy && !data" filters />
    <p v-else-if="failed" role="alert" class="text-destructive">{{ t('accountPricing.loadFailed') }}</p>
    <p v-else-if="!data?.accounts.length" class="text-muted-foreground">{{ t('accountPricing.empty') }}</p>
    <template v-else>
      <div class="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <div class="min-w-0 space-y-2 text-sm">
          <span>{{ t('accountPricing.customer') }}</span>
          <AccountPicker
            v-model="accountId"
            :label="t('accountPricing.customer')"
            :options="accountOptions"
            @update:model-value="sheetIndex = 0"
          />
        </div>
        <div class="min-w-0 space-y-2 text-sm">
          <span>{{ t('accountPricing.table') }}</span>
          <Select
            v-model="sheetIndex"
            :aria-label="t('accountPricing.table')"
            class="w-full"
            :options="sheetOptions"
            :disabled="!sheetOptions.length"
          />
        </div>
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

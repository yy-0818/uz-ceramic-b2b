<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { usePagePull } from '@/composables/usePageRefresh'
import { ref, computed, watch } from 'vue'
import { until } from '@vueuse/core'
import { useI18n } from '@/lib/i18n'
import { useDiffLabels } from '@/lib/diffLabels'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { RefreshCw, ChevronRight } from 'lucide-vue-next'
type Account = {
  id: number
  category: string
  name: string
  tax_number: string | null
  active: boolean
  level: number
  currency: string
  balance: number | null
  as_of: string | null
}
type N = number | null
type Item = {
  customer: number
  asOf: string
  verified: boolean
  sales: N
  invoice: N
  system: N
  bank: N
  official: N
  actual: N
  pending: N
  rejected: N
}
const props = defineProps<{ rows: Account[]; busy: boolean; failed: boolean }>()
defineEmits<{ details: [number]; refresh: [] }>()
const { t, locale } = useI18n(),
  l = useDiffLabels()
const q = ref(''),
  only = ref(false),
  expanded = ref(new Set<string>()),
  items = ref<Item[]>([]),
  error = ref<'' | 'missing' | 'unavailable'>(''),
  loading = ref(false)
watch(
  () => props.rows,
  async (rows, _, cleanup) => {
    let alive = true
    cleanup(() => {
      alive = false
      loading.value = false
    })
    items.value = []
    error.value = ''
    loading.value = !!rows.length
    if (!rows.length) return
    try {
      const r = await invokeCustomerService<{ rows: Item[]; status?: string }>({
        action: 'statement',
        review: { op: 'differences' },
      })
      if (alive) {
        items.value = r.rows
        if (!r.rows.length) error.value = r.status === 'missing_rpc' ? 'missing' : 'unavailable'
      }
    } catch {
      if (alive) error.value = 'unavailable'
    } finally {
      if (alive) loading.value = false
    }
  },
  { immediate: true },
)
defineExpose({
  loading,
  async settled() {
    await until(loading).toBe(false)
    return !error.value
  },
})
const keys = ['sales', 'invoice', 'gap', 'system', 'bank', 'cash', 'official', 'actual', 'delta'] as const
type Key = (typeof keys)[number]
const formula = {
  gap: '② − ①',
  cash: '④ − ③',
  delta: '⑥ − ⑤',
  sales: '①',
  invoice: '②',
  system: '③',
  bank: '④',
  official: '⑤',
  actual: '⑥',
}
const amt = (v: N | undefined) => (v == null ? null : Math.round(v * 100))
const diff = (a: N, b: N) => (a == null || b == null ? null : a - b)
const gap = (k: Key) => ['gap', 'cash', 'delta'].includes(k)
function entry(a: Account) {
  const r = items.value.find((v) => v.customer === a.id)
  const sales = amt(r?.sales),
    invoice = amt(r?.invoice),
    system = amt(r?.system),
    bank = amt(r?.bank),
    official = amt(r?.official),
    actual = amt(r?.actual ?? a.balance)
  const values = {
    sales,
    invoice,
    gap: diff(invoice, sales),
    system,
    bank,
    cash: r?.verified ? diff(bank, system) : null,
    official,
    actual,
    delta: r?.verified && r.actual != null ? diff(actual, official) : null,
  }
  return { a, r, values, date: r?.asOf ?? a.as_of, issue: !!(values.gap || values.cash || values.delta || r?.rejected) }
}
type Line = ReturnType<typeof entry>
const groups = computed(() => {
  const map = new Map<string, Line[]>()
  for (const a of props.rows) {
    if (
      a.level !== 1 ||
      a.currency !== 'UZS' ||
      !a.active ||
      ![a.category, a.name, a.tax_number].some((s) => s?.toLowerCase().includes(q.value.trim().toLowerCase()))
    )
      continue
    const line = entry(a)
    if (only.value && !line.issue) continue
    if (!map.has(a.category)) map.set(a.category, [])
    map.get(a.category)!.push(line)
  }
  return Array.from(map, ([name, lines]) => {
    const totals = {} as Record<Key, N>
    for (const k of keys)
      totals[k] = lines.every((v) => v.values[k] != null && v.date && v.date === lines[0]?.date)
        ? lines.reduce((n, v) => n + v.values[k]!, 0)
        : null
    return {
      name,
      lines,
      totals,
      offset: lines.some((v) => (v.values.gap ?? 0) > 0) && lines.some((v) => (v.values.gap ?? 0) < 0),
    }
  })
})
function toggle(name: string) {
  if (expanded.value.has(name)) expanded.value.delete(name)
  else expanded.value.add(name)
}
const format = (n: N, k: Key) =>
  n == null
    ? gap(k)
      ? l('check')
      : '—'
    : (n / 100).toLocaleString(locale.value, { maximumFractionDigits: 2, signDisplay: gap(k) ? 'exceptZero' : 'auto' })
const pullEnabled = usePagePull()
</script>
<template>
  <div class="diff flex min-h-0 flex-col gap-2 text-sm">
    <div class="flex flex-wrap items-center gap-3">
      <input
        v-model="q"
        type="search"
        class="field-control min-w-0 flex-1 h-11 px-3"
        :placeholder="t('funds.search')"
      />
      <label>
        <input v-model="only" type="checkbox" />
        {{ l('only') }}
      </label>
      <button
        v-if="!pullEnabled"
        class="p-3"
        :disabled="busy || loading"
        :aria-label="t('common.refresh')"
        @click="$emit('refresh')"
      >
        <RefreshCw class="size-4" />
      </button>
    </div>
    <p class="text-xs text-muted-foreground">UZS · {{ l('note') }}</p>
    <p v-if="failed" role="alert">{{ t('funds.failed') }}</p>
    <p v-else-if="error" role="alert">{{ l(error) }}</p>
    <div v-loading-surface v-if="busy || loading" class="h-48 rounded-xl bg-muted loading-placeholder" />
    <div v-else-if="groups.length" class="overflow-auto rounded-xl border bg-card max-md:max-h-[65dvh]">
      <table class="w-full whitespace-nowrap text-right tabular-nums">
        <thead class="sticky top-0 z-20 bg-card">
          <tr>
            <th>{{ l('group') }}</th>
            <th v-for="k in keys" :key="k" :class="{ accent: gap(k) }">
              {{ l(k) }}
              <small>{{ formula[k] }}</small>
            </th>
          </tr>
        </thead>
        <tbody v-for="g in groups" :key="g.name">
          <tr class="font-semibold cursor-pointer hover:bg-muted" @click="toggle(g.name)">
            <th>
              <button :aria-expanded="expanded.has(g.name)" class="flex items-center gap-1 text-primary">
                <ChevronRight
                  class="size-4 shrink-0 transition-transform"
                  :class="expanded.has(g.name) && 'rotate-90'"
                />
                {{ g.name }} ({{ g.lines.length }})
              </button>
            </th>
            <td v-for="k in keys" :key="k" :class="{ accent: gap(k), 'text-destructive': gap(k) && g.totals[k] }">
              {{ format(g.totals[k], k) }}
              <small v-if="k === 'gap' && g.offset">{{ l('offset') }}</small>
            </td>
          </tr>
          <template v-if="expanded.has(g.name)">
            <tr v-for="v in g.lines" :key="v.a.id" class="hover:bg-muted/40">
              <th>
                <button class="text-primary text-left underline underline-offset-4" @click="$emit('details', v.a.id)">
                  {{ v.a.name }} ↗
                </button>
                <small>{{ v.a.tax_number }} · {{ v.date }}</small>
              </th>
              <td v-for="k in keys" :key="k" :class="{ accent: gap(k), 'text-destructive': gap(k) && v.values[k] }">
                {{ format(v.values[k], k) }}
                <small v-if="k === 'invoice' && v.r?.pending">
                  {{ l('pending') }} {{ format(amt(v.r.pending), k) }}
                </small>
                <small v-if="k === 'gap' && v.r?.rejected">
                  {{ l('rejected') }} {{ format(amt(v.r.rejected), 'invoice') }}
                </small>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <p v-else>{{ t('externalCustomers.noResults') }}</p>
  </div>
</template>
<style scoped>
th,
td {
  @apply border-b px-3 py-3;
}
tr > :first-child {
  @apply sticky left-0 z-10 bg-card text-left whitespace-normal min-w-32 max-w-48;
  overflow-wrap: anywhere;
}
.accent {
  @apply bg-primary/5 border-r;
}
small {
  @apply block mt-1 font-normal text-muted-foreground;
}
</style>

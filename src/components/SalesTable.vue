<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { computed, ref, shallowRef, onBeforeUnmount, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { Entry, Query, Result } from '@/lib/financeHistory'
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { orderMoney } from '@/lib/orderPricing'
import SalesColumnMenu from './SalesColumnMenu.vue'
import {
  columns,
  groupSales,
  historyInvoice,
  needsDidox,
  value,
  type Column,
  type GridRule,
  type InvoiceSummary,
} from '@/lib/salesGrid'
import { readSalesGrid } from '@/lib/readSalesGrid'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useFulfillmentWords } from '@/lib/fulfillment'
const props = defineProps<{ rows: Entry[]; request: Query; multiple: boolean }>()
const emit = defineEmits<{ filtering: [active: boolean] }>()
const { t, locale } = useI18n(),
  w = useFulfillmentWords()
const labels: Record<Column, string> = {
  doc: 'orders.colNo',
  day: 'orders.colDate',
  name: 'funds.customer',
  model: 'orders.colModel',
  grade: 'inspection.grade',
  color: 'inspection.colors',
  spec: 'funds.spec',
  boxes: 'orders.colBoxes',
  sqm: 'm²',
  price: 'orders.colUnitPrice',
  usd: 'USD',
  rate: 'pricing.salesRate',
  plate: 'workspace.plate',
  invoice: 'Didox',
}
function title(k: Column) {
  return labels[k].includes('.') ? t(labels[k]) : labels[k]
}
const localPage = ref(1),
  scroll = ref<HTMLElement>()
const rule = ref<GridRule>({ filters: {}, desc: false })
const active = computed(() => !!rule.value.sort || Object.keys(rule.value.filters).length > 0)
const needInvoices = computed(() => !!rule.value.filters.invoice || rule.value.sort === 'invoice')
const all = shallowRef<Entry[]>(),
  busy = ref(false),
  failed = ref(false),
  progress = ref(0)
const statuses = shallowRef(new Map<string, InvoiceSummary>())
const id = (r: Entry) => JSON.stringify([r.customer, r.doc])
const status = (r: Entry) => historyInvoice(r) ?? statuses.value.get(id(r))
const unavailable: InvoiceSummary = { unavailable: true, status: 'unknown', active: 0, signed: 0 }
let generation = 0
let pendingGrid: AbortController | undefined
onBeforeUnmount(() => {
  generation++
  pendingGrid?.abort()
})
async function invoices(rows: Entry[], token: number) {
  const queue = [...new Map(rows.filter((r) => needsDidox(r) && !status(r)).map((r) => [id(r), r])).values()]
  for (let i = 0; i < queue.length; i += 25) {
    if (token !== generation) return
    const batch = queue.slice(i, i + 25)
    let values: InvoiceSummary[] = []
    try {
      const result = await invokeCustomerService<{ statuses?: InvoiceSummary[] }>({
        action: 'history',
        mode: 'sales',
        invoiceDocs: batch.map(({ doc, customer }) => ({ doc, customer })),
      })
      if (result.statuses?.length === batch.length) values = result.statuses
    } catch {
      /* An unavailable invoice is never signed. */
    }
    if (token !== generation) return
    const updated = new Map(statuses.value)
    batch.forEach((r, j) => {
      if (!updated.has(id(r))) updated.set(id(r), values[j] ?? unavailable)
    })
    statuses.value = updated
    if (busy.value) progress.value = i + batch.length
  }
}
const hasErrors = computed(() => Array.from(statuses.value.values()).some((x) => x.unavailable))
const remote = shallowRef<Result>()
let legacyGrid = false
async function change(next: GridRule, page = 1) {
  pendingGrid?.abort()
  const token = ++generation
  scroll.value?.scrollTo({ top: 0 })
  localPage.value = page
  remote.value = undefined
  rule.value = next
  failed.value = false
  emit('filtering', active.value)
  busy.value = true
  progress.value = 0
  try {
    if (active.value && !legacyGrid) {
      pendingGrid = new AbortController()
      const result = await readSalesGrid({ ...props.request, page }, next, pendingGrid.signal)
      if (token !== generation) return
      if (result) {
        remote.value = result
        return
      }
      // Old Edge ignores salesGrid. Never use its sales-only page as a combined result.
      legacyGrid = true
    }
    if (!active.value) all.value = undefined
    else if (props.multiple && !all.value) {
      const rows: Entry[] = []
      for (const mode of ['sales', 'returns']) {
        for (let page = 1; ; page++) {
          const part = await invokeCustomerService<Result>({ action: 'history', ...props.request, mode, page })
          if (token !== generation) return
          if (!Array.isArray(part.rows) || (!part.rows.length && part.more)) throw Error()
          rows.push(...part.rows)
          progress.value = rows.length
          if (!part.more) break
        }
      }
      all.value = rows.sort(
        (a, b) => b.day.localeCompare(a.day) || b.doc.localeCompare(a.doc) || a.customer - b.customer,
      )
    }
    if (needInvoices.value) await invoices(all.value ?? props.rows, token)
  } catch {
    if (token === generation) failed.value = true
  } finally {
    if (token === generation) {
      pendingGrid = undefined
      busy.value = false
    }
  }
}
const docs = computed(() =>
  busy.value || failed.value ? [] : groupSales(all.value ?? props.rows, rule.value, status, locale.value),
)
const visible = computed(() =>
  remote.value
    ? groupSales(remote.value.rows, { filters: {}, desc: false }, status, locale.value)
    : docs.value.slice((localPage.value - 1) * 25, localPage.value * 25),
)
watch(
  visible,
  (rows) => {
    if (rows.length)
      void invoices(
        rows.map((x) => x.r),
        generation,
      )
  },
  { immediate: true },
)
watch(
  () => props.rows,
  () => {
    if (busy.value || active.value) return
    statuses.value = new Map()
    generation++
  },
  { flush: 'sync' },
)
watch(localPage, () => {
  scroll.value?.scrollTo(0, 0)
})
const prices = computed(() =>
  (remote.value?.rows.length ? remote.value.rows : (all.value ?? props.rows)).some(
    (r) =>
      r.usd != null ||
      (Array.isArray(r.lines) && r.lines.some((l) => l.price != null || l.usd != null || l.rate != null)),
  ),
)
function suggestions(k: Column) {
  const unique = new Set<string>()
  for (const { r, lines } of visible.value)
    for (const l of lines) {
      const raw = value(r, l, k)
      if (raw != null && raw !== '—' && raw !== '') unique.add(String(raw))
    }
  return [...unique]
}
function remove(k: Column) {
  const filters = { ...rule.value.filters }
  delete filters[k]
  void change({ ...rule.value, filters })
}
const headers = computed(() => columns.filter((k) => prices.value || !['price', 'usd', 'rate'].includes(k)))
</script>
<template>
  <p v-if="hasErrors && !busy" role="alert" class="text-xs text-destructive">Didox · {{ t('ledgerHistory.failed') }}</p>
  <div v-if="active" class="flex shrink-0 overflow-x-auto whitespace-nowrap items-center gap-2 text-xs">
    <button
      class="flex shrink-0 min-h-10 items-center gap-1 rounded-lg bg-muted px-2"
      @click="change({ filters: {}, desc: false })"
    >
      <X class="size-4" />
      {{ t('ledgerHistory.clear') }}
    </button>
    <button
      v-if="rule.sort"
      class="flex shrink-0 min-h-10 items-center gap-1 rounded-lg bg-primary/10 px-2 text-primary"
      @click="change({ filters: rule.filters, desc: false })"
    >
      {{ title(rule.sort) }} {{ rule.desc ? '↓' : '↑' }}
      <X class="size-3.5" />
    </button>
    <button
      v-for="(v, k) in rule.filters"
      :key="k"
      class="flex shrink-0 min-h-10 items-center gap-1 rounded-lg bg-primary/10 px-2 text-primary"
      @click="remove(k)"
    >
      {{ title(k) }} ·
      {{ k === 'invoice' ? (v === '—' ? w('notApplicable') : w(v as InvoiceSummary['status'])) : v }}
      <X class="size-3.5" />
    </button>
    <span v-if="busy" role="status">
      {{ t('common.loading') }}
      <template v-if="progress">· {{ progress }}</template>
    </span>
  </div>
  <div ref="scroll" class="min-h-24 flex-1 min-w-0 overflow-auto rounded-lg border bg-card">
    <table class="w-full whitespace-nowrap text-left text-xs tabular-nums sm:text-sm">
      <thead class="sticky top-0 z-20 bg-muted text-muted-foreground">
        <tr>
          <th
            v-for="k in headers"
            :key="k"
            :class="{ 'sticky left-0 bg-muted': k === 'doc' }"
            :aria-sort="rule.sort === k ? (rule.desc ? 'descending' : 'ascending') : 'none'"
          >
            <SalesColumnMenu
              :column="k"
              :title="title(k)"
              :options="() => suggestions(k)"
              :rule="rule"
              @change="change"
            />
          </th>
        </tr>
      </thead>
      <tbody v-for="({ r, lines }, i) in visible" :key="i" :class="i % 2 ? 'stripe' : ''">
        <tr v-for="(l, j) in lines" :key="j">
          <template v-if="!j">
            <td :rowspan="lines.length" class="sticky left-0 z-10">
              <span class="block w-[min(35vw,11rem)] whitespace-normal font-semibold [overflow-wrap:anywhere]">
                {{ r.doc }}
              </span>
              <span
                class="block pb-1 text-xs"
                :class="r.kind === 'return' ? 'text-destructive' : 'text-muted-foreground'"
              >
                {{ t('ledgerHistory.' + r.kind) }}
              </span>
            </td>
            <td :rowspan="lines.length">
              <span v-if="!needsDidox(r)">—</span>
              <span
                v-loading-surface
                v-else-if="!status(r)"
                class="block h-5 w-16 rounded bg-muted-foreground/15 loading-placeholder"
                :aria-label="t('common.loading')"
              />
              <span v-else-if="status(r)?.unavailable" class="text-muted-foreground">—</span>
              <span
                v-else
                class="inline-flex gap-1 rounded-md px-2 py-1 text-xs font-medium"
                :class="
                  status(r)?.status === 'signed'
                    ? 'bg-primary/10 text-primary'
                    : ['void', 'rejected'].includes(status(r)!.status)
                      ? 'bg-destructive/10 text-destructive'
                      : status(r)?.status === 'signing'
                        ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        : 'bg-muted-foreground/10 text-foreground'
                "
              >
                {{ w(status(r)!.status) }}
                <small v-if="status(r)!.active > 1">{{ status(r)!.signed }}/{{ status(r)!.active }}</small>
              </span>
            </td>
            <td :rowspan="lines.length">{{ r.day }}</td>
            <td :rowspan="lines.length">{{ r.name }}</td>
          </template>
          <td class="font-medium">{{ l?.model || '—' }}</td>
          <td>{{ gradeLabel(l?.grade) }}</td>
          <td>{{ l?.color ? shadeLabel(l.color, t) : '—' }}</td>
          <td>{{ l?.spec || '—' }}</td>
          <td class="text-right">{{ l ? (l.boxes ?? '—') : (r.boxes ?? '—') }}</td>
          <td class="text-right">{{ l ? (l.sqm ?? '—') : (r.sqm ?? '—') }}</td>
          <template v-if="prices">
            <td class="text-right">{{ orderMoney(l?.price, 'USD') }}</td>
            <td class="text-right">{{ orderMoney(l ? l.usd : r.usd, 'USD') }}</td>
            <td class="text-right">{{ l?.rate ?? '—' }}</td>
          </template>
          <template v-if="!j">
            <td :rowspan="lines.length">{{ r.plate || '—' }}</td>
          </template>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-if="failed" role="alert">{{ t('ledgerHistory.failed') }}</p>
  <p v-else-if="!busy && !visible.length" class="p-4 text-center">{{ t('externalCustomers.noResults') }}</p>
  <div
    v-if="remote ? remote.more || localPage > 1 : docs.length > 25"
    class="flex shrink-0 items-center justify-center gap-3"
  >
    <button
      class="min-h-11 px-2 disabled:opacity-40"
      :disabled="localPage === 1"
      @click="remote ? change(rule, localPage - 1) : localPage--"
    >
      {{ t('externalCustomers.previous') }}
    </button>
    {{ localPage }}
    <span v-if="!remote">/ {{ Math.ceil(docs.length / 25) }}</span>
    <button
      class="min-h-11 px-2 disabled:opacity-40"
      :disabled="remote ? !remote.more : localPage * 25 >= docs.length"
      @click="remote ? change(rule, localPage + 1) : localPage++"
    >
      {{ t('externalCustomers.next') }}
    </button>
  </div>
</template>
<style scoped>
td,
th {
  @apply border-b border-r px-2 py-1.5;
}
th {
  padding: 0;
}
td {
  @apply bg-card;
}
.stripe td {
  @apply bg-muted;
}
tbody:hover td {
  background: color-mix(in srgb, hsl(var(--primary)) 9%, hsl(var(--card)));
}
</style>

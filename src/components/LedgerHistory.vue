<script setup lang="ts">
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { orderMoney } from '@/lib/orderPricing'
type Line = {
  model: string
  grade: string
  color: string
  spec: string
  boxes: number
  sqm: number
  price?: number
  usd?: number
  rate?: number
}
import type { Statement } from '@/lib/statement'
import StatementDetail from './StatementDetail.vue'
import { ChevronDown, Search, SlidersHorizontal } from 'lucide-vue-next'
type Entry = {
  customer: number
  name: string
  currency: string
  doc: string
  origin?: string
  day: string
  kind: string
  plate?: string
  boxes?: number
  sqm?: number
  amount?: number
  usd?: number
  running?: number
  matched?: boolean
  unsettled?: boolean
  lines?: Line[] | Statement
}
type Result = {
  rows: Entry[]
  more: boolean
  accounts: { id: number; name: string }[]
  summary?: { balance: number; asOf: string; cutoff: string; opening: number; sales: number; received: number }
}
const props = defineProps<{
  account?: { id: number; name: string; currency: string; company?: string | null; tax_number?: string | null }
}>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const { appUser, account: identity } = useAuth()
const h = (key: string) => t('ledgerHistory.' + key)
const modes = props.account
  ? ['ledger', 'posted', 'receipts', 'open', 'statements']
  : ['orders', 'sales', 'returns', 'pending', 'void']
const mode = ref(modes[0]!)
const term = ref(''),
  start = ref(''),
  end = ref(''),
  customer = ref<number | undefined>(props.account?.id)
const page = ref(1),
  busy = ref(false),
  failed = ref(false)
const result = ref<Result>()
const accounts = ref<Result['accounts']>([])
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
let ticket = 0
function changeMode(value: string) {
  mode.value = value
  void load()
}
async function load(n = 1) {
  const id = ++ticket
  page.value = n
  top.value?.closest('.dialog-body')?.scrollTo(0, 0)
  busy.value = true
  failed.value = false
  result.value = undefined
  expanded.value.clear()
  try {
    const response = await invokeCustomerService<Result>({
      action: props.account ? 'statement' : 'history',
      mode: mode.value,
      customer: customer.value,
      start: start.value || undefined,
      end: end.value || undefined,
      search: term.value.trim(),
      page: n,
    })
    if (id !== ticket) return
    if (!Array.isArray(response.rows)) throw Error()
    result.value = response
    accounts.value = response.accounts
  } catch {
    if (id === ticket) failed.value = true
  } finally {
    if (id === ticket) busy.value = false
  }
}
function reset() {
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
    () => identity.value?.can_view_balance,
    () => identity.value?.can_view_prices,
  ],
  () => emit('close'),
)
onMounted(() => load())
onBeforeUnmount(() => {
  ticket++
})
</script>
<template>
  <Dialog
    open
    mobile-fullscreen
    size="xl"
    :title="account ? h('center') + ' · ' + account.name : h('archive')"
    :description="account ? undefined : h('hint')"
    focus-content
    class="![--opacity:1] max-sm:[&>header]:py-3 max-sm:[&>.dialog-body]:p-3 max-sm:[&>footer]:py-2"
    @update:open="emit('close')"
  >
    <div ref="top" class="space-y-2.5 text-sm tabular-nums">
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
      <form class="space-y-2" @submit.prevent="load()">
        <select
          v-if="!account"
          v-model="customer"
          class="field-control h-11 min-w-0 w-full px-2"
          :aria-label="h('all')"
          @change="load()"
        >
          <option :value="undefined">{{ h('all') }}</option>
          <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }} · #{{ a.id }}</option>
        </select>
        <div class="flex gap-2">
          <input
            v-model="term"
            type="search"
            maxlength="80"
            :placeholder="mode === 'statements' ? h('docNo') : h('query')"
            :aria-label="h('query')"
            class="field-control h-11 min-w-0 flex-1 px-3"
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
        </div>
        <div v-show="filters" class="grid grid-cols-2 gap-2">
          <label class="min-w-0 text-xs">
            {{ h('start') }}
            <input
              v-model="start"
              type="date"
              :max="end || undefined"
              class="field-control block h-11 w-full min-w-0 px-1"
            />
          </label>
          <label class="min-w-0 text-xs">
            {{ h('end') }}
            <input
              v-model="end"
              type="date"
              :min="start || undefined"
              class="field-control block h-11 w-full min-w-0 px-1"
            />
          </label>
          <Button type="button" variant="outline" @click="reset">{{ h('clear') }}</Button>
          <Button type="submit" :disabled="busy">{{ t('common.search') }}</Button>
        </div>
      </form>
      <div v-if="busy" role="status" class="space-y-2 motion-safe:animate-pulse">
        <span class="sr-only">{{ t('common.loading') }}</span>
        <div v-for="i in 5" :key="i" class="grid grid-cols-2 gap-3 rounded-xl border p-3" aria-hidden="true">
          <div class="h-4 rounded bg-muted" />
          <div class="ml-auto h-4 w-2/3 rounded bg-muted" />
          <div class="h-3 w-3/4 rounded bg-muted" />
          <div class="ml-auto h-3 w-1/2 rounded bg-muted" />
        </div>
      </div>
      <p v-else-if="failed" role="alert" class="text-destructive">{{ h('failed') }}</p>
      <template v-else-if="result">
        <p v-if="mismatch" role="alert" class="text-destructive">{{ h('check') }}</p>
        <p v-if="!result.rows.length" class="p-4 text-center text-muted-foreground">
          {{ t('externalCustomers.noResults') }}
        </p>
        <details
          v-for="(r, i) in result.rows"
          :key="ticket + '-' + i"
          @toggle="toggleStatement($event, i)"
          class="group rounded-xl border [overflow-wrap:anywhere]"
        >
          <summary class="cursor-pointer list-none p-3 [&::-webkit-details-marker]:hidden">
            <div class="flex flex-wrap items-center gap-1.5">
              <ChevronDown class="size-4 text-muted-foreground group-open:rotate-180" />
              <strong>{{ r.doc }}</strong>
              <span v-if="r.kind !== 'statement'" class="rounded-md bg-muted px-1.5 py-0.5 text-xs">
                {{ h(r.kind) }}
              </span>
              <span v-if="r.unsettled" class="text-amber-700">{{ h('open') }}</span>
            </div>
            <div class="mt-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
              <span>
                {{ r.day }}
                <template v-if="!account">· {{ r.name }}</template>
                <template v-if="r.boxes != null">· {{ r.boxes }} {{ t('orders.colBoxes') }} · {{ r.sqm }} m²</template>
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
          <div class="space-y-2 border-t bg-muted/20 p-3">
            <p v-if="r.origin">{{ h('linked') }} · {{ r.origin }}</p>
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
              <span v-if="r.kind !== 'statement'" class="rounded-md bg-muted px-1.5 py-0.5 text-xs">
                {{ h(r.kind) }}
              </span>
              · {{ r.doc }}
              <strong v-if="r.amount != null">{{ money(r.amount) }}</strong>
            </p>
          </div>
        </details>
      </template>
    </div>
    <template v-if="page > 1 || result?.more" #footer>
      <div class="flex items-center justify-center gap-4">
        <Button variant="outline" :disabled="busy || page === 1" @click="load(page - 1)">
          {{ t('externalCustomers.previous') }}
        </Button>
        <span>{{ page }}</span>
        <Button variant="outline" :disabled="busy || !result?.more" @click="load(page + 1)">
          {{ t('externalCustomers.next') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

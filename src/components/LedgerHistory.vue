<script setup lang="ts">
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
type Statement = {
  from: string
  date: string
  opening: number
  received: number
  confirmed: number
  system: number
  rebate: number
  difference: number
  docs?: { day: string; doc: string; amount: number; system: number }[]
}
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
const props = defineProps<{ account?: { id: number; name: string; currency: string } }>()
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
const fields = ['opening', 'system', 'confirmed', 'received', 'rebate', 'difference'] as const
let ticket = 0
function changeMode(value: string) {
  mode.value = value
  void load()
}
async function load(n = 1) {
  const id = ++ticket
  page.value = n
  busy.value = true
  failed.value = false
  result.value = undefined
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
    :description="h(account ? 'scope' : 'hint')"
    @update:open="emit('close')"
  >
    <div class="space-y-3 text-sm tabular-nums">
      <nav class="flex flex-wrap gap-1">
        <button
          v-for="m in modes"
          :key="m"
          :aria-pressed="mode === m"
          class="min-h-10 rounded-lg px-3 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:bg-muted"
          @click="changeMode(m)"
        >
          {{ h(m) }}
        </button>
      </nav>
      <div v-if="summary" class="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 md:grid-cols-4">
        <div v-for="f in ['opening', 'sales', 'received', 'balance'] as const" :key="f" class="min-w-0 text-right">
          <div class="text-xs text-muted-foreground">
            {{ h({ opening: 'last', sales: 'net', received: 'incoming', balance: 'balance' }[f]) }}
          </div>
          <strong class="break-words" :class="{ 'text-destructive': f === 'balance' && summary.balance < 0 }">
            {{ money(summary[f]) }}
          </strong>
          <p class="text-xs text-muted-foreground">
            {{ f === 'opening' ? summary.cutoff : f === 'balance' ? summary.asOf : '' }}
          </p>
        </div>
      </div>
      <form class="grid grid-cols-2 gap-2 md:grid-cols-4" @submit.prevent="load()">
        <select
          v-if="!account"
          v-model="customer"
          class="field-control h-10 min-w-0 px-2 col-span-2"
          :aria-label="h('all')"
          @change="load()"
        >
          <option :value="undefined">{{ h('all') }}</option>
          <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }} · #{{ a.id }}</option>
        </select>
        <input
          v-model="term"
          type="search"
          maxlength="80"
          :placeholder="h('query')"
          :aria-label="h('query')"
          class="field-control col-span-2 h-10 min-w-0 px-2"
        />
        <input
          v-model="start"
          type="date"
          :max="end || undefined"
          :aria-label="h('start')"
          class="field-control h-10 w-full min-w-0 px-1"
        />
        <input
          v-model="end"
          type="date"
          :min="start || undefined"
          :aria-label="h('end')"
          class="field-control h-10 w-full min-w-0 px-1"
        />
        <Button type="submit" :disabled="busy">{{ t('common.search') }}</Button>
        <Button type="button" variant="outline" @click="reset">{{ h('clear') }}</Button>
      </form>
      <p v-if="busy" role="status">{{ t('common.loading') }}</p>
      <p v-else-if="failed" role="alert" class="text-destructive">{{ h('failed') }}</p>
      <template v-else-if="result">
        <p v-if="mismatch" role="alert" class="text-destructive">{{ h('check') }}</p>
        <p v-if="!result.rows.length" class="p-4 text-center text-muted-foreground">
          {{ t('externalCustomers.noResults') }}
        </p>
        <details v-for="(r, i) in result.rows" :key="i" class="rounded-xl border [overflow-wrap:anywhere]">
          <summary class="cursor-pointer p-3">
            <strong>{{ r.doc }}</strong>
            · {{ h(r.kind) }}
            <span v-if="r.unsettled" class="text-amber-700">{{ h('open') }}</span>
            <div class="mt-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
              <span>
                {{ r.day }} · {{ r.name }}
                <template v-if="r.boxes != null">· {{ r.boxes }} {{ t('orders.colBoxes') }} · {{ r.sqm }} m²</template>
              </span>
              <strong v-if="account && r.amount != null" class="text-sm text-foreground">
                {{ r.kind === 'statement' ? h('closing') : '' }} {{ money(r.amount) }}
              </strong>
              <strong v-else-if="r.usd != null" class="text-sm text-foreground">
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
                  · {{ [l.grade, l.color, l.spec].filter(Boolean).join(' · ') }}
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
            <template v-else-if="r.lines">
              <p>{{ r.lines.from }} – {{ r.day }} · {{ r.lines.date }}</p>
              <div v-for="k in fields" :key="k" class="flex justify-between">
                <span>{{ h(k) }}</span>
                <strong>{{ money(r.lines[k]) }}</strong>
              </div>
              <p v-for="d in r.lines.docs" :key="d.doc" class="border-t pt-1">
                {{ d.day }} · {{ d.doc }} · {{ money(d.amount) }}
              </p>
            </template>
            <p v-else>
              {{ r.day }} · {{ h(r.kind) }} · {{ r.doc }}
              <strong v-if="r.amount != null">{{ money(r.amount) }}</strong>
            </p>
          </div>
        </details>
      </template>
    </div>
    <template #footer>
      <Button variant="outline" :disabled="busy || page === 1" @click="load(page - 1)">
        {{ t('externalCustomers.previous') }}
      </Button>
      <span>{{ page }}</span>
      <Button variant="outline" :disabled="busy || !result?.more" @click="load(page + 1)">
        {{ t('externalCustomers.next') }}
      </Button>
    </template>
  </Dialog>
</template>

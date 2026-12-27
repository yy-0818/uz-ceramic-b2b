<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { isAdjustment, needsDidox } from '@/lib/salesGrid'
import ArchiveRepeat from './ArchiveRepeat.vue'
import type { Entry } from '@/lib/financeHistory'
import { RefreshCw, PackageCheck } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useI18n } from '@/lib/i18n'
import { compareSnapshots, currentInvoice, useFulfillmentWords, type Fulfillment } from '@/lib/fulfillment'
const props = defineProps<{
  source?: Entry
  ordered?: import('@/composables/useOrders').OrderItemRow[]
  order?: string
  doc?: string
  customer?: number
  finance?: boolean
  model?: string
}>()
const emit = defineEmits<{ unavailable: []; snapshot: [value: Fulfillment | undefined, pending: boolean] }>()
const { appUser, account } = useAuth(),
  { t, locale } = useI18n(),
  w = useFulfillmentWords()
const state = ref<'legacy' | 'unknown' | 'current'>('legacy'),
  busy = ref(false),
  f = ref<Fulfillment>()
const changes = ref<ReturnType<typeof compareSnapshots>>()
function withdraw() {
  state.value = 'unknown'
  changes.value = undefined
  set()
  emit('unavailable')
}
const matches = (name: string) => !props.model || props.model.trim().toUpperCase() === name.trim().toUpperCase()
const items = computed(() => f.value?.lines.filter((i) => matches(i.model)))
const originalDelta = computed(() => {
  if (
    !items.value ||
    items.value.some((l) => !l.model) ||
    !props.ordered?.length ||
    props.ordered.some((i) => !i.product?.model)
  )
    return []
  const totals = new Map<string, { model: string; before: number; after: number }>()
  function add(model: string, boxes: number, side: 'before' | 'after') {
    const k = model.trim().toUpperCase()
    const row = totals.get(k) ?? { model, before: 0, after: 0 }
    row[side] += Number(boxes)
    totals.set(k, row)
  }
  props.ordered.forEach((i) => add(i.product!.model, i.boxes, 'before'))
  items.value.forEach((i) => add(i.model, i.boxes, 'after'))
  return [...totals.values()].filter((i) => i.before !== i.after)
})
const repeat = computed<Entry | undefined>(() => {
  const r = props.source
  if (!r || props.finance || r.kind !== 'sale' || state.value === 'unknown' || busy.value) return
  if (!f.value) return r
  if (!items.value?.length) return
  return {
    ...r,
    lines: items.value.map(({ model, grade, color, boxes }) => ({ model, grade, color, boxes, spec: '', sqm: 0 })),
  }
})
const returned = computed(() => f.value?.returns.filter((i) => matches(i.model)))
const sorted = computed(() => f.value?.invoices.slice().sort((a, b) => Number(b.current) - Number(a.current)))
let generation = 0,
  rev = 0,
  last = 0,
  timer: number
function set(value?: Fulfillment) {
  f.value = value
  emit('snapshot', value, state.value === 'unknown')
}
async function read() {
  if (busy.value || (props.source && isAdjustment(props.source))) return
  if (!appUser.value || (account.value?.status && account.value.status !== 'active')) return withdraw()
  const ticket = ++generation
  busy.value = true
  last = Date.now()
  try {
    const r = await invokeCustomerService<{ availability?: string; snapshot?: Fulfillment }>({
      action: props.finance ? 'statement' : 'history',
      mode: props.finance ? 'ledger' : props.source?.kind === 'sale' ? 'sales' : 'orders',
      customer: props.customer,
      fulfillment: { order: props.order, doc: props.doc },
    })
    if (ticket !== generation) return
    if (r.availability === 'legacy' || (!r.availability && !rev && !r.snapshot && ('rows' in r || 'accounts' in r))) {
      if (rev) return withdraw()
      state.value = 'legacy'
      set()
      return
    }
    const v = r.snapshot
    if (
      r.availability !== 'current' ||
      !v ||
      v.revision < rev ||
      (!props.order && (props.doc !== v.doc || props.customer !== v.customer))
    )
      throw Error()
    if (f.value && f.value.customer !== v.customer) changes.value = { changed: ['owner'], deltas: [] }
    else if (f.value) {
      const diff = compareSnapshots(f.value, v)
      if (diff.changed.length) changes.value = diff
    }
    rev = v.revision
    state.value = 'current'
    set(v)
  } catch {
    if (ticket === generation) {
      withdraw()
    }
  } finally {
    if (ticket === generation) busy.value = false
  }
}
watch(
  () => [
    props.order,
    props.doc,
    props.customer,
    props.finance,
    props.model,
    appUser.value?.id,
    appUser.value?.account_id,
    appUser.value?.role,
    appUser.value?.staff_permissions,
    account.value?.can_view_prices,
    account.value?.can_view_balance,
    account.value?.status,
  ],
  (_, previous) => {
    generation++
    rev = 0
    busy.value = false
    changes.value = undefined
    state.value = 'unknown'
    // Keep the authorized order snapshot on first paint only. Withdraw on scope changes.
    if (!props.order || previous !== undefined) set()
    void read()
  },
  { immediate: true, flush: 'sync' },
)
function resume() {
  if (!document.hidden && Date.now() - last >= 30000) void read()
}
onMounted(() => {
  timer = window.setInterval(() => {
    if (!document.hidden && state.value !== 'legacy') void read()
  }, 120000)
  document.addEventListener('visibilitychange', resume)
})
onBeforeUnmount(() => {
  generation++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', resume)
})
const pullEnabled = onPageRefresh(
  async () => {
    await read()
    return state.value !== 'unknown'
  },
  { section: true, when: () => !props.source || !isAdjustment(props.source), busy: () => busy.value },
)
</script>
<template>
  <section
    v-if="f || (!source && (!order || (state === 'unknown' && !busy)))"
    class="fulfillment min-w-0 rounded-xl border bg-card text-card-foreground text-sm tabular-nums [overflow-wrap:anywhere]"
    :aria-busy="busy"
  >
    <header v-if="!source" class="flex items-center gap-2 px-3 min-h-11">
      <PackageCheck v-if="!order" class="size-4 text-primary shrink-0" />
      <b v-if="!order">{{ w('title') }}</b>
      <span v-if="f" class="text-xs text-muted-foreground">
        <span class="sr-only sm:not-sr-only">v{{ f.revision }} ·</span>
        <time :datetime="f.updated" :title="'v' + f.revision">
          {{ new Date(f.updated).toLocaleDateString(locale) }}
        </time>
      </span>
      <span v-else class="text-xs text-muted-foreground">
        {{ busy ? t('common.loading') : w(state === 'legacy' ? 'legacy' : 'hidden') }}
      </span>
      <button
        v-if="!pullEnabled"
        type="button"
        :aria-label="w('retry')"
        :title="w('retry')"
        :disabled="busy"
        @click="read"
        class="ml-auto grid place-items-center min-w-10 min-h-10 rounded-lg hover:bg-muted text-primary"
      >
        <RefreshCw class="size-4" />
      </button>
    </header>
    <div v-if="f" class="px-3 py-2 space-y-2">
      <div v-if="!source" class="flex flex-wrap items-center justify-between gap-1">
        <strong>{{ f.name }}</strong>
        <span class="text-xs text-muted-foreground">{{ f.doc }}</span>
      </div>
      <p v-if="order" class="text-xs text-muted-foreground">{{ w('original') }}</p>
      <div
        v-if="!source && changes"
        role="status"
        class="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs space-y-1"
      >
        <b class="text-primary">{{ w('changed') }}</b>
        <span v-for="kind in changes.changed" :key="kind">· {{ w(kind) }}</span>
        <div v-for="d in changes.deltas" :key="d.name" class="flex justify-between flex-wrap gap-1">
          <span>{{ d.name }}</span>
          <strong>{{ d.before }} → {{ d.after }} {{ t('customer.catalog.box') }}</strong>
        </div>
      </div>
      <details v-if="originalDelta.length" :open="!changes" class="text-xs">
        <summary class="cursor-pointer py-1 text-primary font-medium">
          {{ w('compared') }} · {{ originalDelta.length }}
        </summary>
        <div v-for="d in originalDelta" :key="d.model" class="flex flex-wrap justify-between gap-1 py-0.5">
          <span>{{ d.model }}</span>
          <b>{{ d.before }} → {{ d.after }} {{ t('customer.catalog.box') }}</b>
        </div>
      </details>
      <div v-if="!source" class="rounded-lg bg-primary/5 px-3 py-2 space-y-1">
        <b class="text-xs text-primary">{{ w('actual') }}</b>
        <div v-for="l in items" :key="l.id" class="flex flex-wrap justify-between gap-1">
          <span>{{ [l.model || '—', l.grade, l.color].filter(Boolean).join(' · ') }}</span>
          <b>
            {{ l.boxes }} {{ t('customer.catalog.box') }}
            <small v-if="l.price != null && l.currency === 'USD' && account?.can_view_prices !== false">
              · {{ l.price }} {{ l.currency }}
            </small>
          </b>
        </div>
        <p v-if="!items?.length">—</p>
      </div>
      <div v-if="returned?.length">
        <b class="text-xs text-muted-foreground">{{ w('returns') }}</b>
        <div v-for="r in returned" :key="r.id" class="flex flex-wrap justify-between gap-1">
          <span>{{ [r.doc, r.model || '—', r.grade, r.color].filter(Boolean).join(' · ') }}</span>
          <b>−{{ r.boxes }} {{ t('customer.catalog.box') }}</b>
        </div>
      </div>
      <div v-if="!source || needsDidox(source)" class="space-y-1">
        <div class="flex justify-between items-center">
          <b class="mr-auto">Didox</b>
          <strong class="text-xs" :class="currentInvoice(f) === 'rejected' ? 'text-destructive' : 'text-primary'">
            {{ w(currentInvoice(f)) }}
          </strong>
          <button
            v-if="source && !pullEnabled"
            type="button"
            class="grid size-10 place-items-center rounded-lg text-primary hover:bg-muted"
            :disabled="busy"
            :aria-label="w('retry')"
            :title="w('retry')"
            @click="read"
          >
            <RefreshCw class="size-4" />
          </button>
        </div>
        <div
          v-for="i in sorted"
          :key="i.id"
          class="flex items-center flex-wrap gap-2 text-xs"
          :class="{ 'text-muted-foreground': !i.current }"
        >
          <span>{{ w(i.current ? 'current' : 'old') }} · {{ i.number }}</span>
          <span v-if="i.replacement && i.state !== 'reissued'">{{ w('reissued') }}</span>
          <b
            class="ml-auto px-2 py-1 rounded-md bg-muted"
            :class="i.current ? (['rejected', 'void'].includes(i.state) ? 'text-destructive' : 'text-primary') : ''"
          >
            {{ w(i.state) }}
          </b>
        </div>
      </div>
    </div>
  </section>
  <ArchiveRepeat v-if="repeat" :row="repeat" />
</template>

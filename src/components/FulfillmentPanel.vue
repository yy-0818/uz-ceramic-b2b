<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import ArchiveRepeat from './ArchiveRepeat.vue'
import type { Entry } from '@/lib/financeHistory'
import { RefreshCw, PackageCheck } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useI18n } from '@/lib/i18n'
import { useFulfillmentWords, type Fulfillment } from '@/lib/fulfillment'
const props = defineProps<{
  source?: Entry
  order?: string
  doc?: string
  customer?: number
  finance?: boolean
  model?: string
}>()
const emit = defineEmits<{ snapshot: [value: Fulfillment | undefined, pending: boolean] }>()
const { appUser, account } = useAuth(),
  { t, locale } = useI18n(),
  w = useFulfillmentWords()
const state = ref<'legacy' | 'unknown' | 'current'>('legacy'),
  busy = ref(false),
  f = ref<Fulfillment>()
const matches = (name: string) => !props.model || props.model.trim().toUpperCase() === name.trim().toUpperCase()
const items = computed(() => f.value?.lines.filter((i) => matches(i.model)))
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
  if (busy.value || !appUser.value) return
  const ticket = ++generation
  busy.value = true
  last = Date.now()
  try {
    const r = await invokeCustomerService<{ availability?: string; snapshot?: Fulfillment }>({
      action: props.finance ? 'statement' : 'history',
      mode: props.finance ? 'ledger' : 'orders',
      customer: props.customer,
      fulfillment: { order: props.order, doc: props.doc },
    })
    if (ticket !== generation) return
    if (!r.availability || r.availability === 'legacy') {
      state.value = rev ? 'unknown' : 'legacy'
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
    rev = v.revision
    state.value = 'current'
    set(v)
  } catch {
    if (ticket === generation) {
      state.value = 'unknown'
      set()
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
    appUser.value?.id,
    appUser.value?.account_id,
    appUser.value?.role,
    appUser.value?.staff_permissions,
    account.value?.can_view_prices,
    account.value?.can_view_balance,
    account.value?.status,
  ],
  () => {
    generation++
    rev = 0
    busy.value = false
    state.value = 'legacy'
    set()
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
</script>
<template>
  <section
    class="fulfillment min-w-0 rounded-xl border bg-card text-card-foreground text-sm tabular-nums [overflow-wrap:anywhere]"
    :aria-busy="busy"
  >
    <header class="flex items-center gap-2 px-3 min-h-11">
      <PackageCheck class="size-4 text-primary shrink-0" />
      <b>{{ w('title') }}</b>
      <span v-if="f" class="text-xs text-muted-foreground">
        v{{ f.revision }} · {{ new Date(f.updated).toLocaleDateString(locale) }}
      </span>
      <span v-else class="text-xs text-muted-foreground">
        {{ busy ? t('common.loading') : w(state === 'legacy' ? 'legacy' : 'unknown') }}
      </span>
      <button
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
    <div v-if="f" class="border-t px-3 py-2 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-1">
        <strong>{{ f.name }}</strong>
        <span class="text-xs text-muted-foreground">{{ f.doc }}</span>
      </div>
      <p v-if="order" class="text-xs text-muted-foreground">{{ w('original') }}</p>
      <div class="rounded-lg bg-primary/5 px-3 py-2 space-y-1">
        <b class="text-xs text-primary">{{ w('actual') }}</b>
        <div v-for="l in items" :key="l.id" class="flex flex-wrap justify-between gap-1">
          <span>{{ l.model }} · {{ l.grade }} · {{ l.color }}</span>
          <b>
            {{ l.boxes }} {{ t('customer.catalog.box') }}
            <small v-if="l.price != null">· {{ l.price }} {{ l.currency }}</small>
          </b>
        </div>
        <p v-if="!items?.length">—</p>
      </div>
      <div v-if="returned?.length">
        <b class="text-xs text-muted-foreground">{{ w('returns') }}</b>
        <div v-for="r in returned" :key="r.id" class="flex flex-wrap justify-between gap-1">
          <span>{{ r.doc }} · {{ r.model }}</span>
          <b>−{{ r.boxes }} {{ t('customer.catalog.box') }}</b>
        </div>
      </div>
      <div class="border-t pt-2 space-y-1">
        <b>Didox</b>
        <span v-if="!f.invoices.some((i) => i.current)" class="ml-2 text-muted-foreground">{{ w('unknown') }}</span>
        <div
          v-for="i in sorted"
          :key="i.id"
          class="flex items-center flex-wrap gap-2 text-xs"
          :class="{ 'text-muted-foreground': !i.current }"
        >
          <span>{{ w(i.current ? 'current' : 'old') }} · {{ i.number }}</span>
          <span v-if="i.replacement">{{ w('reissued') }}</span>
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

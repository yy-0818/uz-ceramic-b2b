<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { History, ChevronDown } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { accessible } from '@/lib/staffPermissions'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useI18n } from '@/lib/i18n'
import { useArchiveWords } from '@/lib/archiveWords'
import { archiveStats, exactHistory } from '@/lib/purchaseArchive'
import type { Entry, Result } from '@/lib/financeHistory'
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { useFulfillmentWords } from '@/lib/fulfillment'
import FulfillmentPanel from './FulfillmentPanel.vue'
import { useLedgerRefresh } from '@/lib/useLedgerRefresh'
const props = defineProps<{ compact?: boolean; model?: string; start?: string; end?: string }>()
const { appUser, account } = useAuth(),
  { t } = useI18n(),
  w = useArchiveWords()
const visible = computed(() => appUser.value && accessible(appUser.value, '/orders'))
const open = ref(false),
  busy = ref(false),
  failed = ref(false),
  more = ref(false),
  rows = ref<Entry[]>([])
let token = 0,
  page = 1
watch(
  () => [
    appUser.value?.id,
    appUser.value?.role,
    appUser.value?.account_id,
    appUser.value?.staff_permissions,
    account.value?.status,
    account.value?.can_view_prices,
    visible.value,
    props.model,
    props.start,
    props.end,
  ],
  () => {
    shown.value.clear()
    token++
    rows.value = []
    page = 1
    open.value = false
    busy.value = failed.value = more.value = false
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => token++)
const shown = ref(new Set<string>())
function toggleRecord(e: Event, key: string) {
  if ((e.currentTarget as HTMLDetailsElement).open) shown.value.add(key)
  else shown.value.delete(key)
}
const deskMobile = onDeskRefresh(
  async () => {
    if (!open.value) return true
    if (busy.value) return false
    await load(true)
    return !failed.value
  },
  { panel: 'purchaseHistory', ready: () => !open.value || (!busy.value && !failed.value) },
)
useLedgerRefresh(() => {
  if (open.value && !busy.value) void load(true)
})
async function load(refresh = false) {
  if (busy.value || !visible.value) return
  const id = ++token
  let cursor = refresh ? 1 : page
  const limit = refresh ? Math.max(1, page - 1) : 4
  const batch: Entry[] = []
  let next = false
  busy.value = true
  hiddenHistory.value = false
  failed.value = false
  try {
    for (let n = 0; n < limit; n++) {
      const result = await invokeCustomerService<Result>({
        action: 'history',
        mode: 'orders',
        search: props.model || '',
        start: props.start || undefined,
        end: props.end || undefined,
        page: cursor,
      })
      if (id !== token) return
      if (!Array.isArray(result.rows) || (!result.rows.length && result.more)) throw Error()
      const added = exactHistory(result, props.model).filter((r) => ['sale', 'return'].includes(r.kind))
      batch.push(...added)
      cursor++
      next = result.more
      if (!next) break
    }
    if (refresh) {
      rows.value = batch
    } else rows.value.push(...batch)
    page = cursor
    more.value = next
  } catch {
    if (id === token) {
      failed.value = true
      if (refresh) {
        rows.value = []
        page = 1
        more.value = false
      }
    }
  } finally {
    if (id === token) busy.value = false
  }
}
function toggle() {
  open.value = !open.value
  if (open.value) {
    rows.value = []
    page = 1
    more.value = false
    void load()
  } else {
    shown.value.clear()
    token++
    busy.value = false
  }
}
const stats = computed(() => archiveStats(rows.value))
const months = computed(() => {
  const groups = new Map<string, Entry[]>()
  for (const r of rows.value) {
    const m = r.day.slice(0, 7)
    if (!groups.has(m)) groups.set(m, [])
    groups.get(m)!.push(r)
  }
  return Array.from(groups, ([month, records]) => ({ month, records, summary: archiveStats(records) }))
})
const hiddenHistory = ref(false)
const fulfillmentWord = useFulfillmentWords()
function withdrawHistory() {
  hiddenHistory.value = true
  token++
  shown.value.clear()
  rows.value = []
  page = 1
  more.value = busy.value = false
  failed.value = true
}
</script>
<template>
  <section
    v-if="visible"
    class="text-sm tabular-nums min-w-0 [overflow-wrap:anywhere]"
    :class="compact ? 'contents' : 'rounded-xl border bg-card'"
  >
    <button
      type="button"
      class="flex items-center gap-2 text-primary font-semibold"
      :title="w('title')"
      :aria-label="compact ? w('title') : undefined"
      :class="compact ? 'size-6 justify-center rounded-md hover:bg-muted' : 'w-full min-h-11 px-3'"
      :aria-expanded="open"
      @click="toggle"
    >
      <History class="size-4" />
      <template v-if="!compact">
        {{ w('title') }}
        <span v-if="model">{{ model }}</span>
        <ChevronDown class="size-4 ml-auto transition-transform" :class="open && 'rotate-180'" />
      </template>
    </button>
    <div v-if="open" class="border-t p-3 space-y-3 basis-full order-last min-w-0">
      <p class="text-xs text-muted-foreground">{{ w('note') }}</p>
      <div v-if="rows.length" class="grid grid-cols-2 gap-2">
        <div class="rounded-lg bg-primary/5 p-2">
          <small>{{ w('sale') }} · {{ stats.sales }}</small>
          <b class="block text-primary">{{ stats.boxes }} {{ t('customer.catalog.box') }}</b>
          {{ Number(stats.area.toFixed(3)) }} m²
        </div>
        <div class="rounded-lg bg-muted p-2">
          <small>{{ w('returns') }} · {{ stats.returns }}</small>
          <b class="block">{{ stats.returned }} {{ t('customer.catalog.box') }}</b>
        </div>
      </div>
      <p v-if="stats.partial || more" class="text-xs text-muted-foreground">{{ t('desk.partial') }}</p>
      <div v-for="m in months" :key="m.month">
        <div class="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground py-2">
          <b>{{ m.month }}</b>
          {{ w('sale') }} {{ m.summary.boxes }} · {{ w('returns') }} {{ m.summary.returned }}
        </div>
        <details
          v-for="r in m.records"
          :key="JSON.stringify([r.customer, r.kind, r.doc, r.day])"
          @toggle="toggleRecord($event, JSON.stringify([r.customer, r.kind, r.doc, r.day]))"
          class="border-t py-2"
        >
          <summary class="cursor-pointer">
            <strong>{{ r.doc }}</strong>
            · {{ t('ledgerHistory.' + r.kind) }} · {{ r.boxes ?? '—' }} {{ t('customer.catalog.box') }}
            <small class="block text-muted-foreground">{{ r.day }} · {{ r.name }}</small>
          </summary>
          <FulfillmentPanel
            @unavailable="withdrawHistory"
            :source="r"
            v-if="shown.has(JSON.stringify([r.customer, r.kind, r.doc, r.day]))"
            :customer="r.customer"
            :doc="r.doc"
            :model="model"
          />
          <template v-if="Array.isArray(r.lines)">
            <p v-for="(l, j) in r.lines" :key="j" class="py-1">
              {{ l.model }} · {{ gradeLabel(l.grade) }} · {{ shadeLabel(l.color || '', t) }} · {{ l.boxes ?? '—' }}
              {{ t('customer.catalog.box') }}
            </p>
          </template>
        </details>
      </div>
      <div v-loading-surface v-if="busy" class="rounded-lg h-16 bg-muted loading-placeholder" />
      <p v-else-if="failed" role="alert">{{ hiddenHistory ? fulfillmentWord('hidden') : t('ledgerHistory.failed') }}</p>
      <p v-else-if="!rows.length && !more">{{ t('externalCustomers.noResults') }}</p>
      <button v-if="!busy && (failed ? !deskMobile : more)" type="button" class="min-h-11 text-primary" @click="load()">
        {{ failed ? t('common.refresh') : w('more') }}
      </button>
    </div>
  </section>
</template>

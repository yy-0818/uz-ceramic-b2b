<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronUp,
  Clock3,
  RefreshCw,
  Search,
  CheckCheck,
  ListChecks,
  Truck,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { type OrderRow, useOrders } from '@/composables/useOrders'
import { shadeLabel } from '@/lib/shadeLabel'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
type Kind = 'review' | 'follow' | 'ship' | 'processing' | 'waiting' | 'dispatch'
type Row = { id: string; order_no: string; customer: string; created_at: string; kind: Kind; age_hours: number }
type Result = { parties?: string[]; counts: Partial<Record<Kind, number>>; total: number; rows: Row[]; at: string }
const props = defineProps<{
  progress: boolean
  admin: boolean
  ship: boolean
  child: boolean
  full: boolean
  mobile: boolean
  compact: boolean
  tick: number
  summaryOnly?: boolean
}>()
const emit = defineEmits<{ summary: [n: number | null, at: string]; collapse: [] }>()
const { t, locale } = useI18n()
const route = useRoute(),
  router = useRouter()
const kinds = computed<Kind[]>(() =>
  props.progress
    ? props.child
      ? ['waiting', 'processing', 'dispatch']
      : ['processing', 'dispatch']
    : props.admin
      ? props.ship
        ? ['follow', 'ship']
        : ['follow']
      : ['review'],
)
const title = computed(() =>
  t(props.progress ? 'desk.progress' : props.full ? 'desk.openTasks' : props.admin ? 'desk.team' : 'desk.mine'),
)
const base = computed(() => (props.progress ? 'progress' : props.admin ? '' : 'review'))
const selected = computed(() => (props.full ? kinds.value.find((k) => route.query.kind === k) : undefined))
const read = (key: string) => (props.full && typeof route.query[key] === 'string' ? String(route.query[key]) : '')
const query = ref(read('q'))
const page = computed(() => Math.max(0, Math.min(1000000, parseInt(read('page')) || 0)))
const limit = computed(() => (props.full ? (read('limit') === '20' ? 20 : 10) : props.mobile ? 2 : 4))
const hours = computed(() => ([24, 48].includes(+read('hours')) ? +read('hours') : 0))
const params = computed(() => ({
  p_kind: selected.value ?? base.value,
  p_query: read('q').slice(0, 100),
  p_page: page.value,
  p_limit: props.summaryOnly ? 1 : limit.value,
  p_hours: hours.value,
  p_newest: read('newest') === '1',
  p_party: read('party') || null,
}))
function change(patch: Record<string, string | undefined>) {
  const next = { ...route.query, page: undefined, ...patch }
  void router.replace({ query: next })
}
function center(kind?: Kind) {
  return { path: '/workspace', query: { view: props.progress ? 'progress' : 'tasks', kind } }
}
const data = ref<Result>(),
  failed = ref(false),
  busy = ref(false)
const parties = ref<string[]>([])
const total = computed(() => kinds.value.reduce((n, k) => n + (data.value?.counts[k] ?? 0), 0))
const detail = ref<OrderRow | null>(),
  active = ref<Row>(),
  pending = ref(false)
const { fetchById } = useOrders(() => props.child)
let seq = 0,
  detailSeq = 0
function close() {
  active.value = undefined
  detailSeq++
}
async function show(row: Row) {
  const id = ++detailSeq
  active.value = row
  detail.value = null
  pending.value = true
  try {
    const result = await fetchById(row.id)
    if (id === detailSeq) detail.value = result
  } catch {
    /* leave link to the authoritative detail page */
  } finally {
    if (id === detailSeq) pending.value = false
  }
}
async function refresh() {
  const id = ++seq
  busy.value = true
  try {
    const r = await (supabase as any).rpc('workspace_queue', params.value)
    if (id !== seq) return
    if (r.error || !Array.isArray(r.data?.rows) || !r.data.counts) throw Error()
    data.value = r.data
    parties.value = r.data.parties ?? []
    failed.value = false
    emit('summary', total.value, r.data.at)
    if (active.value) {
      const row = data.value?.rows.find((x) => x.id === active.value?.id)
      if (row) void show(row)
      else close()
    }
    if (page.value && page.value * limit.value >= r.data.total)
      change({ page: String(Math.max(0, Math.ceil(r.data.total / limit.value) - 1)) })
  } catch {
    if (id === seq) {
      failed.value = true
      if (!data.value) emit('summary', null, '')
    }
  } finally {
    if (id === seq) busy.value = false
  }
}
watch(
  params,
  (now, old) => {
    if (JSON.stringify(now) === JSON.stringify(old)) return
    data.value = undefined
    close()
    query.value = read('q')
    void refresh()
  },
  { immediate: true },
)
watch(() => props.tick, refresh)
onBeforeUnmount(() => {
  seq++
  detailSeq++
  clearTimeout(timer)
})
let timer: ReturnType<typeof setTimeout>
function search() {
  clearTimeout(timer)
  timer = setTimeout(() => change({ q: query.value.trim() || undefined }), 300)
}
const list = ref<HTMLElement>()
function navigate(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (!step) return
  event.preventDefault()
  list.value?.querySelectorAll('button')[index + step]?.focus()
}
function stamp(date: string) {
  return new Date(date).toLocaleString(locale.value, {
    timeZone: 'Asia/Tashkent',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
function back() {
  void router.push('/workspace')
}
const scrollKey = computed(() => 'tp-queue:' + route.fullPath)
watch(data, async (value, old) => {
  if (value && !old && props.full) {
    await nextTick()
    try {
      const y = sessionStorage.getItem(scrollKey.value)
      if (y) {
        window.scrollTo(0, +y)
        sessionStorage.removeItem(scrollKey.value)
      }
    } catch {
      /* Optional scroll restoration */
    }
  }
})
function remember() {
  try {
    if (props.full) sessionStorage.setItem('tp-queue:' + route.fullPath, String(window.scrollY))
  } catch {
    /* Optional scroll restoration */
  }
}
</script>
<template>
  <Card v-if="!summaryOnly" class="queue overflow-hidden min-w-0">
    <div class="flex gap-2 items-center px-3 py-2 flex-wrap">
      <button v-if="full" class="p-2" @click="back" :aria-label="t('common.back')"><ArrowLeft class="size-5" /></button>
      <component :is="progress ? Truck : ListChecks" class="text-primary size-5" />
      <h2 class="font-semibold flex-1">{{ title }}</h2>
      <strong v-if="data" class="rounded-full bg-accent text-primary px-2 text-sm tabular-nums">{{ total }}</strong>
      <button
        v-if="full || failed"
        class="p-2 text-muted-foreground"
        :aria-label="t('common.refresh')"
        @click="refresh"
      >
        <RefreshCw class="size-4" :class="{ 'animate-spin': busy }" />
      </button>
      <RouterLink v-if="!full" class="flex items-center py-2 text-sm text-primary font-medium" :to="center()">
        {{ t('desk.total') }}
        <ChevronRight class="size-4" />
      </RouterLink>
      <button
        v-if="!full"
        class="text-muted-foreground p-2"
        :aria-label="t('desk.fold') + title"
        @click="emit('collapse')"
      >
        <ChevronUp class="size-4" />
      </button>
    </div>
    <div v-if="full" class="flex flex-wrap gap-2 px-3 pb-3">
      <label class="flex flex-1 gap-2 items-center px-3 border rounded-xl min-w-[12rem] min-h-11">
        <Search class="size-4" />
        <input
          v-model="query"
          maxlength="100"
          type="search"
          class="w-full bg-transparent min-w-0"
          :aria-label="t('desk.searchTasks')"
          :placeholder="t('desk.searchTasks')"
          @input="search"
          @keydown.enter="search"
        />
      </label>
      <select
        v-if="!child && (parties.length > 1 || read('party'))"
        class="bg-card border rounded-xl px-2 text-sm min-h-11 max-w-full md:max-w-48"
        :aria-label="t(admin ? 'inventory.customer' : 'desk.pickup')"
        :value="read('party')"
        @change="change({ party: ($event.target as HTMLSelectElement).value || undefined })"
      >
        <option value="">{{ t(admin ? 'inventory.customer' : 'desk.pickup') }} · {{ t('desk.total') }}</option>
        <option v-for="party in parties" :key="party" :value="party">{{ party }}</option>
      </select>
      <select
        class="bg-card border rounded-xl px-2 text-sm min-h-11"
        :value="hours"
        :aria-label="t('desk.since')"
        @change="change({ hours: ($event.target as HTMLSelectElement).value })"
      >
        <option value="0">{{ t('desk.since') }} · {{ t('desk.total') }}</option>
        <option v-for="n in [24, 48]" :key="n" :value="n">{{ n }} {{ t('desk.orderAge') }}</option>
      </select>
      <Button variant="outline" @click="change({ newest: params.p_newest ? undefined : '1' })">
        {{ t(params.p_newest ? 'desk.newest' : 'desk.oldest') }}
      </Button>
    </div>
    <div v-if="kinds.length > 1 && (full || total)" class="flex flex-wrap gap-2 px-3 pb-3" :class="{ metrics: !full }">
      <button v-if="full" class="chip" :aria-pressed="!selected" @click="change({ kind: undefined })">
        {{ t('desk.total') }}
      </button>
      <button
        v-for="k in kinds"
        :key="k"
        class="chip"
        :aria-pressed="full && selected === k"
        @click="full ? change({ kind: k }) : router.push(center(k))"
      >
        <span>{{ t('desk.' + k) }}</span>
        <b class="tabular-nums">{{ data ? (data.counts[k] ?? 0) : '—' }}</b>
      </button>
    </div>
    <div v-if="failed" role="alert" class="px-4 pb-3 text-sm text-destructive">
      {{ t('orders.slow') }}
      <span v-if="data">{{ t('desk.updated') }} {{ stamp(data.at) }}</span>
    </div>
    <div v-if="!data && busy" class="m-3 h-12 bg-muted animate-pulse rounded-xl" :aria-label="t('common.loading')" />
    <div
      v-if="data && !data.rows.length && !failed"
      class="flex items-center gap-2 text-sm text-muted-foreground px-4 pb-3"
    >
      <CheckCheck class="size-4 text-primary" />
      {{ t(total ? 'desk.noMatch' : progress ? 'desk.emptyProgress' : 'desk.doneTasks') }}
    </div>
    <div v-if="data" ref="list">
      <button
        v-for="(row, i) in data.rows"
        :key="row.id"
        class="flex border-t w-full items-center gap-2 text-left px-3 hover:bg-accent focus-visible:bg-accent"
        :class="compact ? 'py-1.5' : 'py-3'"
        @click="show(row)"
        @keydown="navigate($event, i)"
      >
        <span class="flex-1 min-w-0">
          <b class="block text-sm font-semibold tabular-nums">{{ row.order_no }}</b>
          <span class="block text-xs text-muted-foreground">
            {{ row.customer || '—' }} · {{ stamp(row.created_at) }}
          </span>
        </span>
        <span class="grid justify-items-end gap-1 max-w-[43%] text-right">
          <span class="text-xs font-medium text-primary">{{ t('desk.' + row.kind) }}</span>
          <span
            v-if="row.age_hours >= 24"
            class="flex gap-1 text-xs items-center"
            :class="row.age_hours >= 48 ? 'text-destructive' : 'text-amber-800 dark:text-amber-300'"
          >
            <Clock3 class="size-3 shrink-0" />
            {{ t('desk.hours', { n: row.age_hours }) }}
          </span>
        </span>
        <ChevronRight class="size-4 text-muted-foreground shrink-0" />
      </button>
    </div>
    <div v-if="full && data" class="flex flex-wrap items-center gap-2 p-3 border-t text-sm">
      <span class="mr-auto tabular-nums">
        {{ data.total ? 1 + page * limit : 0 }}–{{ Math.min((page + 1) * limit, data.total) }} / {{ data.total }}
      </span>
      <select
        class="bg-card border rounded-lg p-2"
        :value="limit"
        :aria-label="t('desk.perPage')"
        @change="change({ limit: ($event.target as HTMLSelectElement).value })"
      >
        <option>10</option>
        <option>20</option>
      </select>
      <Button
        variant="outline"
        :disabled="!page"
        :aria-label="t('inventory.prev')"
        @click="change({ page: String(page - 1) })"
      >
        <ArrowLeft class="size-4" />
      </Button>
      <Button
        variant="outline"
        :disabled="(page + 1) * limit >= data.total"
        :aria-label="t('inventory.next')"
        @click="change({ page: String(page + 1) })"
      >
        <ArrowRight class="size-4" />
      </Button>
    </div>
    <Dialog
      :open="!!active"
      :title="active?.order_no"
      :description="active?.customer"
      :bottom-sheet="mobile"
      :class="!mobile ? 'ml-auto h-full md:!rounded-r-none' : ''"
      @update:open="!$event && close()"
    >
      <div v-if="active" class="space-y-3">
        <p class="text-primary">{{ t('desk.' + active.kind) }} · {{ stamp(active.created_at) }}</p>
        <p v-if="pending">{{ t('common.loading') }}</p>
        <p v-else-if="!detail">{{ t('feedback.failed') }}</p>
        <div v-for="line in detail?.items" :key="line.id" class="border-t pt-3 flex justify-between gap-2 text-sm">
          <span>{{ line.product?.model }} · L{{ line.stock_level }} · {{ shadeLabel(line.color_code, t) }}</span>
          <b>{{ line.boxes }} {{ t('share.boxes') }}</b>
        </div>
        <RouterLink
          @click="remember"
          class="flex items-center justify-center gap-2 rounded-xl p-3 bg-primary text-primary-foreground"
          :to="'/orders/' + active.id"
        >
          {{ t('desk.openOrder') }}
          <ArrowRight class="size-4" />
        </RouterLink>
      </div>
    </Dialog>
  </Card>
</template>
<style scoped>
.metrics .chip {
  @apply flex flex-1 gap-1 items-center justify-between text-primary bg-accent/60 hover:bg-accent min-h-12;
}
.metrics .chip b {
  @apply text-xl leading-none;
}
.metrics .chip:nth-child(2) {
  @apply bg-muted text-foreground hover:bg-accent;
}

.chip {
  @apply text-xs rounded-xl bg-muted/60 px-3 py-2.5 text-left hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground;
}
.chip b {
  margin-inline-start: 4px;
}
</style>

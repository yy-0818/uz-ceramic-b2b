<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { computed, ref, watch, onBeforeUnmount, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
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
import { cn } from '@/lib/utils'
import { shadeLabel } from '@/lib/shadeLabel'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import Select from '@/components/ui/Select.vue'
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
  folded?: boolean
}>()
const emit = defineEmits<{ summary: [n: number | null, at: string]; toggle: [] }>()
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
const teamNewest = defineModel<boolean>('teamNewest', { default: false })
const newest = computed(() => (props.full ? read('newest') === '1' : props.admin && teamNewest.value))
const sortOptions = computed(
  () =>
    [
      { value: 'oldest', label: t('desk.oldest') },
      { value: 'newest', label: t('desk.newest') },
    ] as const,
)
const ageOptions = computed(() => [
  { value: 0, label: t('desk.anyAge') },
  ...[24, 48].map((value) => ({ value, label: value + ' ' + t('desk.orderAge') })),
])
const parties = ref<string[]>([])
const partyOptions = computed(() => {
  const current = read('party')
  const names = parties.value
  // A bookmarked customer may have no remaining tasks. Keep the filter visible and clearable.
  const choices = current && !names.includes(current) ? [current, ...names] : names
  return [
    { value: '', label: t(props.admin ? 'externalCustomers.allCustomers' : 'desk.allPickups') },
    ...choices.map((value) => ({ value, label: value })),
  ]
})
const showParty = computed(() => !props.child && (parties.value.length > 1 || !!read('party')))
const params = computed(() => ({
  p_kind: selected.value ?? base.value,
  p_query: read('q').slice(0, 100),
  p_page: page.value,
  p_limit: props.summaryOnly ? 1 : limit.value,
  p_hours: hours.value,
  p_newest: newest.value,
  p_party: read('party') || null,
}))
function change(patch: Record<string, string | undefined>) {
  clearTimeout(timer)
  const next = { ...route.query, q: query.value.trim() || undefined, page: undefined, ...patch }
  void router.replace({ query: next })
}
function sortBy(order?: string) {
  if (props.full) change({ newest: order === 'newest' ? '1' : undefined })
  else teamNewest.value = order === 'newest'
}
function center(kind?: Kind) {
  return {
    path: '/workspace',
    query: { view: props.progress ? 'progress' : 'tasks', kind, newest: newest.value ? '1' : undefined },
  }
}
const data = ref<Result>(),
  failed = ref(false),
  busy = ref(false)
const total = computed(() => kinds.value.reduce((n, k) => n + (data.value?.counts[k] ?? 0), 0))
const filtered = computed(() => !!(params.value.p_query || params.value.p_hours || params.value.p_party))
const canToggle = computed(() => !props.full && (props.folded || !props.mobile || total.value > 0 || failed.value))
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
    if (props.full || !old || old.p_newest === now.p_newest) data.value = undefined
    close()
    query.value = read('q')
    void refresh()
  },
  { immediate: true },
)
watch(() => props.tick, refresh)
onDeskRefresh(
  async () => {
    await refresh()
    return !failed.value && !busy.value
  },
  { panel: props.progress ? 'progress' : 'tasks', ready: () => !!data.value && !failed.value && !busy.value },
)
onBeforeUnmount(() => {
  seq++
  detailSeq++
  clearTimeout(timer)
})
let timer: ReturnType<typeof setTimeout>
function search() {
  clearTimeout(timer)
  timer = setTimeout(() => change({}), 300)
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
    <div class="queue-header flex items-center gap-1 px-3">
      <button
        v-if="full"
        class="grid size-11 -ml-2 shrink-0 place-items-center rounded-xl hover:bg-muted"
        @click="back"
        :aria-label="t('common.back')"
      >
        <ArrowLeft class="size-5" />
      </button>
      <h2 class="min-w-0 flex-1 font-semibold max-[359px]:text-sm" :class="{ 'text-sm': mobile && !full }">
        <component
          :is="canToggle ? 'button' : 'span'"
          class="flex min-h-12 w-full items-center gap-2 text-left"
          :aria-expanded="canToggle ? !folded : undefined"
          @click="canToggle && emit('toggle')"
        >
          <component
            v-if="!full || !mobile"
            :is="progress ? Truck : ListChecks"
            class="text-primary size-5 max-md:size-4 shrink-0"
          />
          <span class="min-w-0">{{ title }}</span>
          <strong
            v-if="data"
            class="shrink-0 whitespace-nowrap rounded-full bg-accent text-primary px-2 text-sm tabular-nums max-md:text-xs"
          >
            {{ full ? data.total : total }}
          </strong>
          <span v-else-if="mobile && !full && busy" role="status" :aria-label="t('common.loading')">
            <Skeleton class="h-4 w-7 rounded-full" />
          </span>
          <ChevronDown
            v-if="canToggle"
            class="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform"
            :class="{ 'rotate-180': !folded }"
          />
        </component>
      </h2>
      <Select
        v-if="full || (admin && !folded && total > 1)"
        :model-value="newest ? 'newest' : 'oldest'"
        :options="sortOptions"
        :aria-label="t('inventory.sort')"
        :title="t(newest ? 'desk.newest' : 'desk.oldest')"
        class="max-w-[46%] shrink-0 gap-1 border-transparent bg-transparent px-1.5 text-xs text-muted-foreground hover:bg-muted data-[state=open]:bg-accent data-[state=open]:text-primary"
        :class="newest ? 'text-primary bg-accent/60' : ''"
        @update:model-value="sortBy"
      >
        <template #selected="{ label }">
          <span class="flex items-center gap-1.5">
            <component :is="newest ? ArrowDownWideNarrow : ArrowUpNarrowWide" class="size-4 shrink-0" />
            <span class="sort-name truncate" :class="{ 'sort-compact': !full || locale !== 'zh' }">{{ label }}</span>
          </span>
        </template>
      </Select>
      <button
        v-if="!mobile && (full || failed)"
        class="p-2 text-muted-foreground"
        :aria-label="t('common.refresh')"
        @click="refresh"
      >
        <RefreshCw class="size-4" :class="{ 'animate-spin': busy }" />
      </button>
      <RouterLink
        v-if="!full"
        class="flex min-h-11 items-center pl-1.5 text-sm text-primary font-medium shrink-0 max-md:text-xs"
        :to="center()"
      >
        {{ t('desk.total') }}
        <ChevronRight class="size-4" />
      </RouterLink>
    </div>
    <div class="queue-body" :aria-hidden="folded" :inert="folded" :class="{ folded }">
      <div class="min-h-0 min-w-0 overflow-hidden">
        <div v-if="full" class="queue-filters grid grid-cols-2 md:flex gap-2 px-3 pb-3">
          <label
            class="field-control col-span-full flex flex-1 gap-2 items-center px-3 h-11 min-w-0 focus-within:border-primary/50"
          >
            <Search class="size-4 shrink-0 text-muted-foreground" />
            <input
              v-model="query"
              maxlength="100"
              type="search"
              class="w-full bg-transparent min-w-0 text-base md:text-sm placeholder:text-sm max-[359px]:placeholder:text-xs"
              :aria-label="t('desk.searchTasks')"
              :placeholder="t('desk.searchTasks')"
              @input="search"
              @keydown.enter="search"
            />
          </label>
          <Select
            v-if="showParty"
            :model-value="read('party')"
            :options="partyOptions"
            :class="read('party') ? 'queue-filter filter-active' : 'queue-filter'"
            :aria-label="t(admin ? 'inventory.customer' : 'desk.pickup')"
            :title="read('party') || partyOptions[0]?.label"
            @update:model-value="change({ party: $event || undefined })"
          />
          <Select
            :model-value="hours"
            :options="ageOptions"
            :class="cn('queue-filter', !showParty && 'col-span-full', hours && 'filter-active')"
            :aria-label="t('desk.since')"
            @update:model-value="change({ hours: $event ? String($event) : undefined })"
          />
        </div>
        <div v-if="kinds.length > 1 && (full || total)" class="mx-3 mb-3" :class="full ? 'queue-kinds' : 'metrics'">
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
            <b v-if="!filtered" class="tabular-nums">{{ data ? (data.counts[k] ?? 0) : '—' }}</b>
          </button>
        </div>
        <div v-if="failed" role="alert" class="px-4 pb-3 text-sm text-destructive">
          {{ t('orders.slow') }}
          <span v-if="data">{{ t('desk.updated') }} {{ stamp(data.at) }}</span>
        </div>
        <div
          v-loading-surface
          v-if="!data && busy && (full || !mobile)"
          role="status"
          class="m-3 h-12 bg-muted loading-placeholder rounded-xl"
          :aria-label="t('common.loading')"
        />
        <div
          v-if="data && !data.rows.length && !failed && (full || !mobile || total)"
          class="flex items-center gap-2 text-sm text-muted-foreground px-4 pb-3"
        >
          <CheckCheck class="size-4 text-primary" />
          {{ t(total ? 'desk.noMatch' : progress ? 'desk.emptyProgress' : 'desk.doneTasks') }}
        </div>
        <div v-if="data" ref="list" :class="{ 'queue-preview': !full && !mobile }">
          <button
            v-for="(row, i) in data.rows"
            :key="row.id"
            class="queue-row flex border-t w-full items-center gap-2 text-left px-3 hover:bg-accent focus-visible:bg-accent"
            :class="compact ? 'compact-row py-1.5' : 'py-3'"
            @click="show(row)"
            @keydown="navigate($event, i)"
          >
            <span class="queue-summary flex-1 min-w-0">
              <b class="block text-sm font-semibold tabular-nums">{{ row.order_no || '—' }}</b>
              <span class="queue-meta flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                <span class="queue-party max-w-full truncate" :title="row.customer">{{ row.customer || '—' }}</span>
                <time class="whitespace-nowrap" :datetime="row.created_at">
                  {{ row.created_at ? stamp(row.created_at) : '—' }}
                </time>
              </span>
            </span>
            <span class="queue-status grid justify-items-end gap-1 max-w-[43%] text-right">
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
          <span class="mr-auto tabular-nums text-muted-foreground text-xs">
            {{ data.total ? 1 + page * limit : 0 }}–{{ Math.min((page + 1) * limit, data.total) }} / {{ data.total }}
          </span>
          <Select
            :model-value="limit"
            :aria-label="t('desk.perPage')"
            :options="[
              { value: 10, label: '10' },
              { value: 20, label: '20' },
            ]"
            class="px-2.5 gap-1 tabular-nums"
            @update:model-value="change({ limit: String($event) })"
          />
          <Button
            size="icon"
            variant="outline"
            :disabled="!page"
            :aria-label="t('inventory.prev')"
            @click="change({ page: String(page - 1) })"
          >
            <ArrowLeft class="size-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            :disabled="(page + 1) * limit >= data.total"
            :aria-label="t('inventory.next')"
            @click="change({ page: String(page + 1) })"
          >
            <ArrowRight class="size-4" />
          </Button>
        </div>
      </div>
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
.queue-header {
  container-type: inline-size;
}
.queue-preview {
  container: queue-preview / inline-size;
}
@container queue-preview (min-width: 36rem) {
  .queue-row {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 7.25rem minmax(0, 1.15fr) 1rem;
    gap: 0.75rem;
    min-height: 3rem;
    padding-block: 0.25rem;
  }
  .queue-row.compact-row {
    min-height: 2.5rem;
    padding-block: 0.125rem;
  }
  .queue-summary,
  .queue-meta {
    display: contents;
  }
  .queue-party {
    font-size: 0.875rem;
  }
  .queue-meta time {
    font-variant-numeric: tabular-nums;
  }
  .queue-status {
    max-width: 100%;
    gap: 0.125rem;
  }
}
@container (max-width: 22rem) {
  .sort-compact {
    display: none;
  }
}
@container (max-width: 16rem) {
  .sort-name {
    display: none;
  }
}
.queue-body {
  display: grid;
  grid-template-rows: 1fr;
}
.queue-body.folded {
  grid-template-rows: 0fr;
  opacity: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .queue-body {
    transition:
      grid-template-rows 200ms ease-out,
      opacity 160ms;
  }
}
.queue-filters :deep(.queue-filter) {
  @apply px-2.5 gap-1 text-sm max-[359px]:text-xs max-[359px]:px-2;
}
.queue-filters :deep(.filter-active) {
  @apply bg-accent/60 border-primary/25 text-primary font-medium;
}
@media (min-width: 768px) {
  .queue-filters :deep(.queue-filter) {
    width: min(24%, 14rem);
  }
}
.metrics {
  @apply grid grid-flow-col auto-cols-fr gap-2;
}
.metrics .chip {
  @apply flex min-w-0 gap-1 items-center justify-between rounded-xl text-xs text-left font-medium px-3 py-2 text-primary bg-accent/60 hover:bg-accent min-h-12;
}
.metrics .chip b {
  @apply text-xl leading-none whitespace-nowrap;
}
.metrics .chip:nth-child(2) {
  @apply bg-muted text-foreground hover:bg-accent;
}
.queue-kinds {
  @apply flex items-stretch gap-1 bg-muted/70 rounded-xl p-1 md:w-fit;
}
.queue-kinds .chip {
  @apply flex min-w-0 items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground px-2 py-2 min-h-10 md:px-4 md:min-h-9 hover:text-primary motion-safe:transition-colors;
}
.queue-kinds .chip:not(:first-child) {
  @apply max-md:flex-1;
}
.queue-kinds .chip b {
  @apply whitespace-nowrap;
}
.queue-kinds .chip[aria-pressed='true'] {
  @apply bg-primary text-primary-foreground shadow-sm;
}
@media (max-width: 359px) {
  .queue-header button {
    gap: 0.25rem;
  }
  .queue-kinds .chip:not(:first-child) {
    @apply flex-col px-1 py-1;
  }
}
</style>

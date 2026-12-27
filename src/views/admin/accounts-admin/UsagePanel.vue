<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { Eye, ChevronDown, ChevronRight, RefreshCw, Search, SlidersHorizontal } from 'lucide-vue-next'
import Select from '@/components/ui/Select.vue'
import Dialog from '@/components/ui/Dialog.vue'
import { useI18n } from '@/lib/i18n'
import type { Account } from '@/composables/useAccounts'
import { type Usage, type Login, readUsage, stamp, summary, status, week } from '@/lib/accountUsage'
const props = defineProps<{
  rows: Usage[]
  parents: Account[]
  subs: Account[]
  history: boolean
  failed: boolean
  ready: boolean
}>()
const emit = defineEmits<{ refresh: []; manage: [a: Account]; analyze: [id: string, section: string] }>()
const { t, locale } = useI18n()
const l = (key: string) => t('usage.' + key)
const date = (s?: string | null) =>
  s
    ? new Date(s).toLocaleString(locale.value, {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Asia/Tashkent',
      })
    : '—'
const options = (keys: string[], label: string) =>
  keys.map((value) => ({ value, label: value === 'all' ? l(label) + ' · ' + l('all') : l(value) }))
const query = ref(''),
  filter = ref('all'),
  role = ref('all'),
  sort = ref('seen'),
  flat = ref(false)
const showFilters = ref(false)
const filterCount = computed(
  () => Number(filter.value !== 'all') + Number(role.value !== 'all') + Number(sort.value !== 'seen'),
)
const expanded = ref(new Set<string>())
const now = computed(() => {
  void props.rows
  return Date.now()
})
const accounts = computed(() => new Map([...props.parents, ...props.subs].map((a) => [a.id, a])))
const people = computed(() =>
  props.rows.flatMap((u) => {
    const a = accounts.value.get(u.account_id)
    if (!a) return []
    const p = a.parent_id ? accounts.value.get(a.parent_id) : a
    if (!p) return []
    return [{ ...u, a, p, state: status(u, now.value), type: a.parent_id ? 'child' : 'parent' }]
  }),
)
type Person = (typeof people.value)[number]
const byId = computed(() => new Map(people.value.map((u) => [u.id, u])))
const metrics = ['total', 'online', 'today', 'week', 'never', 'idle']
function matches(u: Person, key: string) {
  if (key === 'all') return true
  if (key === 'total') return !u.disabled
  if (key === 'today') return !u.disabled && !!u.days[0]
  if (key === 'week') return !u.disabled && week(u) > 0
  return u.state === key
}
const counts = computed(() =>
  Object.fromEntries(metrics.map((k) => [k, people.value.filter((u) => matches(u, k)).length])),
)
const visible = computed(() =>
  people.value
    .filter(
      (u) =>
        matches(u, filter.value) &&
        (role.value === 'all' || role.value === u.type) &&
        [u.p.account_name, u.a.account_name, u.a.inn, u.p.inn, u.a.company_name, u.a.contract_company, u.name, u.email]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort.value === 'week'
        ? week(b) - week(a)
        : sort.value === 'today'
          ? (b.days[0] || 0) - (a.days[0] || 0)
          : stamp(b.seen) - stamp(a.seen),
    ),
)
const unbound = computed(() => {
  const bound = new Set(props.rows.map((u) => u.account_id))
  const result = new Map<string, Account[]>()
  if (filter.value !== 'all' || flat.value) return result
  for (const a of [...props.parents, ...props.subs]) {
    const id = a.parent_id || a.id
    if (!accounts.value.has(id) || a.uzi_erp_archived || bound.has(a.id)) continue
    if (role.value !== 'all' && role.value !== (a.parent_id ? 'child' : 'parent')) continue
    if (
      ![accounts.value.get(id)?.account_name, a.account_name, a.inn, a.contract_company]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase())
    )
      continue
    if (!result.has(id)) result.set(id, [])
    result.get(id)!.push(a)
  }
  return result
})
const groups = computed(() => {
  if (flat.value)
    return [{ id: '', label: '', list: visible.value, stats: summary(visible.value, now.value), children: 0 }]
  const map = new Map<string, Person[]>()
  for (const u of visible.value) {
    if (!map.has(u.p.id)) map.set(u.p.id, [])
    map.get(u.p.id)!.push(u)
  }
  for (const id of unbound.value.keys()) if (!map.has(id)) map.set(id, [])
  return Array.from(map, ([id, list]) => ({
    id,
    label: accounts.value.get(id)!.account_name,
    list,
    stats: summary(
      people.value.filter((u) => u.p.id === id),
      now.value,
    ),
    children: props.subs.filter((a) => a.parent_id === id && !a.uzi_erp_archived).length,
  }))
})
function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}
const selected = ref(''),
  detail = ref<Usage>(),
  error = ref(false),
  busy = ref(false)
const person = computed(() => byId.value.get(selected.value))
const scope = computed(() =>
  props.history
    ? visible.value
        .map((u) => u.id)
        .sort()
        .join(',')
    : '',
)
const historyPage = ref(0)
const historyRows = ref<Login[]>([])
const loading = ref(false)
const historyError = ref(false)
const historyList = ref<HTMLElement>()
watch(historyPage, () => {
  if (window.matchMedia('(max-width: 767px)').matches) historyList.value?.scrollIntoView({ block: 'start' })
})
const identity = computed(() => {
  const u = person.value
  return u
    ? [...new Set([u.p.account_name, u.a.account_name, u.name].filter((v) => v && v !== u.email))].join(' · ')
    : ''
})
watch(scope, () => (historyPage.value = 0), { flush: 'sync' })
let historyRequest = 0
onScopeDispose(() => {
  historyRequest++
})
async function readHistory() {
  const request = ++historyRequest
  const ids = scope.value
  historyRows.value = []
  historyError.value = false
  loading.value = !!ids
  if (!ids) return true
  if (historyList.value) historyList.value.scrollTop = 0
  try {
    const logs = await readUsage<Login>('history', null, historyPage.value, ids.split(','))
    if (request === historyRequest) historyRows.value = logs
    return true
  } catch {
    if (request === historyRequest) historyError.value = true
    return false
  } finally {
    if (request === historyRequest) loading.value = false
  }
}
watch([scope, historyPage], readHistory, { immediate: true })
const retryDetail = ref(0)
function full(id: string, section = 'overview') {
  selected.value = ''
  emit('analyze', id, section)
}
watch([selected, retryDetail], async ([id], _, cleanup) => {
  detail.value = undefined
  if (!id) return
  let active = true
  cleanup(() => {
    active = false
  })
  busy.value = true
  error.value = false
  try {
    const data = await readUsage<Usage>('summary', id)
    if (active) {
      detail.value = data[0]
      error.value = !data.length
    }
  } catch {
    if (active) error.value = true
  } finally {
    if (active) busy.value = false
  }
})
const bars = computed(() => Array.from({ length: 7 }, (_, i) => detail.value?.days[6 - i] || 0))
const day = (i: number) =>
  new Date(now.value - (6 - i) * 86400000).toLocaleDateString(locale.value, {
    weekday: 'short',
    timeZone: 'Asia/Tashkent',
  })
function choose(key: string) {
  filter.value = filter.value === key ? 'all' : key
  flat.value = true
}
function reload() {
  if (props.history) void readHistory()
  emit('refresh')
}
function manage(a: Account) {
  selected.value = ''
  emit('manage', a)
}
const pullEnabled = onPageRefresh(readHistory, { section: true, when: () => props.history, busy: () => loading.value })
</script>
<template>
  <div class="usage usage-scroll min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain text-sm">
    <div v-if="failed" class="box">
      {{ t('feedback.failed') }}
      <button v-if="!pullEnabled" @click="emit('refresh')">↻ {{ l('retry') }}</button>
    </div>
    <div v-else-if="!ready" class="box">…</div>
    <template v-else>
      <div v-if="!history" class="metrics grid grid-cols-3 overflow-hidden rounded-xl border bg-card divide-x">
        <button
          v-for="key in metrics"
          :key="key"
          class="metric flex items-center justify-between gap-1 text-left"
          :aria-pressed="filter === key"
          @click="choose(key)"
        >
          <small>{{ l(key) }}</small>
          <strong class="text-lg tabular-nums">{{ counts[key] }}</strong>
        </button>
      </div>
      <div class="toolbar box" :class="{ 'history-tools': history }">
        <label class="relative flex items-center">
          <Search class="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input
            v-model="query"
            type="search"
            class="w-full min-w-0 !pl-9"
            :placeholder="l('search')"
            :aria-label="l('search')"
          />
        </label>
        <button v-if="!pullEnabled" :aria-label="l('retry')" @click="reload()">
          <RefreshCw class="size-4" />
        </button>
        <template v-if="!history">
          <button
            type="button"
            class="usage-filter relative inline-flex size-11 items-center justify-center rounded-xl border text-primary md:hidden"
            :aria-expanded="showFilters"
            :aria-label="l('filterBy')"
            :title="l('filterBy')"
            @click="showFilters = !showFilters"
          >
            <SlidersHorizontal class="size-4" />
            <span
              v-if="filterCount"
              class="absolute top-0 right-0 rounded-full bg-primary px-1 text-[10px] text-primary-foreground"
            >
              {{ filterCount }}
            </span>
          </button>
          <div class="modes">
            <button v-for="v in [false, true]" :key="String(v)" :aria-pressed="flat === v" @click="flat = v">
              {{ l(v ? 'people' : 'groups') }}
            </button>
          </div>
          <div class="filters" :class="{ 'max-md:!hidden': !showFilters }">
            <Select
              v-model="filter"
              :aria-label="l('state')"
              :title="l('state') + ' · ' + l(filter)"
              :options="options(['all', ...metrics, 'away', 'offline', 'disabled', 'unknown'], 'state')"
              class="h-9 px-2 text-xs"
            />
            <Select
              v-model="role"
              :aria-label="l('role')"
              :title="l('role') + ' · ' + l(role)"
              :options="options(['all', 'parent', 'child'], 'role')"
              class="h-9 px-2 text-xs"
            />
            <Select
              v-model="sort"
              :aria-label="l('sort')"
              :title="l('sort') + ' · ' + l(sort)"
              :options="['seen', 'week', 'today'].map((value) => ({ value, label: l('sort') + ' · ' + l(value) }))"
              class="h-9 px-2 text-xs"
            />
          </div>
        </template>
      </div>

      <div v-if="!history" class="overflow-hidden rounded-xl border bg-card divide-y">
        <div v-if="!flat" class="columns">
          <span>{{ t('externalCustomers.categories') }}</span>
          <span>{{ l('total') }}</span>
          <span>{{ l('online') }}</span>
          <span :title="l('hint')">{{ l('week') }}</span>
          <span>{{ l('seen') }} · UTC+5</span>
        </div>
        <div v-if="!visible.length && !unbound.size" class="box">{{ l('empty') }}</div>
        <div v-for="g in groups" :key="g.id" class="overflow-hidden">
          <button v-if="!flat" class="groupRow summaryRow" :aria-expanded="expanded.has(g.id)" @click="toggle(g.id)">
            <span>
              <b class="flex items-center gap-1">
                <ChevronDown class="size-4 shrink-0" :class="{ '-rotate-90': !expanded.has(g.id) }" />
                {{ g.label }}
              </b>
              <small>{{ g.children }} {{ t('admin.accounts.subsUnit') }}</small>
            </span>
            <span>
              <span class="mobileLabel">{{ l('total') }}</span>
              {{ g.stats.total }}
            </span>
            <span>
              <small class="text-primary">
                <span class="mobileLabel">{{ l('online') }}</span>
                {{ g.stats.online }}
              </small>
            </span>
            <span>
              <span class="mobileLabel">{{ l('week') }}</span>
              {{ g.stats.active }} · {{ g.stats.rate }}%
              <i class="mt-1 block h-1 rounded bg-muted">
                <i class="block h-full rounded bg-primary" :style="{ width: g.stats.rate + '%' }" />
              </i>
            </span>
            <small>
              <span class="mobileLabel">{{ l('seen') }}</span>
              {{ date(g.stats.last) }}
            </small>
          </button>
          <template v-if="flat || expanded.has(g.id)">
            <div v-if="!flat" class="border-t px-3 py-2 text-xs text-muted-foreground">
              {{ l('parent') }} · {{ g.list.filter((u) => !u.a.parent_id).length }} · {{ l('child') }} ·
              {{ g.list.filter((u) => u.a.parent_id).length }}
            </div>
            <div v-for="u in g.list" :key="u.id" class="flex items-center border-t">
              <button class="groupRow flex-1 min-w-0" @click="full(u.id)">
                <span>
                  <b>{{ u.email || u.name }}</b>
                  <small class="block">
                    {{ u.p.account_name }} · {{ l(u.type) }} {{ u.a.parent_id ? u.a.account_name : '' }}
                  </small>
                  <small v-if="u.name !== u.email">{{ u.name }}</small>
                </span>
                <span>
                  <b
                    :class="
                      u.state === 'online'
                        ? 'text-primary'
                        : u.state === 'idle'
                          ? 'text-amber-600'
                          : 'text-muted-foreground'
                    "
                  >
                    {{ u.state === 'online' ? '● ' : '' }}{{ l(u.state) }}
                  </b>
                  <small class="block">{{ date(u.seen) }}</small>
                </span>
                <span>
                  {{ l('days') }} {{ week(u) }} / 7
                  <small class="block">{{ l('actions') }} {{ u.days[0] || 0 }}</small>
                </span>
                <span>
                  {{ u.page ? l(u.page) : '—' }}
                  <small class="block">{{ u.device }}</small>
                </span>
              </button>
              <button
                class="preview grid shrink-0 place-items-center text-primary max-md:size-11"
                :aria-label="l('quick')"
                @click="selected = u.id"
              >
                <Eye class="size-4" />
              </button>
            </div>
            <details v-if="unbound.get(g.id)?.length" class="border-t p-3 text-xs">
              <summary class="cursor-pointer">{{ l('unbound') }} · {{ unbound.get(g.id)?.length }}</summary>
              <button
                v-for="a in unbound.get(g.id)"
                :key="a.id"
                class="block w-full text-left"
                @click="emit('manage', a)"
              >
                {{ a.account_name }} · {{ l(a.parent_id ? 'child' : 'parent') }}
              </button>
            </details>
          </template>
        </div>
      </div>
      <section v-if="history" class="overflow-hidden rounded-xl border bg-card">
        <div class="log-line log-head bg-muted/60 text-xs font-semibold text-muted-foreground">
          <span>{{ l('people') }}</span>
          <span>{{ l('signedAt') }}</span>
          <span>{{ l('client') }}</span>
        </div>
        <div ref="historyList" class="log-list divide-y" :aria-busy="loading">
          <p v-if="historyError && pullEnabled" role="alert" class="p-3">{{ t('feedback.failed') }}</p>
          <button v-else-if="historyError" @click="readHistory">{{ t('feedback.failed') }} · {{ l('retry') }}</button>
          <div v-loading-surface v-else-if="loading" class="space-y-3 p-4">
            <div v-for="i in 5" :key="i" class="h-10 rounded-lg bg-muted loading-placeholder" />
          </div>
          <p v-else-if="!historyRows.length" class="py-10 text-center text-muted-foreground">{{ l('empty') }}</p>
          <button
            v-for="(r, i) in historyRows"
            :key="i"
            class="log-line text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            @click="full(r.uid, 'devices')"
          >
            <span class="who">
              <strong class="block text-sm">{{ byId.get(r.uid)?.p.account_name }}</strong>
              <small>{{ byId.get(r.uid)?.email }}</small>
            </span>
            <time class="tabular-nums">{{ date(r.started) }}</time>
            <small>{{ r.device || '—' }}</small>
            <ChevronRight class="size-4 text-muted-foreground" />
          </button>
        </div>
        <div v-if="historyPage || historyRows.length === 50" class="flex items-center justify-center gap-3 border-t">
          <button :disabled="!historyPage || loading" @click="historyPage--">
            {{ t('externalCustomers.previous') }}
          </button>
          {{ historyPage + 1 }}
          <button :disabled="historyRows.length < 50" @click="historyPage++">{{ t('externalCustomers.next') }}</button>
        </div>
      </section>
      <Dialog
        v-if="person"
        bottom-sheet
        open
        :title="person.email || l('usage')"
        class="usage !bg-card text-sm sm:max-w-2xl"
        @update:open="selected = ''"
      >
        <div class="mb-3 flex items-center justify-between gap-2">
          <div>
            <strong>{{ identity }}</strong>
            <small class="block">{{ l(person.type) }} · {{ l(person.state) }} · {{ person.device }}</small>
          </div>
          <button class="shrink-0 border text-primary" @click="manage(person.a)">{{ l('manage') }} ↗</button>
        </div>
        <div v-loading-surface v-if="busy && !detail" aria-busy="true" class="grid grid-cols-2 gap-2">
          <div v-for="i in 6" :key="i" class="h-16 rounded-xl bg-muted loading-placeholder" />
          <div class="col-span-2 h-32 rounded-xl bg-muted loading-placeholder" />
        </div>
        <template v-if="detail">
          <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
            <div
              class="bg-card p-2.5 last:col-span-2 sm:last:col-span-1"
              v-for="(value, k) in {
                month: Object.keys(detail.days).length,
                logins: detail.logins,
                monthOrders: detail.orders,
              }"
              :key="k"
            >
              <dt>
                <small>{{ l(String(k)) }}</small>
              </dt>
              <dd class="font-semibold tabular-nums">{{ value }}</dd>
            </div>
          </dl>
          <h3>{{ l('trend') }}</h3>
          <div class="grid grid-cols-7 gap-1 rounded-xl bg-muted/50 py-3">
            <div v-for="(v, i) in bars" :key="i" class="flex flex-col items-center justify-end text-xs">
              {{ v }}
              <i
                class="my-1 block w-4 rounded bg-primary"
                :style="{ height: 2 + (60 * v) / Math.max(1, ...bars) + 'px' }"
              />
              {{ day(i) }}
            </div>
          </div>
          <h3>{{ l('recent') }}</h3>
          <p
            v-for="event in detail.recent?.slice(0, 3)"
            :key="event.at"
            class="flex justify-between gap-2 border-t py-2"
          >
            {{ l(event.page) }}
            <small>{{ date(event.at) }}</small>
          </p>
          <small v-if="!detail.recent?.length">{{ l('unknown') }}</small>
        </template>
        <button v-if="error" @click="retryDetail++">{{ t('feedback.failed') }} · {{ l('retry') }}</button>
        <template #footer>
          <button class="w-full !bg-primary text-primary-foreground" @click="full(person.id)">{{ l('full') }} →</button>
        </template>
      </Dialog>
    </template>
  </div>
</template>
<style scoped>
.usage {
  overflow-wrap: anywhere;
}
.box {
  @apply rounded-xl border bg-card p-2;
}
button,
input,
select {
  @apply min-h-10 max-w-full rounded-lg px-2 text-xs;
}
select,
input {
  @apply border bg-background;
}
button:enabled:hover {
  @apply bg-muted;
}
button[aria-pressed='true'] {
  @apply border-primary bg-primary/10 font-semibold text-primary;
}
small {
  @apply text-xs text-muted-foreground;
}
button.groupRow {
  @apply grid w-full grid-cols-2 items-center gap-x-3 gap-y-1 rounded-none px-3 py-2 text-left text-xs lg:grid-cols-[1.5fr_1fr_1fr_1fr] lg:text-sm;
}
h3 {
  @apply mb-2 mt-5 font-semibold;
}

.usage-scroll {
  container-type: inline-size;
}
.toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
  align-items: center;
}
.filters,
.modes {
  grid-column: 1/-1;
  display: grid;
  gap: 4px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.filters > :last-child {
  grid-column: 1/-1;
}
.filters :deep(button > span:first-child) {
  white-space: normal;
  overflow-wrap: anywhere;
}
.filters :deep(button) {
  height: auto;
  min-height: 40px;
  padding-block: 4px;
}
.modes {
  @apply rounded-lg bg-muted/60 p-0.5;
}
button.metric {
  border-radius: 0;
  min-height: 44px;
  padding: 4px 8px;
}
.columns {
  display: none;
}
button.summaryRow {
  grid-template-columns: 1fr 1fr;
}
.summaryRow > :first-child {
  grid-column: 1/-1;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.summaryRow > :nth-child(4) {
  grid-column: 1/-1;
  display: flex;
  align-items: center;
  gap: 6px;
}
.summaryRow > :nth-child(4) > i {
  flex: 1;
  margin: 0;
}
.summaryRow > :last-child {
  grid-column: 1/-1;
}
@container (min-width: 520px) {
  .filters {
    grid-template-columns: 1fr 1fr 1.2fr;
  }
  .filters > :last-child {
    grid-column: auto;
  }
  .modes {
    grid-column: 3;
    grid-row: 1;
  }
  .toolbar:has(.modes) {
    grid-template-columns: minmax(0, 1fr) auto minmax(200px, 40%);
  }
}
@container (min-width: 700px) {
  .metrics {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .columns,
  button.summaryRow {
    display: grid;
    grid-template-columns: minmax(0, 2fr) 1fr 0.8fr 1.45fr 1.55fr;
    gap: 12px;
    align-items: center;
    padding: 6px 12px;
    font-variant-numeric: tabular-nums;
  }
  .columns {
    @apply bg-muted/50 text-xs text-muted-foreground;
  }
  .summaryRow > :first-child,
  .summaryRow > :nth-child(4),
  .summaryRow > :last-child {
    grid-column: auto;
  }
  .summaryRow > :first-child {
    justify-content: start;
    flex-wrap: wrap;
    gap: 6px;
  }
  .summaryRow .mobileLabel {
    display: none;
  }
  .summaryRow > :nth-child(4) {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .summaryRow i {
    flex: 1;
    margin-top: 0;
  }
}
@container (min-width: 940px) {
  .toolbar:has(.modes) {
    grid-template-columns: minmax(0, 1fr) auto 24% 42%;
  }
  .filters {
    grid-column: 4;
    grid-row: 1;
  }
  .toolbar button,
  .filters :deep(button),
  .toolbar input {
    min-height: 34px;
  }
}
@media (max-width: 767px) {
  .usage-scroll {
    flex: none;
    overflow: visible;
  }
}

.usage .history-tools {
  grid-template-columns: minmax(0, 1fr) auto;
}
.usage .log-line {
  display: grid;
  width: 100%;
  align-items: center;
  grid-template-columns: minmax(0, 2fr) 1fr 1fr 1rem;
  gap: 4px 12px;
  padding: 10px 14px;
  border-radius: 0;
}
.log-line[aria-expanded='true'] {
  @apply bg-primary/10;
}
@media (max-width: 767px) {
  .toolbar .modes button,
  .toolbar input,
  .filters :deep(button) {
    min-height: 44px;
  }
  .usage-filter[aria-expanded='true'] {
    @apply bg-primary/10 border-transparent;
  }
}
@media (max-width: 480px) {
  button.groupRow:not(.summaryRow) > :first-child {
    grid-column: 1 / -1;
  }
}
@media (min-width: 768px) {
  .usage:has(.history-tools),
  .usage:has(.history-tools) section {
    display: flex;
    flex-direction: column;
  }
  .history-tools {
    flex: none;
  }
  .log-list {
    overflow-y: auto;
    min-height: 0;
  }
}
@container (max-width:620px) {
  .usage .log-head {
    display: none;
  }
  .usage button.log-line {
    grid-template-columns: 1fr auto 1rem;
    gap: 4px 8px;
    padding: 10px;
  }
  .who {
    grid-column: 1/3;
  }
  .log-line svg {
    grid-column: 3;
    grid-row: 1/3;
  }
}
</style>

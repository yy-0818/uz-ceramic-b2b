<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import Dialog from '@/components/ui/Dialog.vue'
import Select from '@/components/ui/Select.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  SlidersHorizontal,
  ChartColumn,
  Clock3,
  Package,
  Monitor,
  ClipboardList,
} from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'
import { status, type Usage } from '@/lib/accountUsage'
import type { Account } from '@/composables/useAccounts'
import { useAuth } from '@/composables/useAuth'
import { until, useMediaQuery } from '@vueuse/core'
import { download } from '@/views/trade/sheets'
const props = defineProps<{ id: string; rows: Usage[]; accounts: Account[]; ready: boolean; failed: boolean }>()
const emit = defineEmits<{ back: []; refresh: [] }>()
const { t, locale } = useI18n()
const l = (s: string) => t('usage.' + s)
const route = useRoute(),
  router = useRouter()
const { appUser } = useAuth()
const admin = computed(() => !!appUser.value?.is_super_admin)
const people = computed(() => new Map(props.rows.map((u) => [u.id, u])))
const person = computed(() => people.value.get(props.id))
const directory = computed(() => new Map(props.accounts.map((a) => [a.id, a])))
const account = computed(() => directory.value.get(person.value?.account_id || ''))
const group = (a?: Account) => a?.parent_id || a?.id
const siblings = computed(() =>
  props.rows.filter((u) => group(directory.value.get(u.account_id)) === group(account.value)),
)
const icons = { overview: ChartColumn, activity: Clock3, interest: Package, devices: Monitor, business: ClipboardList }
const tabs = computed(() => Object.keys(icons).filter((k) => k !== 'interest' || admin.value))
const section = computed(() =>
  tabs.value.includes(String(route.query.section)) ? String(route.query.section) : 'overview',
)
const tabStrip = ref<HTMLElement>()
function revealSection() {
  const strip = tabStrip.value
  const active = strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (!active || !strip) return
  const offset = active.getBoundingClientRect().left - strip.getBoundingClientRect().left
  if (offset < 0 || offset + active.offsetWidth > strip.clientWidth)
    strip.scrollLeft += offset - (strip.clientWidth - active.offsetWidth) / 2
}
watch([section, tabStrip, locale], revealSection, { flush: 'post' })
const mobile = useMediaQuery('(max-width:767px)')
const dayMs = 86400000
const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10)
const shift = (d: string, n: number) => new Date(Date.parse(d) + dayMs * n).toISOString().slice(0, 10)
const date = (v: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' }) =>
  new Date(v).toLocaleString(locale.value, { timeZone: 'Asia/Tashkent', ...options })
const periods = ['todayOnly', 'yesterday', 'last7', 'last30', 'custom']
const period = ref('last7'),
  from = ref(shift(today, -6)),
  to = ref(today),
  all = ref(false),
  kind = ref(''),
  search = ref(''),
  device = ref(''),
  merge = ref(true),
  filters = ref(false)
const range = computed(() => Math.round((Date.parse(to.value) - Date.parse(from.value)) / dayMs) + 1)
const valid = computed(() => range.value >= 1 && range.value <= 90)
function preset(key: string) {
  period.value = key
  if (key === 'custom') return
  to.value = key === 'yesterday' ? shift(today, -1) : today
  from.value = shift(to.value, key === 'last30' ? -29 : key === 'last7' ? -6 : 0)
}
function open(tab: string, day = '', moduleName = '') {
  if (day) {
    period.value = 'custom'
    from.value = day
    to.value = day
  }
  kind.value = moduleName
  search.value = ''
  device.value = ''
  filters.value = !!moduleName && !mobile.value
  void router.replace({
    query: { ...route.query, section: tab },
    state: { fromDirectory: !!history.state?.fromDirectory },
  })
}
function switchTo(id?: string) {
  if (!id) return
  void router.replace({
    query: { ...route.query, activity: id },
    state: { fromDirectory: !!history.state?.fromDirectory },
  })
}
type EventRow = {
  uid: string
  k: string
  at: string
  visit?: string
  kind: string
  subject: string
  device: string
  category: string
  views: number
  lookups: number
  favorites: number
  carts: number
  ordered: number
}
type Stats = {
  days: Record<string, number> | null
  modules: Record<string, number> | null
  sessions: number
  ordered: number
  models: number
}
type Conversion = { viewed: number; converted: number }
const conversion = ref<Conversion>()
type Result = { conversion?: Conversion; rows: EventRow[] | null; stats: Stats | null; sensitive: boolean }
const records = ref<EventRow[]>([]),
  stats = ref<Stats | null>(null),
  busy = ref(false),
  error = ref(false),
  more = ref(false),
  index = ref(0),
  retry = ref(0)
const cursors = ref<EventRow[]>([]),
  container = ref<HTMLElement>(),
  sentinel = ref<HTMLElement>()
const options = computed(() => ({
  target: props.id,
  since: from.value,
  until_day: to.value,
  section: section.value,
  module_name: kind.value,
  keyword: search.value.trim(),
  client: device.value.trim(),
  take: section.value === 'overview' ? 5 : mobile.value ? 30 : 50,
  whole_group: all.value,
}))
const ownerKey = computed(() => [appUser.value?.id, account.value?.id, account.value?.parent_id].join(':'))
const available = computed(() => !!person.value && !!account.value && valid.value)
const expanded = ref(new Set<string>())
watch(
  [options, available, admin, ownerKey],
  () => {
    index.value = 0
    cursors.value = []
    records.value = []
    conversion.value = undefined
    stats.value = null
    expanded.value.clear()
    if (container.value) container.value.scrollTop = 0
  },
  { flush: 'sync' },
)
watch(
  [options, available, index, retry, admin, ownerKey],
  (_, __, cleanup) => {
    let active = true
    const cursor = cursors.value[index.value - 1]
    busy.value = available.value
    error.value = false
    more.value = false
    if (!available.value) return
    const timer = setTimeout(
      async () => {
        try {
          const { data, error: err } = await supabase.rpc(
            'usage_analysis' as never,
            { ...options.value, after_key: cursor?.k || '', after_at: cursor?.at || null } as never,
          )
          if (!active) return
          if (err || !data || Array.isArray(data)) throw Error()
          const response = data as Result
          const rows = response.rows || []
          const page = rows.slice(0, options.value.take)
          conversion.value = response.conversion
          stats.value = response.stats
          more.value = rows.length > page.length
          if (page.length) cursors.value[index.value] = page[page.length - 1]
          records.value = mobile.value && index.value > 0 ? [...records.value, ...page] : page
          if (!mobile.value && container.value) container.value.scrollTop = 0
        } catch {
          if (active) error.value = true
        } finally {
          if (active) busy.value = false
        }
      },
      search.value || device.value ? 300 : 0,
    )
    cleanup(() => {
      active = false
      busy.value = false
      clearTimeout(timer)
    })
  },
  { immediate: true },
)
watch(
  sentinel,
  (el, _, cleanup) => {
    if (!el || !mobile.value || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !busy.value && more.value) index.value++
      },
      { root: container.value },
    )
    observer.observe(el)
    cleanup(() => observer.disconnect())
  },
  { flush: 'post' },
)
const days = computed(() =>
  valid.value
    ? Array.from({ length: range.value }, (_, i) => {
        const d = shift(from.value, i)
        return { d, n: stats.value?.days?.[d] || 0 }
      })
    : [],
)
const peak = computed(() => Math.max(1, ...days.value.map((x) => x.n)))
const top = computed(() =>
  Object.entries(stats.value?.modules || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5),
)
const metrics = computed(() => ({
  days: Object.keys(stats.value?.days || {}).length,
  signins: stats.value?.sessions,
  count: days.value.reduce((n, d) => n + d.n, 0),
  ...(admin.value ? { models: stats.value?.models } : {}),
  submitted: stats.value?.ordered,
}))
const modules = [
  'workspace',
  'catalog',
  'inventory',
  'receipts',
  'prices',
  'checkout',
  'orders',
  'finance',
  'chat',
  'showroom',
  'settings',
  'product',
  'notifications',
  'submitted',
  'changed',
]
const actions = computed(() =>
  section.value === 'business'
    ? ['submitted', 'changed']
    : [...modules, ...(admin.value ? ['view', 'cart', 'lookup', 'favorite'] : [])],
)
const groups = computed(() => {
  const result: EventRow[][] = []
  for (const row of records.value) {
    const group = result.at(-1),
      last = group?.at(-1)
    if (
      group &&
      merge.value &&
      section.value === 'activity' &&
      row.visit &&
      last?.visit === row.visit &&
      last.kind === row.kind &&
      !['cart', 'favorite', 'submitted', 'changed'].includes(row.kind) &&
      Date.parse(last.at) - Date.parse(row.at) <= 120000 &&
      date(row.at, { dateStyle: 'short' }) === date(last.at, { dateStyle: 'short' })
    )
      group.push(row)
    else result.push([row])
  }
  return result
})
const visibleGroups = computed(() =>
  groups.value.flatMap((g) =>
    expanded.value.has(g[0].k)
      ? g.map((row, i) => ({ row, n: i ? 1 : g.length, child: i > 0 }))
      : [{ row: g[0], n: g.length, child: false }],
  ),
)
const columns = computed(() =>
  section.value === 'interest'
    ? ['modelName', 'view', 'lookup', 'favorite', 'cart', 'submitted']
    : ['when', 'what', 'object', 'client'],
)
function cells(r: EventRow) {
  return section.value === 'interest'
    ? [r.subject, r.views, r.lookups, r.favorites, r.carts, r.ordered]
    : [date(r.at), l(r.kind), r.subject || '—', r.device || '—']
}
const exporting = ref(false),
  exportFailed = ref(false)
async function exportRows() {
  exporting.value = true
  exportFailed.value = false
  try {
    const data = [
      [...columns.value.map(l), ...(all.value && section.value !== 'interest' ? [l('people')] : [])],
      ...records.value.map((r) => [
        ...cells(r),
        ...(all.value && section.value !== 'interest' ? [people.value.get(r.uid)?.email || ''] : []),
      ]),
    ].map((line) => line.map((v) => ({ type: String, value: String(v) })))
    const { default: write } = await import('write-excel-file/browser')
    download(await write([{ sheet: 'Usage', data }]).toBlob(), 'TilePort-' + section.value + '-' + from.value + '.xlsx')
  } catch {
    exportFailed.value = true
  } finally {
    exporting.value = false
  }
}
function toggle(k: string) {
  if (expanded.value.has(k)) expanded.value.delete(k)
  else expanded.value.add(k)
}
function reloadDetails() {
  index.value = 0
  retry.value++
}
function refresh() {
  reloadDetails()
  emit('refresh')
}

const pullEnabled = onPageRefresh(
  async () => {
    reloadDetails()
    await nextTick()
    await until(busy).toBe(false)
    return !error.value
  },
  { when: () => available.value, busy: () => busy.value || exporting.value },
)
</script>
<template>
  <div ref="container" class="analysis min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain text-sm">
    <header class="flex items-center justify-between gap-2">
      <button class="inline-flex items-center gap-2 text-primary" @click="emit('back')">
        <ArrowLeft class="size-4" />
        {{ l('returnList') }}
      </button>
      <button v-if="!pullEnabled" :aria-label="l('retry')" @click="refresh"><RefreshCw class="size-4" /></button>
    </header>
    <PagePullPanel :target="container" />
    <p v-if="failed || (ready && !person)" class="panel p-5">{{ failed ? t('feedback.failed') : l('empty') }}</p>
    <template v-else-if="person && account">
      <div class="panel">
        <div class="flex flex-wrap items-center gap-3 p-3 md:p-5">
          <div class="grid size-11 place-items-center rounded-xl bg-primary text-xl font-bold text-primary-foreground">
            {{ account.account_name.slice(0, 1) }}
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="font-bold text-base">
              {{ account.account_name }}
              <small class="ml-1 text-primary">{{ l(status(person, Date.now())) }}</small>
            </h2>
            <div class="text-xs text-muted-foreground">
              {{ siblings.length > 1 ? l(account.parent_id ? 'child' : 'parent') : person.email }} ·
              {{ person.device || '—' }}
            </div>
          </div>
          <Select
            v-if="siblings.length > 1"
            class="w-full sm:w-60"
            :aria-label="l('people')"
            :model-value="id"
            :options="siblings.map((u) => ({ label: u.email, value: u.id }))"
            @update:model-value="switchTo"
          />
          <label v-if="siblings.length > 1" class="text-xs">
            <input v-model="all" type="checkbox" />
            {{ l('scope') }}
          </label>
        </div>
        <nav ref="tabStrip" class="flex overflow-x-auto border-t px-1">
          <button
            v-for="tab in tabs"
            :key="tab"
            class="inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-transparent !rounded-none text-muted-foreground md:!px-5"
            :aria-pressed="tab === section"
            @click="open(tab)"
          >
            <component :is="icons[tab as keyof typeof icons]" class="size-4" />
            {{ l(tab) }}
          </button>
        </nav>
      </div>
      <div class="my-3 flex flex-wrap items-center gap-2">
        <Select
          v-if="mobile"
          :model-value="period"
          :aria-label="l('period')"
          class="h-11 min-w-0 flex-1"
          :options="periods.map((value) => ({ value, label: l(value) }))"
          @update:model-value="(value) => value && preset(value)"
        />
        <div v-else class="flex min-w-0 max-w-full overflow-auto rounded-xl border bg-card p-1">
          <button v-for="k in periods" :key="k" :aria-pressed="period === k" class="shrink-0" @click="preset(k)">
            {{ l(k) }}
          </button>
        </div>
        <div
          v-if="period === 'custom'"
          class="max-md:order-last max-md:grid max-md:basis-full max-md:grid-cols-2 max-md:gap-2 md:contents"
        >
          <input v-model="from" class="min-w-0 max-md:min-h-11" type="date" :aria-label="l('period')" />
          <input v-model="to" class="min-w-0 max-md:min-h-11" type="date" :aria-label="l('period')" />
        </div>
        <template v-if="section !== 'overview'">
          <button
            :aria-label="l('filterBy')"
            class="inline-flex gap-1 items-center border bg-card max-md:size-11 max-md:justify-center md:ml-auto"
            :aria-pressed="filters"
            @click="filters = !filters"
          >
            <SlidersHorizontal class="size-4" />
            <span v-if="!mobile">{{ l('filterBy') }}</span>
            <i v-if="kind || search || device" class="size-2 rounded-full bg-current" />
          </button>
          <button
            class="inline-flex gap-1 items-center border bg-card max-md:size-11 max-md:justify-center"
            :disabled="busy || !records.length || exporting || error"
            :aria-label="l('exportRows')"
            :title="l('exportRows')"
            @click="exportRows"
          >
            <Download class="size-4" />
            <span v-if="!mobile">{{ l('exportRows') }}</span>
          </button>
        </template>
      </div>
      <component
        :is="mobile ? Dialog : 'div'"
        v-if="filters"
        open
        bottom-sheet
        :title="l('filterBy')"
        @update:open="filters = false"
      >
        <div class="panel mb-3 flex flex-wrap items-center gap-2 p-2">
          <Select
            v-if="['activity', 'business'].includes(section)"
            class="w-full sm:w-44"
            v-model="kind"
            :aria-label="l('what')"
            :options="['', ...actions].map((value) => ({ value, label: l(value || 'all') }))"
          />
          <input
            v-if="admin && section !== 'devices'"
            v-model="search"
            type="search"
            :placeholder="l('object')"
            :aria-label="l('object')"
          />
          <input
            v-if="['activity', 'devices'].includes(section)"
            v-model="device"
            type="search"
            :placeholder="l('client')"
            :aria-label="l('client')"
          />
          <label v-if="section === 'activity'">
            <input v-model="merge" type="checkbox" />
            {{ l('combine') }}
          </label>
        </div>
        <button v-if="mobile" class="w-full !bg-primary text-primary-foreground" @click="filters = false">
          {{ l('apply') }}
        </button>
      </component>
      <p v-if="exportFailed">{{ t('feedback.failed') }}</p>
      <p v-if="!valid" class="panel p-4">{{ l('rangeHint') }}</p>
      <p v-else-if="error && pullEnabled" class="panel" role="alert">{{ t('feedback.failed') }}</p>
      <button v-else-if="error" class="panel" @click="retry++">{{ t('feedback.failed') }} · {{ l('retry') }}</button>
      <template v-else-if="!busy || (mobile && index > 0)">
        <template v-if="section === 'overview' && stats">
          <div class="metrics grid grid-cols-2 gap-2 md:flex">
            <div v-for="(value, key) in metrics" :key="key" class="panel min-w-0 flex-1 p-3 md:p-4">
              <small>{{ l(key) }}</small>
              <strong class="mt-1 block text-2xl tabular-nums">{{ value }}</strong>
            </div>
          </div>
          <div class="my-3 grid grid-cols-1 gap-3 lg:grid-cols-[3fr_2fr]">
            <section class="panel min-w-0 p-4">
              <h3>{{ l('trendRange') }}</h3>
              <div class="flex h-48 items-end gap-1 overflow-auto">
                <button
                  v-for="d in days"
                  :key="d.d"
                  class="bar flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-1 !px-0"
                  :title="d.d"
                  @click="open('activity', d.d)"
                >
                  {{ d.n }}
                  <i
                    class="block w-1/2 max-w-10 rounded-t-md bg-primary"
                    :style="{ height: Math.max(2, (120 * d.n) / peak) + 'px' }"
                  />
                  <small>{{ date(d.d, { month: 'numeric', day: 'numeric' }) }}</small>
                </button>
              </div>
            </section>
            <section class="panel p-4">
              <h3>{{ l('frequent') }}</h3>
              <button
                v-for="[k, n] in top"
                :key="k"
                class="flex w-full items-center gap-3 !px-0 text-left"
                @click="open('activity', '', k)"
              >
                <span class="w-1/3">{{ l(k) }}</span>
                <span class="h-2 flex-1 rounded bg-muted">
                  <i class="block h-full rounded bg-primary/70" :style="{ width: (n / top[0][1]) * 100 + '%' }" />
                </span>
                <b class="w-10 text-right">{{ n }}</b>
              </button>
              <p v-if="!top.length">{{ l('empty') }}</p>
            </section>
          </div>
        </template>
        <div class="panel">
          <div v-if="section === 'overview'" class="flex items-center justify-between px-3 py-2">
            <h3>{{ l('recent') }}</h3>
            <button class="text-primary" @click="open('activity')">{{ l('more') }} →</button>
          </div>
          <div v-if="section === 'interest' && conversion" class="flex flex-wrap items-center gap-3 px-4 pt-3">
            <b>{{ l('conversion') }}</b>
            <strong class="text-lg text-primary">
              {{ conversion.viewed ? Math.round((100 * conversion.converted) / conversion.viewed) + '%' : '—' }}
            </strong>
            <small>{{ conversion.converted }} / {{ conversion.viewed }} · {{ l('ratioHint') }}</small>
          </div>
          <p v-if="section === 'interest'" class="p-3 text-xs text-muted-foreground">{{ l('tracking') }}</p>
          <dl v-if="section === 'devices' && !all" class="grid grid-cols-2 gap-3 p-4 md:grid-cols-4">
            <div
              v-for="(v, k) in {
                created: person.created_at,
                first: person.first_login,
                login: person.login,
                seen: person.seen,
              }"
              :key="k"
            >
              <dt>
                <small>{{ l(k) }}</small>
              </dt>
              <dd>{{ v ? date(v) : '—' }}</dd>
            </div>
          </dl>
          <div :class="{ products: section === 'interest' }">
            <div class="entry head bg-muted/60 text-muted-foreground">
              <span v-for="key in columns" :key="key">{{ l(key) }}</span>
            </div>
            <p v-if="!records.length" class="p-8 text-center text-muted-foreground">{{ l('empty') }}</p>
            <template v-for="({ row, n, child }, i) in visibleGroups" :key="row.k">
              <div
                v-if="
                  mobile &&
                  (!i ||
                    date(row.at, { dateStyle: 'medium' }) !==
                      date(visibleGroups[i - 1].row.at, { dateStyle: 'medium' }))
                "
                class="sticky top-0 z-10 bg-muted px-3 py-2 text-xs font-bold"
              >
                {{ date(row.at, { dateStyle: 'medium' }) }}
              </div>
              <div class="entry" :class="{ 'bg-muted/40': child }">
                <span
                  v-for="(v, j) in cells(row)"
                  :key="j"
                  v-show="!mobile || section === 'interest' || j < 2 || v !== '—'"
                >
                  <small v-if="mobile && section === 'interest' && j" class="block">{{ l(columns[j]) }}</small>
                  {{ mobile && !j && section !== 'interest' ? date(row.at, { timeStyle: 'medium' }) : v }}
                  <small v-if="!j && section === 'interest'" class="ml-2">{{ row.category }}</small>
                  <small v-if="j === 1 && all && section !== 'interest'" class="block">
                    {{ people.get(row.uid)?.email }}
                  </small>
                  <button
                    v-if="j === 1 && n > 1"
                    class="text-primary"
                    :aria-expanded="expanded.has(row.k)"
                    @click="toggle(row.k)"
                  >
                    × {{ n }} {{ expanded.has(row.k) ? '−' : '+' }}
                  </button>
                </span>
              </div>
            </template>
          </div>
          <footer
            v-if="section !== 'overview' && (index || more)"
            class="flex items-center justify-center gap-3 border-t p-1"
          >
            <button v-if="mobile && more" ref="sentinel" @click="index++">{{ l('more') }}</button>
            <button v-if="mobile" :aria-label="l('returnList')" @click="container?.scrollTo(0, 0)">↑</button>
            <template v-else>
              <button :disabled="!index" :aria-label="t('externalCustomers.previous')" @click="index--">
                <ChevronLeft class="size-4" />
              </button>
              {{ index + 1 }}
              <button :disabled="!more" :aria-label="t('externalCustomers.next')" @click="index++">
                <ChevronRight class="size-4" />
              </button>
            </template>
          </footer>
        </div>
      </template>
    </template>
    <div v-loading-surface v-if="busy || (!ready && !failed)" aria-busy="true" class="panel mt-3 space-y-3 p-4">
      <div v-for="i in 5" :key="i" class="h-12 rounded-lg bg-muted loading-placeholder" />
    </div>
  </div>
</template>
<style scoped>
.analysis {
  overflow-wrap: anywhere;
  padding-bottom: 1rem;
}
.panel {
  @apply rounded-xl border bg-card;
}
button,
select,
input:not([type='checkbox']) {
  @apply rounded-lg px-3 text-xs min-h-10 max-w-full;
}
select,
input:not([type='checkbox']) {
  @apply border bg-card;
}
button {
  @apply font-semibold transition-colors hover:bg-muted disabled:opacity-40;
}
button[aria-pressed='true'] {
  @apply bg-primary text-primary-foreground;
}
nav button[aria-pressed='true'] {
  @apply border-primary bg-primary/10 text-primary;
}
h3 {
  @apply font-semibold;
}
small {
  @apply text-xs text-muted-foreground;
}
.entry {
  @apply grid items-center gap-2 border-t px-4 py-3 text-xs tabular-nums;
  grid-template-columns: 1.1fr 1.2fr 1fr 1fr;
}
.entry:not(.head):hover {
  @apply bg-muted/40;
}
.entry:not(.head) > :nth-child(2) {
  @apply font-semibold text-primary;
}
.products .entry {
  grid-template-columns: 2fr repeat(5, 1fr);
}
@media (max-width: 767px) {
  .entry.head {
    display: none;
  }
  .entry {
    grid-template-columns: 5rem 1fr;
    padding: 12px;
    gap: 4px;
  }

  .entry > :nth-child(4) {
    grid-column: 2;
    color: hsl(var(--muted-foreground));
  }
  .products .entry {
    grid-template-columns: repeat(5, 1fr);
  }
  .products .entry > :first-child {
    grid-column: 1/-1;
    font-weight: bold;
  }
  .products .entry > :nth-child(n + 2) {
    grid-column: auto;
  }
  .metrics > :last-child:nth-child(odd) {
    grid-column: 1/-1;
  }
  button {
    padding-inline: 9px;
  }
}

.analysis {
  container-type: inline-size;
}
.analysis > * {
  min-width: 0;
  max-width: 100%;
}
@media (max-width: 767px) {
  .metrics {
    display: flex;
    overflow: auto;
  }
  .metrics .panel {
    min-width: 82px;
    padding: 8px;
  }
  .metrics .panel strong {
    font-size: 1.15rem;
    line-height: 1.25;
  }
  .bar {
    min-width: 31px;
  }
}
@media (max-width: 767px) {
  .entry:not(.head) {
    grid-template-columns: 4rem minmax(0, 1fr) auto;
    align-items: center;
  }
  .entry:not(.head) > :nth-child(4) {
    grid-column: 3;
    grid-row: 1;
    font-size: 10px;
    max-width: 96px;
  }
  .entry:not(.head) > :nth-child(3) {
    grid-column: 2/-1;
  }
  .products .entry:not(.head) {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
  .products .entry:not(.head) > :nth-child(n + 2) {
    grid-row: auto;
    grid-column: auto;
  }
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, RefreshCw } from 'lucide-vue-next'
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
const emit = defineEmits<{ refresh: []; manage: [a: Account] }>()
const { t, numberLocale } = useI18n()
const l = (key: string) => t('usage.' + key)
const date = (s?: string | null) =>
  s
    ? new Date(s).toLocaleString(numberLocale.value, {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Asia/Tashkent',
      })
    : '—'
const query = ref(''),
  filter = ref('all'),
  role = ref('all'),
  sort = ref('seen'),
  flat = ref(false)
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
  records = ref<Login[]>([]),
  page = ref(0),
  error = ref(false),
  busy = ref(false),
  retry = ref(0)
const person = computed(() => byId.value.get(selected.value))
const scope = computed(() =>
  props.history
    ? visible.value
        .map((u) => u.id)
        .sort()
        .join(',')
    : '',
)
watch([selected, scope], () => (page.value = 0), { flush: 'sync' })
watch(
  [selected, scope, page, retry],
  async ([id, ids, n], _, cleanup) => {
    records.value = []
    detail.value = undefined
    error.value = false
    if (!id && !props.history) return
    let current = true
    cleanup(() => {
      current = false
    })
    busy.value = true
    try {
      const [logs, details] = await Promise.all([
        readUsage<Login>('history', id || null, n, id ? null : ids.split(',').filter(Boolean)),
        id ? readUsage<Usage>('summary', id) : Promise.resolve([]),
      ])
      if (current) {
        records.value = logs
        detail.value = details[0]
      }
    } catch {
      if (current) error.value = true
    } finally {
      if (current) busy.value = false
    }
  },
  { immediate: true },
)
const bars = computed(() => Array.from({ length: 7 }, (_, i) => detail.value?.days[6 - i] || 0))
const day = (i: number) =>
  new Date(now.value - (6 - i) * 86400000).toLocaleDateString(numberLocale.value, {
    weekday: 'short',
    timeZone: 'Asia/Tashkent',
  })
function choose(key: string) {
  filter.value = filter.value === key ? 'all' : key
  flat.value = true
}
function reload() {
  retry.value++
  emit('refresh')
}
function manage(a: Account) {
  selected.value = ''
  emit('manage', a)
}
</script>
<template>
  <div class="usage min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain text-sm">
    <div v-if="failed" class="box">
      {{ t('feedback.failed') }}
      <button @click="emit('refresh')">↻ {{ l('retry') }}</button>
    </div>
    <div v-else-if="!ready" class="box">…</div>
    <template v-else>
      <div v-if="!history" class="grid grid-cols-3 gap-2 xl:grid-cols-6">
        <button
          v-for="key in metrics"
          :key="key"
          class="box text-left"
          :aria-pressed="filter === key"
          @click="choose(key)"
        >
          <small>{{ l(key) }}</small>
          <strong class="block text-xl">{{ counts[key] }}</strong>
        </button>
      </div>
      <div class="box flex flex-wrap items-center gap-2">
        <input
          v-model="query"
          type="search"
          class="w-full min-w-0 flex-auto sm:w-52"
          :placeholder="l('search')"
          :aria-label="l('search')"
        />
        <button :aria-label="l('retry')" @click="reload()">
          <RefreshCw class="size-4" />
        </button>
        <template v-if="!history">
          <button v-for="v in [false, true]" :key="String(v)" :aria-pressed="flat === v" @click="flat = v">
            {{ l(v ? 'people' : 'groups') }}
          </button>
          <select v-model="filter" :aria-label="l('state')">
            <option v-for="k in ['all', ...metrics, 'away', 'offline', 'disabled', 'unknown']" :key="k" :value="k">
              {{ l(k) }}
            </option>
          </select>
          <select v-model="role" :aria-label="l('role')">
            <option v-for="k in ['all', 'parent', 'child']" :key="k" :value="k">{{ l(k) }}</option>
          </select>
          <select v-model="sort" :aria-label="l('sort')">
            <option v-for="k in ['seen', 'week', 'today']" :key="k" :value="k">{{ l('sort') }} · {{ l(k) }}</option>
          </select>
        </template>
      </div>
      <small>{{ l(history ? 'notice' : 'hint') }}</small>
      <template v-if="!history">
        <div v-if="!visible.length && !unbound.size" class="box">{{ l('empty') }}</div>
        <div v-for="g in groups" :key="g.id" class="overflow-hidden rounded-xl border bg-card">
          <button v-if="!flat" class="groupRow" :aria-expanded="expanded.has(g.id)" @click="toggle(g.id)">
            <span>
              <b class="flex items-center gap-1">
                <ChevronDown class="size-4 shrink-0" :class="{ '-rotate-90': !expanded.has(g.id) }" />
                {{ g.label }}
              </b>
              <small>{{ g.children }} {{ t('admin.accounts.subsUnit') }}</small>
            </span>
            <span>
              {{ l('total') }} {{ g.stats.total }}
              <small class="block text-primary">{{ l('online') }} {{ g.stats.online }}</small>
            </span>
            <span>
              {{ l('week') }} {{ g.stats.active }} · {{ g.stats.rate }}%
              <i class="mt-1 block h-1 rounded bg-muted">
                <i class="block h-full rounded bg-primary" :style="{ width: g.stats.rate + '%' }" />
              </i>
            </span>
            <small>
              {{ l('seen') }}
              <br />
              {{ date(g.stats.last) }}
            </small>
          </button>
          <template v-if="flat || expanded.has(g.id)">
            <div v-if="!flat" class="border-t px-3 py-2 text-xs text-muted-foreground">
              {{ l('parent') }} · {{ g.list.filter((u) => !u.a.parent_id).length }} · {{ l('child') }} ·
              {{ g.list.filter((u) => u.a.parent_id).length }}
            </div>
            <button v-for="u in g.list" :key="u.id" class="groupRow border-t" @click="selected = u.id">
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
      </template>
      <component
        :is="history && !selected ? 'div' : Dialog"
        v-if="history || selected"
        :open="!!selected"
        :title="person?.email || l('history')"
        class="usage text-sm"
        :class="selected ? 'sm:ml-auto sm:h-full sm:max-w-lg' : 'box'"
        @update:open="selected = ''"
      >
        <template v-if="person && detail">
          <p class="font-semibold">{{ person.p.account_name }} · {{ person.a.account_name }} · {{ person.name }}</p>
          <button class="my-2" @click="manage(person.a)">
            {{ l('manage') }}
          </button>
          <dl class="grid grid-cols-2 gap-3">
            <div
              v-for="(value, k) in {
                created: date(detail.created_at),
                first: date(detail.first_login),
                login: date(detail.login),
                seen: date(detail.seen),
                device: detail.device || '—',
                sessions: detail.disabled ? 0 : detail.devices,
                month: Object.keys(detail.days).length,
                logins: detail.logins,
                monthOrders: detail.orders,
              }"
              :key="k"
            >
              <dt>
                <small>{{ l(String(k)) }}</small>
              </dt>
              <dd>{{ value }}</dd>
            </div>
          </dl>
          <h3>{{ l('trend') }}</h3>
          <div class="flex justify-around gap-1">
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
          <p v-for="event in detail.recent" :key="event.at" class="flex justify-between gap-2 border-t py-2">
            {{ l(event.page) }}
            <small>{{ date(event.at) }}</small>
          </p>
          <small v-if="!detail.recent?.length">{{ l('unknown') }}</small>
          <h3>{{ l('history') }}</h3>
          <small>{{ l('notice') }}</small>
        </template>
        <template v-if="selected || history">
          <button v-if="error" @click="retry++">{{ t('feedback.failed') }} · {{ l('retry') }}</button>
          <p v-else-if="busy">…</p>
          <p v-else-if="!records.length">{{ l('empty') }}</p>
          <button
            v-for="(r, i) in records"
            :key="i"
            class="flex w-full flex-wrap justify-between gap-2 border-t text-left"
            :disabled="!!selected"
            @click="selected = r.uid"
          >
            <b v-if="!selected">{{ byId.get(r.uid)?.p?.account_name }} · {{ byId.get(r.uid)?.email }}</b>
            <span>{{ date(r.started) }}</span>
            <small>{{ r.device }}</small>
          </button>
          <div v-if="page || records.length === 50" class="flex justify-center gap-3">
            <button :disabled="!page" @click="page--">{{ t('externalCustomers.previous') }}</button>
            <button :disabled="records.length < 50" @click="page++">{{ t('externalCustomers.next') }}</button>
          </div>
        </template>
      </component>
    </template>
  </div>
</template>
<style scoped>
.usage {
  overflow-wrap: anywhere;
}
.box {
  @apply rounded-xl border bg-card p-3;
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
  @apply grid w-full grid-cols-2 items-center gap-3 rounded-none p-3 text-left text-xs lg:grid-cols-[1.5fr_1fr_1fr_1fr] lg:text-sm;
}
h3 {
  @apply mb-2 mt-5 font-semibold;
}
</style>

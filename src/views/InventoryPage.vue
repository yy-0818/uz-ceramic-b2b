<script setup lang="ts">
import MobileActions from '@/components/ui/MobileActions.vue'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useField } from './layout/quick'
import { onBeforeUnmount } from 'vue'
import { useWords } from '@/components/finder/tools'
import { Calculator, Columns3, X, ArrowLeftRight } from 'lucide-vue-next'
const columnDialog = ref<HTMLDialogElement>()
const fw = useWords()
import { useLocalStorage } from '@vueuse/core'
import { allows } from '@/lib/staffPermissions'

import { shadeLabel, gradeLabel } from '@/lib/shadeLabel'

import { computed, ref, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { RefreshCw, Search, Warehouse, Bookmark, ArrowUpDown, ChevronDown } from 'lucide-vue-next'
import { useInventoryAccess } from '@/composables/useInventoryAccess'
import { useAuth } from '@/composables/useAuth'
import { supabase } from '@/lib/supabase'
import type { ProductWithColors } from '@/types/product'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Select from '@/components/ui/Select.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import Input from '@/components/ui/Input.vue'
import Card from '@/components/ui/Card.vue'

import { signal } from '@/lib/usageSignal'
type Row = {
  product_id?: string
  rates?: [number, number]

  model: string
  group?: string
  series?: string
  first?: number
  second?: number
  other?: number
  down?: number
  clearance?: number
  physical?: number
  held?: number
  heldByGrade?: Record<string, number>
  pending?: number
  available?: number
  shades?: { code: string; boxes: number }[]
  date?: string
  customer?: string
  no?: string
  grade?: string
  color?: string
  boxes?: number
}
type Field = Exclude<keyof Row, 'shades' | 'heldByGrade' | 'rates'>
const { t, locale, numberLocale } = useI18n()
const { appUser, account, isAdmin: admin } = useAuth()
const fullWarehouse = computed(() => admin.value || appUser.value?.role === 'guest')
const route = useRoute(),
  router = useRouter()
async function groupProducts() {
  // The reservation sheet may include models outside the ordinary warehouse groups.
  const extra = new Map<string, ProductWithColors>()
  if (includeReservations.value) {
    let after = '00000000-0000-0000-0000-000000000000'
    while (true) {
      const { data, error } = await supabase
        .from('v_products_with_colors')
        .select('*')
        .gt('reserved_boxes', 0)
        .gt('product_id', after)
        .order('product_id')
        .limit(500)
      if (error) throw error
      const page = (data ?? []) as unknown as ProductWithColors[]
      for (const p of page) {
        if (!p.reserved_boxes) continue
        const colors = (p.colors ?? []).filter((c) => c.reserved_boxes).map((c) => ({ ...c, boxes: c.reserved_boxes! }))
        const first = colors.reduce((n, c) => n + (c.stock_level === 1 ? c.boxes : 0), 0)
        extra.set(p.product_id, {
          ...p,
          colors,
          total_boxes_level1: first,
          total_boxes_level2: p.reserved_boxes - first,
        })
      }
      if (page.length < 500) break
      after = page[page.length - 1].product_id
    }
  }
  // Server-side sheet and manual grants are combined before pagination.
  let cursor = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const { data, error } = await supabase
      .from('customer_report_inventory')
      .select('*')
      .or('total_boxes_level1.gt.0,total_boxes_level2.gt.0')
      .gt('product_id', cursor)
      .order('product_id')
      .limit(500)
    if (error) throw error
    const page = (data ?? []) as unknown as ProductWithColors[]
    for (const p of page) {
      if (p.total_boxes_level1 + p.total_boxes_level2 > 0) extra.set(p.product_id, p)
    }
    if (page.length < 500) return [...extra.values()]
    cursor = page[page.length - 1].product_id
  }
}
const access = useInventoryAccess()
const orderingEnabled = ref(false)
const includeReservations = computed(() => orderingEnabled.value && access.value?.reservations && !fullWarehouse.value)
const modes = computed(() =>
  [false, true].filter((mode) => (mode ? access.value?.reservations : access.value?.inventory)),
)
const reserved = computed(
  () => !!access.value?.reservations && (!access.value.inventory || route.query.tab === 'reserved'),
)
const priorityOwner = computed(() =>
  includeReservations.value && appUser.value?.role === 'customer' && !account.value?.parent_id
    ? account.value?.id
    : undefined,
)
const priority = ref(false),
  saving = ref(false),
  priorityError = ref(false)
let priorityRequest = 0
async function updatePriority(first?: boolean) {
  const previous = priority.value
  if (first !== undefined) priority.value = first
  const id = ++priorityRequest
  priorityError.value = false
  saving.value = true
  try {
    const { data, error } = await supabase.rpc('reservation_priority' as never, { p_first: first ?? null } as never)
    if (error) throw error
    if (id !== priorityRequest) return
    if (data === null) orderingEnabled.value = false
    priority.value = data === true
  } catch {
    if (id === priorityRequest) {
      priority.value = previous
      priorityError.value = true
    }
  } finally {
    if (id === priorityRequest) saving.value = false
  }
}
watch(
  priorityOwner,
  (id) => {
    priorityRequest++
    priority.value = false
    if (id) void updatePriority()
  },
  { immediate: true },
)
const rows = shallowRef<Row[]>([])
const loading = ref(false),
  failure = ref(''),
  search = ref(''),
  filter = ref(''),
  page = ref(1)
const sort = ref<Field>('model'),
  desc = ref(false)
const grid = ref<HTMLElement>()
const desktop = useMediaQuery('(min-width: 768px)')
const canOpenModel = computed(() => allows(appUser.value, 'catalog') && (!reserved.value || includeReservations.value))
function catalogLink(row: Row) {
  return {
    name: 'catalog',
    query: {
      model: row.model,
      ...(reserved.value ? { level: row.grade?.startsWith('2') ? '2' : '1', color: row.color || '无色号' } : {}),
    },
  }
}
const grades = ['first', 'second', 'down', 'clearance', 'other'] as const

let request = 0
const checkedAt = ref<Date>()
const syncedAt = ref<Date>()
function timestamp(date: Date) {
  return date.toLocaleString(locale.value, { dateStyle: 'short', timeStyle: 'medium' })
}
async function load() {
  checkedAt.value = undefined
  syncedAt.value = undefined
  const id = ++request
  orderingEnabled.value = false
  rows.value = []
  failure.value = ''
  loading.value = true
  try {
    if (access.value?.reservations && !fullWarehouse.value) {
      const { data } = await supabase.rpc('reservation_ordering_enabled' as never)
      if (id !== request) return
      orderingEnabled.value = data === true
    }
    let result: Row[]
    if (fullWarehouse.value || reserved.value) {
      const data = await invokeCustomerService<{ rows: Row[] }>({
        action: reserved.value ? 'reservations' : 'inventory',
      })
      if (!Array.isArray(data.rows)) throw Error('Invalid inventory')
      result = data.rows
    } else {
      const parent = account.value?.parent_id || account.value?.id
      const products = parent ? await groupProducts() : []
      result = products.map((p) => ({
        product_id: p.product_id,
        model: p.model,
        rates: [p.conversion_rate, p.conversion_rate_level2 ?? p.conversion_rate],
        series: p.category,
        held: (p.colors ?? []).reduce((n, c) => n + (c.reserved_boxes ?? 0), 0),
        first:
          p.total_boxes_level1 -
          (p.colors ?? []).reduce((n, c) => n + (c.stock_level === 1 ? (c.reserved_boxes ?? 0) : 0), 0),
        second:
          p.total_boxes_level2 -
          (p.colors ?? []).reduce((n, c) => n + (c.stock_level === 2 ? (c.reserved_boxes ?? 0) : 0), 0),
        available: p.total_boxes_level1 + p.total_boxes_level2,
        shades: (p.colors ?? [])
          .filter((c) => c.stock_level === 1 && c.boxes > 0)
          .map((c) => ({ code: c.color_code, boxes: c.boxes })),
      }))
    }
    if (id === request) {
      rows.value = result
      checkedAt.value = new Date()
      if (!fullWarehouse.value && !reserved.value) {
        void invokeCustomerService<{ syncedAt?: string }>({ action: 'inventory-sync' })
          .then((data) => {
            if (id === request && data?.syncedAt && Number.isFinite(Date.parse(data.syncedAt)))
              syncedAt.value = new Date(data.syncedAt)
          })
          .catch(() => {
            /* Older servers have no sync metadata. */
          })
      }
    }
  } catch (error) {
    if (id === request)
      failure.value =
        error instanceof Error && 'code' in error && error.code === 'UNSUPPORTED_ACTION'
          ? 'inventory.outdated'
          : 'inventory.failed'
  } finally {
    if (id === request) loading.value = false
  }
}
const stockOwner = () => [appUser.value?.id, account.value?.id, account.value?.parent_id].join(':')
const lastStock = useField('/inventory')
const stockSession = stockOwner()
onBeforeUnmount(() => {
  if (stockSession !== stockOwner()) return
  lastStock.value = JSON.stringify({
    owner: stockOwner(),
    search: search.value,
    reserved: reserved.value,
    filter: filter.value,
    sort: sort.value,
    desc: desc.value,
  })
})
watch(
  [() => appUser.value?.id, () => appUser.value?.role, () => account.value?.id, access, reserved],
  () => {
    filter.value = ''
    search.value = typeof route.query.q === 'string' ? route.query.q : ''
    sort.value = reserved.value ? 'date' : 'model'
    desc.value = reserved.value
    if (!route.query.q && lastStock.value) {
      const last = JSON.parse(lastStock.value)
      if (last.owner === stockOwner() && last.reserved === reserved.value) {
        search.value = last.search
        filter.value = last.filter
        sort.value = last.sort
        desc.value = last.desc
      }
    }
    page.value = 1
    if (access.value && !modes.value.length) void router.replace('/catalog')
    if (
      modes.value.length &&
      appUser.value &&
      ['customer', 'fin_customer', 'admin', 'guest'].includes(appUser.value.role)
    )
      void load()
    else {
      request++
      rows.value = []
    }
  },
  { immediate: true, flush: 'sync' },
)
const fields = computed<Field[]>(() =>
  reserved.value
    ? ['model', ...(fullWarehouse.value ? (['customer'] as const) : []), 'no', 'grade', 'color', 'date', 'boxes']
    : fullWarehouse.value
      ? [
          'model',
          'group',
          'series',
          'first',
          'second',
          'down',
          'clearance',
          'other',
          'physical',
          'held',
          'pending',
          'available',
        ]
      : ['model', 'series', 'first', 'second', ...(includeReservations.value ? (['held'] as const) : []), 'available'],
)
const fieldKey = computed(() => 'finder:columns:' + appUser.value?.id + ':' + reserved.value + ':' + desktop.value)
const columns = useLocalStorage<Record<string, string[]>>('finder:stock-columns', {})
const hidden = computed({
  get: () => columns.value[fieldKey.value] || [],
  set: (v: string[]) => {
    columns.value[fieldKey.value] = v
  },
})
const displayFields = computed(() =>
  fields.value.filter((k) => ['model', mobileQuantity.value].includes(k) || !hidden.value.includes(k)),
)
watch(
  () => route.query.q,
  (v) => {
    if (route.path === '/inventory' && typeof v === 'string') search.value = v
  },
)
const labels: Partial<Record<Field, string>> = {
  model: 'share.model',
  first: 'share.one',
  second: 'share.two',
  held: 'share.held',
  grade: 'share.grade',
  color: 'share.color',
  boxes: 'share.boxes',
}
const label = (k: Field) =>
  t(k === 'available' && !fullWarehouse.value ? 'inventory.orderable' : (labels[k] ?? 'inventory.' + k))
const numeric = new Set<Field>([
  'first',
  'second',
  'down',
  'clearance',
  'other',
  'physical',
  'held',
  'pending',
  'available',
  'boxes',
])
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const filterKey = computed(() => (reserved.value ? (fullWarehouse.value ? 'customer' : 'grade') : 'series'))
const options = computed(() =>
  [...new Set(rows.value.map((r) => r[filterKey.value]).filter((v): v is string => !!v))].sort(collator.compare),
)
const matches = computed(() => {
  const q = search.value.trim().toLowerCase()
  const k = sort.value
  return rows.value
    .filter(
      (r) =>
        (!filter.value || r[filterKey.value] === filter.value) &&
        (!q ||
          [
            r.model,
            r.series,
            r.group,
            r.customer,
            r.no,
            r.color,
            r.color && shadeLabel(r.color, t),
            ...(r.shades ?? []).flatMap((s) => [s.code, shadeLabel(s.code, t)]),
          ].some((v) => v?.toLowerCase().includes(q))),
    )
    .sort(
      (a, b) =>
        (desc.value ? -1 : 1) *
          (numeric.has(k)
            ? Number(a[k] ?? 0) - Number(b[k] ?? 0)
            : collator.compare(String(a[k] ?? ''), String(b[k] ?? ''))) || collator.compare(a.model, b.model),
    )
})
const total = computed(() => {
  const sums: Partial<Record<Field, number>> = {}
  for (const r of matches.value)
    for (const k of fields.value) if (numeric.has(k)) sums[k] = (sums[k] ?? 0) + Number(r[k] ?? 0)
  return sums
})
const indicators = computed<Field[]>(() =>
  reserved.value
    ? ['boxes']
    : fullWarehouse.value
      ? ['physical', 'held', 'pending', 'available']
      : ['first', 'second', ...(includeReservations.value ? (['held'] as const) : []), 'available'],
)
const mobileQuantity = computed<Field>(() => (reserved.value ? 'boxes' : 'available'))
const mobileColumns = computed<Field[]>(() => {
  const secondary =
    displayFields.value.find((k) => k !== 'model' && k !== mobileQuantity.value && hidden.value.length > 0) ??
    (reserved.value ? 'date' : fields.value.includes('held') ? 'held' : 'first')
  return [
    'model',
    sort.value === 'model' || sort.value === mobileQuantity.value ? secondary : sort.value,
    mobileQuantity.value,
  ]
})
const expanded = shallowRef<Row>()
const detailFields = computed(() =>
  fields.value.filter(
    (k) => !mobileColumns.value.includes(k) && !(fullWarehouse.value && grades.some((grade) => grade === k)),
  ),
)
const square = ref(false)
function areaFor(row: Row, k: Field) {
  if (!row.rates) return
  const [r1, r2] = row.rates
  if (k === 'first' && r1 > 0) return (row.first ?? 0) * r1
  if (k === 'second' && r2 > 0) return (row.second ?? 0) * r2
  if (k === 'available' && r1 > 0 && r2 > 0 && (!row.held || r1 === r2))
    return (row.first ?? 0) * r1 + (row.second ?? 0) * r2 + (row.held ?? 0) * r1
}
function cell(row: Row, k: Field) {
  if (square.value && row.rates) {
    const area = areaFor(row, k)
    if (area != null) return format(Math.round(area * 1000) / 1000) + ' ㎡'
    if (numeric.has(k)) return format(Number(row[k] ?? 0)) + ' ' + t('customer.catalog.box')
  }
  if (k === 'color') return shadeLabel(row.color, t)
  if (k === 'grade') return gradeLabel(row.grade)
  return numeric.has(k) ? format(Number(row[k] ?? 0)) : row[k] || '—'
}
const shades = computed(() =>
  [...new Set(matches.value.flatMap((r) => r.shades?.map((s) => s.code) ?? []))].sort(collator.compare),
)
const pageCount = computed(() => Math.max(1, Math.ceil(matches.value.length / 60)))
const visible = computed(() => matches.value.slice((page.value - 1) * 60, page.value * 60))
watch(search, (value, _, cleanup) => {
  const timer = setTimeout(() => {
    const product = rows.value.find((r) => r.product_id && r.model.toLowerCase() === value.trim().toLowerCase())
    if (product?.product_id) signal('lookup', [product.product_id])
  }, 650)
  cleanup(() => clearTimeout(timer))
})
watch([search, filter, sort, desc, rows], () => {
  page.value = 1
})
watch([page, matches, desktop], () => {
  expanded.value = undefined
  grid.value?.scrollTo(0, 0)
})
function turnPage(step: number) {
  page.value += step
  if (!desktop.value) grid.value?.scrollIntoView({ block: 'start' })
}
function reorder(k: Field) {
  desc.value = sort.value === k ? !desc.value : numeric.has(k)
  sort.value = k
}
function tab(active: boolean) {
  void router.replace({ path: '/inventory', query: active ? { tab: 'reserved' } : {} })
}
const modelCount = computed(() => new Set(matches.value.map((r) => r.model)).size)
const format = (n: number) => n.toLocaleString(numberLocale.value)
function clearFilters() {
  search.value = ''
  filter.value = ''
}

const pullEnabled = onPageRefresh(
  async () => {
    await load()
    return !failure.value
  },
  { busy: () => loading.value || saving.value, when: () => !!modes.value.length },
)
</script>
<template>
  <section v-if="modes.length" class="min-w-0 space-y-2 sm:space-y-3 md:flex md:min-h-[22rem] md:flex-1 md:flex-col">
    <div class="flex flex-wrap items-center gap-2">
      <div class="ui-tabs flex-1 basis-max text-sm max-md:!flex-nowrap max-md:basis-0 max-md:min-w-0">
        <button
          v-for="mode in modes"
          :key="String(mode)"
          class="flex min-h-10 items-center gap-2 rounded-xl px-3 max-md:!px-1 max-md:text-xs max-md:!flex-1 max-md:min-w-0 [overflow-wrap:anywhere] text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          :aria-pressed="mode === reserved"
          @click="tab(mode)"
        >
          <component :is="mode ? Bookmark : Warehouse" class="size-4 shrink-0 max-[380px]:hidden" />
          {{
            t(
              mode
                ? fullWarehouse
                  ? 'inventory.reserved'
                  : 'inventory.own'
                : fullWarehouse
                  ? 'inventory.all'
                  : 'inventory.mine',
            )
          }}
        </button>
      </div>
      <div class="flex items-center gap-2 flex-wrap text-sm mr-auto">
        <MobileActions :inline="reserved || (fullWarehouse && !allows(appUser, 'catalog'))">
          <button
            v-if="!reserved && !fullWarehouse"
            class="rounded-lg bg-muted p-2 text-xs font-semibold"
            :aria-pressed="square"
            @click="square = !square"
          >
            <ArrowLeftRight class="md:hidden" />
            {{ t('customer.catalog.box') }} ⇄ ㎡
          </button>
          <RouterLink
            v-if="allows(appUser, 'catalog') && !reserved"
            class="text-sm text-primary inline-flex min-h-10 items-center px-2 hover:bg-muted rounded-lg"
            :to="{ path: '/catalog', query: { hub: 'area', q: search || undefined } }"
          >
            <Calculator class="md:hidden" />
            {{ fw('find') }}
            <span class="hidden md:inline">›</span>
          </RouterLink>
          <button
            class="border bg-card px-3 rounded-lg inline-flex items-center gap-2 min-h-10 max-md:size-11 max-md:justify-center max-md:p-0"
            :aria-label="fw('columns')"
            @click="columnDialog?.showModal()"
          >
            <Columns3 class="size-4" />
            <span class="action-label hidden md:inline">{{ fw('columns') }}</span>
            <span v-if="hidden.length" class="action-label hidden md:inline">· {{ hidden.length }}</span>
          </button>
        </MobileActions>
        <dialog
          ref="columnDialog"
          class="bg-card text-foreground border rounded-2xl shadow-lg m-auto w-[min(92vw,25rem)] max-h-[80dvh] backdrop:bg-black/30"
          :aria-label="fw('columns')"
          @click.self="columnDialog?.close()"
        >
          <div class="p-3">
            <div class="flex items-center justify-between border-b pl-2">
              <b>{{ fw('columns') }}</b>
              <button
                class="size-11 grid place-items-center"
                @click="columnDialog?.close()"
                :aria-label="t('common.close')"
              >
                <X class="size-4" />
              </button>
            </div>
            <div class="grid grid-cols-2 gap-x-3 gap-y-1 p-2">
              <span class="col-span-2 text-xs text-muted-foreground">{{ fw('local') }}</span>
              <label
                class="inline-flex items-center gap-2 min-h-10 cursor-pointer"
                v-for="k in fields.filter((c) => c !== 'model' && c !== mobileQuantity)"
                :key="k"
              >
                <input
                  type="checkbox"
                  :checked="!hidden.includes(k)"
                  @change="hidden = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k]"
                />
                {{ label(k) }}
              </label>
            </div>
            <button class="min-h-11 px-2 text-primary" @click="hidden = []">{{ t('resetCols') }}</button>
          </div>
        </dialog>
      </div>
      <label
        v-if="priorityOwner"
        class="order-last flex min-h-8 w-full cursor-pointer items-center gap-2 text-xs font-medium sm:order-none sm:w-auto"
      >
        <input
          type="checkbox"
          class="size-4 accent-primary"
          :checked="priority"
          :disabled="saving"
          @change="updatePriority(!priority)"
        />
        {{ t('inventory.priority') }}
        <span v-if="priorityError" role="alert" class="text-destructive">{{ t('inventory.priorityError') }}</span>
      </label>
      <Button
        v-if="!pullEnabled"
        variant="outline"
        size="icon"
        :aria-label="t('common.refresh')"
        :disabled="loading"
        @click="load"
      >
        <RefreshCw class="size-4" :class="{ 'animate-spin': loading }" />
      </Button>
    </div>
    <Card class="overflow-hidden md:flex md:min-h-0 md:flex-1 md:flex-col">
      <div class="flex gap-1.5 border-b p-2 sm:gap-2 sm:p-3">
        <div class="relative min-w-0 flex-1">
          <Search
            class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 sm:left-3 text-muted-foreground"
          />
          <Input
            v-model="search"
            type="search"
            class="h-11 pl-8 pr-2 placeholder:text-xs sm:pl-9 sm:pr-3.5 sm:placeholder:text-sm"
            :placeholder="t(reserved ? 'inventory.searchReserved' : 'inventory.search')"
            :aria-label="t('common.search')"
          />
        </div>
        <Skeleton v-loading-surface v-if="loading" class="h-11 w-[34%] max-w-32 rounded-xl sm:w-48 sm:max-w-none" />
        <Select
          v-else-if="options.length"
          v-model="filter"
          :options="[
            { value: '', label: label(filterKey) + ' · ' + t('child.all') },
            ...options.map((value) => ({ value, label: filterKey === 'grade' ? gradeLabel(value) : value })),
          ]"
          :aria-label="label(filterKey)"
          class="h-11 w-[34%] max-w-32 gap-1 px-2 text-xs sm:w-48 sm:max-w-none sm:gap-2 sm:px-3.5 sm:text-sm"
        />
      </div>
      <div v-loading-surface v-if="loading" role="status" class="md:min-h-0 md:flex-1 md:overflow-hidden">
        <span class="sr-only">{{ t('common.loading') }}</span>
        <div class="stock-summary" :class="{ 'stock-summary--reserved': reserved }">
          <div v-for="i in indicators.length + 1" :key="i">
            <Skeleton class="my-0.5 h-3 w-10 max-w-full" />
            <Skeleton class="my-0.5 h-3 w-14 max-w-full sm:w-20" />
          </div>
        </div>
        <div class="stock-meta">
          <Skeleton v-if="!reserved" class="h-4 w-2/3" />
          <Skeleton class="h-4 w-1/2 max-w-44" />
        </div>
        <div v-if="!desktop">
          <div class="stock-line items-center border-b">
            <Skeleton v-for="k in mobileColumns" :key="k" class="h-3 w-2/3 justify-self-end first:justify-self-start" />
            <div class="grid h-11 place-items-center"><Skeleton class="size-4" /></div>
          </div>
          <div class="divide-y">
            <div v-for="i in 8" :key="i" class="stock-line items-center">
              <div class="flex h-12 items-center"><Skeleton class="h-4 w-3/4" /></div>
              <Skeleton class="ml-auto h-4 w-2/3" />
              <Skeleton class="ml-auto h-4 w-3/4" />
              <Skeleton class="size-3 justify-self-center" />
            </div>
          </div>
        </div>
        <template v-else>
          <div v-for="i in 9" :key="i" class="grid grid-cols-6 items-center gap-5 px-3 py-4">
            <Skeleton class="h-4" :class="i % 2 ? 'w-3/4' : 'w-full'" />
            <Skeleton v-for="j in 5" :key="j" class="ml-auto h-4 w-2/3" />
          </div>
        </template>
      </div>
      <p v-else-if="failure" role="alert" class="p-8 text-center text-destructive">{{ t(failure) }}</p>
      <template v-else>
        <div class="stock-summary" :class="{ 'stock-summary--reserved': reserved }">
          <div>
            {{ t('inventory.models') }}
            <strong class="text-foreground">{{ format(modelCount) }}</strong>
          </div>
          <div
            v-for="k in indicators"
            :key="k"
            :class="k === 'available' && 'bg-primary/10 text-primary font-bold stock-available'"
          >
            {{ label(k) }}
            <strong
              :class="(total[k] ?? 0) < 0 ? 'text-destructive' : k === 'available' ? 'text-primary' : 'text-foreground'"
            >
              {{ format(total[k] ?? 0) }}
              <small v-if="square && !reserved && !fullWarehouse">{{ t('customer.catalog.box') }}</small>
            </strong>
          </div>
        </div>
        <div class="stock-meta">
          <span v-if="fullWarehouse && !reserved">{{ t('trade.formula') }}</span>
          <span v-if="!fullWarehouse && !reserved">
            {{ syncedAt ? t('trade.synced') + ' · ' + timestamp(syncedAt) : t('trade.unknown') }}
          </span>
          <span v-if="checkedAt">{{ t('trade.checked') }} · {{ timestamp(checkedAt) }}</span>
        </div>
        <div v-if="!matches.length" class="trade-empty" role="status">
          <Search aria-hidden="true" />
          <p>{{ t('inventory.empty') }}</p>
          <Button v-if="search || filter" variant="outline" @click="clearFilters">
            {{ t('ledgerHistory.clear') }}
          </Button>
        </div>
        <div v-else-if="!desktop" ref="grid" class="scroll-mt-24 md:hidden">
          <div class="stock-line border-b text-xs text-muted-foreground">
            <button
              v-for="k in mobileColumns"
              :key="k"
              type="button"
              class="min-h-10 text-right first:text-left"
              :class="sort === k && 'text-primary font-semibold'"
              @click="reorder(k)"
            >
              {{ label(k) }}
              <span v-if="sort === k" aria-hidden="true">{{ desc ? ' ↓' : ' ↑' }}</span>
              <span v-if="sort === k" class="sr-only">
                {{ t(desc ? 'inventory.descending' : 'inventory.ascending') }}
              </span>
            </button>
            <Select
              icon-only
              class="h-11 w-full justify-center rounded-lg border-0 bg-transparent p-0"
              :aria-label="t('inventory.sort')"
              :title="label(sort)"
              :model-value="sort"
              :options="fields.map((value) => ({ value, label: label(value) }))"
              @update:model-value="(value) => value && reorder(value)"
            >
              <template #selected><ArrowUpDown class="size-4" aria-hidden="true" /></template>
            </Select>
          </div>
          <ul class="stock-list divide-y tabular-nums">
            <li v-for="(row, index) in visible" :key="index">
              <div class="stock-line items-center text-sm" :class="expanded === row && 'bg-muted/40'">
                <RouterLink
                  v-if="canOpenModel"
                  :to="catalogLink(row)"
                  class="flex min-h-12 items-center font-semibold text-primary"
                >
                  {{ row.model }}
                </RouterLink>
                <button
                  type="button"
                  class="grid min-h-12 grid-cols-subgrid items-center text-right"
                  :class="canOpenModel ? 'col-span-3' : 'col-span-4'"
                  :aria-expanded="expanded === row"
                  :aria-label="row.model + ' · ' + label(mobileQuantity) + ' ' + cell(row, mobileQuantity)"
                  @click="expanded = expanded === row ? undefined : row"
                >
                  <strong v-if="!canOpenModel" class="text-left font-semibold">{{ row.model }}</strong>
                  <span class="text-xs text-muted-foreground">{{ cell(row, mobileColumns[1]!) }}</span>
                  <strong class="font-semibold text-primary">{{ cell(row, mobileQuantity) }}</strong>
                  <ChevronDown
                    class="size-4 justify-self-center text-muted-foreground"
                    :class="expanded === row && 'rotate-180'"
                  />
                </button>
              </div>
              <div v-if="expanded === row" class="space-y-2 bg-muted/40 px-3 pb-3 text-xs [overflow-wrap:anywhere]">
                <dl class="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div v-for="k in detailFields" :key="k" class="flex flex-wrap justify-between gap-x-1">
                    <dt class="text-muted-foreground">{{ label(k) }}</dt>
                    <dd class="font-medium">{{ cell(row, k) }}</dd>
                  </div>
                </dl>
                <dl v-if="fullWarehouse && !reserved" class="border-t pt-1">
                  <div
                    v-for="k in grades.filter((g) => g !== mobileColumns[1] || row.heldByGrade?.[g])"
                    :key="k"
                    class="flex items-center gap-2 py-1"
                  >
                    <dt>{{ label(k) }}</dt>
                    <dd v-if="row.heldByGrade?.[k]" class="text-muted-foreground">
                      {{ label('held') }} {{ format(row.heldByGrade[k]!) }}
                    </dd>
                    <dd class="ml-auto font-medium">{{ cell(row, k) }}</dd>
                  </div>
                </dl>
                <div v-if="row.shades?.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2">
                  <span class="text-muted-foreground">{{ label('color') }}</span>
                  <span v-for="shade in row.shades" :key="shade.code">
                    {{ shadeLabel(shade.code, t) }}
                    <b class="ml-1 text-primary">{{ format(shade.boxes) }}</b>
                  </span>
                </div>
              </div>
            </li>
          </ul>
        </div>
        <div v-else ref="grid" class="stock-table hidden overflow-auto md:block">
          <table class="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead>
              <tr>
                <th
                  v-for="k in displayFields"
                  :key="k"
                  :aria-sort="sort === k ? (desc ? 'descending' : 'ascending') : 'none'"
                >
                  <button class="inline-flex items-center gap-1 py-2" @click="reorder(k)">
                    {{ label(k) }}
                    <ArrowUpDown v-if="sort !== k" class="size-3 opacity-50" />
                    <span v-else>{{ desc ? '↓' : '↑' }}</span>
                  </button>
                </th>
                <th v-for="code in shades" :key="'c' + code">{{ shadeLabel(code, t) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in visible" :key="index">
                <td
                  v-for="k in displayFields"
                  :key="k"
                  :class="{
                    'text-primary font-bold bg-primary/5': k === 'available' || k === 'boxes',
                    'text-blue-600 dark:text-blue-400': k === 'first',
                    'text-emerald-600 dark:text-emerald-400': k === 'second',
                  }"
                >
                  <RouterLink
                    v-if="k === 'model' && canOpenModel"
                    class="text-primary hover:underline"
                    :to="catalogLink(row)"
                  >
                    {{ row.model }}
                  </RouterLink>
                  <template v-else>{{ cell(row, k) }}</template>
                  <span
                    v-if="fullWarehouse && row.heldByGrade?.[k]"
                    class="mt-1 block rounded-md bg-muted px-1 text-xs text-muted-foreground"
                  >
                    {{ t('share.held') }} {{ format(row.heldByGrade[k]!) }}
                  </span>
                </td>
                <td v-for="code in shades" :key="'c' + code">
                  {{ row.shades?.find((s) => s.code === code)?.boxes?.toLocaleString(numberLocale) ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="pageCount > 1" class="flex items-center justify-end gap-3 border-t p-2 text-sm">
          <Button variant="outline" :disabled="page <= 1" @click="turnPage(-1)">{{ t('inventory.prev') }}</Button>
          {{ page }} / {{ pageCount }}
          <Button variant="outline" :disabled="page >= pageCount" @click="turnPage(1)">
            {{ t('inventory.next') }}
          </Button>
        </div>
      </template>
    </Card>
  </section>
</template>
<style scoped>
.stock-line {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) 2.75rem;
  padding-left: 0.75rem;
  column-gap: 0.25rem;
  overflow-wrap: anywhere;
}
.stock-meta {
  @apply flex flex-col gap-x-3 gap-y-1 border-b px-3 py-2 text-xs text-muted-foreground tabular-nums md:flex-row md:flex-wrap md:justify-between;
}
.stock-summary {
  @apply flex overflow-x-auto divide-x border-b bg-muted/30 py-1.5 text-center text-[11px] leading-4 text-muted-foreground sm:text-xs;
}
.stock-summary > div {
  @apply flex flex-1 flex-col items-center justify-between gap-0.5 px-0.5 md:flex-row md:justify-center md:gap-2 md:px-2;
}
.stock-summary strong {
  @apply whitespace-nowrap text-[clamp(10px,3.3vw,14px)] tabular-nums sm:text-sm;
}
.stock-summary .stock-available strong {
  font-weight: 800;
}
.stock-table {
  flex: 1;
  min-height: 0;
}
@media (max-width: 767px) {
  .stock-summary--reserved > div {
    @apply flex-row justify-center gap-2;
  }
}
th,
td {
  @apply border-b border-r px-3;
}
td {
  @apply py-3;
}
th {
  @apply sticky top-0 z-10 bg-muted text-xs text-muted-foreground;
}
tr > :first-child {
  @apply sticky left-0 bg-card text-left font-semibold;
}
thead th:first-child {
  @apply z-20 bg-muted;
}
tbody tr:hover td {
  @apply bg-accent;
}
</style>

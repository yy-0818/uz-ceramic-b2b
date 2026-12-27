<script setup lang="ts">
import { productImageUrl } from '@/lib/productImages'
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import Select from '@/components/ui/Select.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { signal } from '@/lib/usageSignal'
import { ref, computed, watch, shallowRef, onActivated, onDeactivated, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { createReusableTemplate, useLocalStorage, useWindowSize } from '@vueuse/core'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'radix-vue'
import { useSales } from '@/views/trade/access'
import { useTradeWords } from '@/views/trade/words'
import { accessible } from '@/lib/staffPermissions'
import { ListChecks, Package, ScanSearch, SlidersHorizontal, PackageCheck, History } from 'lucide-vue-next'
const sales = useSales(),
  trade = useTradeWords(),
  batch = ref(false),
  picks = ref<string[]>([])
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import type { ProductWithColors as Product } from '@/types/product'
import { useProducts } from '@/composables/useProducts'
import { useCart } from '@/composables/useCart'
import {
  ChevronLeft,
  Ellipsis,
  X,
  Search,
  Star,
  Monitor,
  Grid2X2,
  List,
  Table2,
  Calculator,
  RefreshCw,
  ChevronRight,
  Bookmark,
  Image as Photo,
} from 'lucide-vue-next'
import { fits, demand, useWords, sizeOf, codeOf } from './tools'
import { surface } from '@/lib/tileFinish'
import { shadeLabel } from '@/lib/shadeLabel'
import Alerts from './Alerts.vue'
const props = defineProps<{ products: Product[]; uid: string; groups: Map<string, string> }>()
const emit = defineEmits<{ refresh: []; term: [string] }>()
const route = useRoute(),
  router = useRouter(),
  { appUser } = useAuth(),
  { t, n: formatCount } = useI18n(),
  w = useWords(),
  cart = useCart()
const { fetchCatalogDetails } = useProducts()
const customer = computed(() => ['customer', 'fin_customer'].includes(appUser.value?.role || ''))
const fav = computed<boolean>(
  (previous) => customer.value && (route.path === '/catalog' ? route.query.hub === 'fav' : !!previous),
)
const showFilters = ref(false)
const { width } = useWindowSize()
const phone = computed(() => width.value < 768)
const searchHint = computed(() =>
  phone.value ? t(width.value < 410 ? 'workspace.modelSearch' : 'modify.search') : t('common.search') + ' · 600×600',
)
const moreOpen = ref(false)
watch(phone, () => {
  moreOpen.value = false
})
const [DefineActions, FinderActions] = createReusableTemplate()
const [DefineModes, FinderModes] = createReusableTemplate()
const viewNames = computed(() => ({ grid: t('catalogUi.gallery'), list: t('catalogUi.list'), table: w('table') }))
const canBatch = computed(() => appUser.value && accessible(appUser.value, '/purchase'))
const key = 'finder:' + props.uid + ':'
const mobileMode = useLocalStorage(key + 'phone', appUser.value?.role === 'admin' ? 'list' : 'grid')
const desktopMode = useLocalStorage(key + 'desktop', appUser.value?.role === 'admin' ? 'table' : 'grid')
const mode = computed({
  get: () => (phone.value ? mobileMode.value : desktopMode.value),
  set: (v: string) => {
    if (phone.value) mobileMode.value = v
    else desktopMode.value = v
  },
})
const recent = useLocalStorage<string[]>(key + 'recent', [])
const saved = useLocalStorage(key + 'filter', '')
const q = ref(''),
  category = ref(''),
  size = ref(''),
  finish = ref(''),
  group = ref(''),
  stock = ref(false),
  recentOnly = ref(false)
const level = ref(1),
  area = ref(''),
  loss = ref('5'),
  minimum = ref(''),
  same = ref(true),
  advanced = ref(false),
  limit = ref(24)
const marks = ref<string[]>([]),
  busy = ref(false),
  failed = ref(false),
  saving = ref(false),
  markError = ref(false)
const labels = useLocalStorage<Record<string, string[]>>(key + 'collections', {})
const label = ref(''),
  tagId = ref('')
const groupNames = computed(() => [...new Set(marks.value.flatMap((id) => labels.value[id] || []))])
function tag(id: string, name: string) {
  if (!name.trim()) return
  const list = labels.value[id] || []
  labels.value[id] = list.includes(name) ? list.filter((x) => x !== name) : [...list, name]
  label.value = ''
}
let marksVersion = 0
const table = () => (supabase as any).from('customer_bookmarks')
async function loadMarks() {
  if (!customer.value) return
  const request = ++marksVersion
  const { data, error } = await table().select('product_id').eq('user_id', props.uid).eq('grade', 0)
  if (request !== marksVersion) return
  markError.value = !!error
  if (!error) marks.value = (data || []).map((x: { product_id: string }) => x.product_id)
}
async function toggle(id: string) {
  if (saving.value) return
  saving.value = true
  try {
    const row = { user_id: props.uid, product_id: id, grade: 0, shade: '' }
    const { error } = marks.value.includes(id) ? await table().delete().match(row) : await table().insert(row)
    if (error) throw error
    if (!marks.value.includes(id)) signal('favorite', [id])
    await loadMarks()
  } catch {
    markError.value = true
  } finally {
    saving.value = false
  }
}
const cats = computed(() => [...new Set(props.products.map((p) => codeOf(p.category)).filter(Boolean))].sort())
const sizes = computed(() => [...new Set(props.products.map(sizeOf).filter(Boolean))])
const draft = () => ({
  q: q.value,
  category: category.value,
  size: size.value,
  finish: finish.value,
  level: level.value,
  area: area.value,
  loss: loss.value,
  minimum: minimum.value,
  same: same.value,
  shade: requestedShade.value,
  stock: stock.value,
})
const requestedShade = ref('')
const active = ref<ReturnType<typeof draft>>()
const filterCount = computed(
  () => [category.value, size.value, finish.value, stock.value, recentOnly.value].filter(Boolean).length,
)
function clearFilters() {
  category.value = size.value = finish.value = ''
  stock.value = recentOnly.value = false
}
function toggleFilters() {
  showFilters.value = !showFilters.value
  if (phone.value && showFilters.value) advanced.value = false
}
function toggleDemand() {
  moreOpen.value = false
  advanced.value = !advanced.value
  if (phone.value && advanced.value) showFilters.value = false
}
function toggleBatch() {
  moreOpen.value = false
  batch.value = !batch.value
  picks.value = []
}
function switchView(view: string) {
  mode.value = view
  moreOpen.value = false
}
const detail = shallowRef(new Map<string, Product>())
let generation = 0
function reset() {
  clearFilters()
  q.value = area.value = minimum.value = group.value = ''
  requestedShade.value = ''
  level.value = 1
  loss.value = '5'
  same.value = true
  active.value = undefined
  failed.value = false
}
function restore() {
  if (!saved.value) return
  try {
    const s = JSON.parse(saved.value)
    q.value = s.q
    category.value = s.category
    size.value = s.size
    finish.value = s.finish
    level.value = s.level
    area.value = s.area
    loss.value = s.loss
    minimum.value = s.minimum
    requestedShade.value = s.shade || ''
    same.value = s.same
    stock.value = s.stock
    advanced.value = true
    void apply()
  } catch {
    saved.value = ''
  }
}
const base = computed(() =>
  props.products
    .filter(
      (p) =>
        (!fav.value ||
          (marks.value.includes(p.product_id) &&
            (!group.value || labels.value[p.product_id]?.includes(group.value)))) &&
        (!recentOnly.value || recent.value.includes(p.product_id)) &&
        (!stock.value || p.total_boxes_level1 + p.total_boxes_level2 > 0) &&
        (!category.value || codeOf(p.category) === category.value) &&
        (!size.value || sizeOf(p) === size.value) &&
        (!finish.value || surface(p.category, props.groups).finish === finish.value) &&
        (fits(p, q.value) ||
          p.colors?.some((c) => c.color_code.toLowerCase().includes(q.value.toLowerCase())) ||
          (p as Product & { color_codes?: string[] }).color_codes?.some((c) =>
            c.toLowerCase().includes(q.value.toLowerCase()),
          )),
    )
    .sort((a, b) =>
      recentOnly.value
        ? recent.value.indexOf(a.product_id) - recent.value.indexOf(b.product_id)
        : Number(b.model.toLowerCase() === q.value.toLowerCase()) -
            Number(a.model.toLowerCase() === q.value.toLowerCase()) || a.model.localeCompare(b.model),
    ),
)
watch(q, (value) => emit('term', value))
const num = (x: string) => Number(x.replace(',', '.'))
const invalid = computed(
  () =>
    (!!area.value &&
      (!/^\d+([.,]\d{1,3})?$/.test(area.value) ||
        num(area.value) <= 0 ||
        num(area.value) > 1000000 ||
        !/^\d+([.,]\d{1,2})?$/.test(loss.value) ||
        num(loss.value) > 100)) ||
    (!!minimum.value && !/^[1-9]\d{0,7}$/.test(minimum.value)),
)
const need = (p: Product) => Math.max(+minimum.value, demand(p, level.value, num(area.value), num(loss.value)))
const quantity = (p: Product) => (level.value === 1 ? p.total_boxes_level1 : p.total_boxes_level2)
function spec(p: Product) {
  const shades = (p.colors || [])
    .filter(
      (c) =>
        c.stock_level === level.value &&
        (!requestedShade.value || c.color_code.toLowerCase() === requestedShade.value.toLowerCase()),
    )
    .map((c) => ({
      code: c.color_code,
      n: Math.max(0, c.boxes - cart.qtyOfColor(p.product_id, c.color_code, level.value as 1 | 2)),
    }))
    .sort((a, b) => b.n - a.n)
  return { best: shades[0], sum: shades.reduce((s, c) => s + c.n, 0) }
}
watch(
  [base, area, loss, minimum, same, level, requestedShade],
  () => {
    generation++
    busy.value = false
    active.value = undefined
    limit.value = 24
    failed.value = false
  },
  { flush: 'sync' },
)
async function apply() {
  if (invalid.value) return
  const token = ++generation
  failed.value = false
  busy.value = true
  try {
    const candidates = base.value.filter((p) => quantity(p) >= Math.max(1, need(p)))
    const ids = candidates.filter((p) => 'color_codes' in p).map((p) => p.product_id)
    const rows = new Map<string, Product>()
    for (let i = 0; i < ids.length; i += 80) {
      if (token !== generation) return
      for (const p of await fetchCatalogDetails(ids.slice(i, i + 80))) rows.set(p.product_id, p)
    }
    if (token !== generation) return
    if (ids.some((id) => !rows.has(id))) throw Error()
    detail.value = rows
    active.value = draft()
    if (phone.value) advanced.value = false
  } catch {
    if (token === generation) failed.value = true
  } finally {
    if (token === generation) busy.value = false
  }
}
const results = computed(() =>
  base.value.flatMap((row) => {
    if (!active.value) return [{ p: row, n: 0, best: undefined as { code: string; n: number } | undefined, sum: 0 }]
    const p = detail.value.get(row.product_id) ?? row
    if ('color_codes' in p || (area.value && !demand(p, level.value, num(area.value), num(loss.value)))) return []
    const { best, sum } = spec(p),
      n = need(p)
    return !best || Math.min(quantity(p), same.value ? best.n : sum) < Math.max(n, 1) ? [] : [{ p, n, best, sum }]
  }),
)
function moveFocus(event: KeyboardEvent) {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
  const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('.tile')]
  const i = buttons.indexOf(event.target as HTMLButtonElement)
  if (i < 0) return
  event.preventDefault()
  buttons[i + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
}
const display = ref<HTMLDialogElement>(),
  shown = ref<Product>(),
  showing = ref(false)
function open(p: Product, color?: string) {
  const navigate = route.query.product ? router.replace : router.push
  void navigate({
    path: '/catalog',
    query: {
      ...route.query,
      product: p.product_id,
      level: active.value ? level.value : undefined,
      color: active.value && (same.value || requestedShade.value) ? color : undefined,
    },
  })
}
let previousContext = ''
watch(
  () => [route.path, route.query.hub, route.query.q, route.query.code],
  (v, old) => {
    if (route.path !== '/catalog' || previousContext === JSON.stringify(v)) return
    previousContext = JSON.stringify(v)
    showFilters.value = false
    reset()
    q.value = String(route.query.q || '')
    category.value = String(route.query.code || '')
    advanced.value = route.query.hub === 'area'
    recentOnly.value = route.query.hub === 'recent'
    if (!old || fav.value) void loadMarks()
  },
  { immediate: true },
)
watch(
  () => route.query.product,
  async (id, old) => {
    if (old && !id && route.path === '/catalog') {
      await loadMarks()
      await nextTick()
      document.getElementById('finder-' + old)?.scrollIntoView({ block: 'center' })
    }
  },
)
onActivated(() => {
  if (customer.value) void loadMarks()
})
onDeactivated(() => {
  moreOpen.value = false
  display.value?.close()
  generation++
  busy.value = false
})
watch(shown, (product) => {
  if (product) signal('view', [product.product_id])
})
watch(q, (value, _, cleanup) => {
  const timer = setTimeout(() => {
    const item = results.value.find((r) => r.p.model.toLowerCase() === value.trim().toLowerCase())
    if (item) signal('lookup', [item.p.product_id])
  }, 650)
  cleanup(() => clearTimeout(timer))
})
const pullEnabled = onPageRefresh(
  async () => {
    await loadMarks()
    return !markError.value
  },
  { section: true, when: () => !!customer.value && !route.query.product, busy: () => saving.value },
)
</script>
<template>
  <section class="finder">
    <DefineModes>
      <div class="view-modes" role="group" :aria-label="w('mode')">
        <button
          v-for="(icon, k) in { grid: Grid2X2, list: List, table: Table2 }"
          :key="k"
          :aria-pressed="mode === k"
          :class="{ on: mode === k }"
          :aria-label="viewNames[k]"
          :title="viewNames[k]"
          @click="switchView(k)"
        >
          <component :is="icon" :size="17" />
          <span v-if="phone">{{ viewNames[k] }}</span>
        </button>
      </div>
    </DefineModes>
    <DefineActions>
      <div class="finder-actions">
        <button
          v-if="canBatch"
          :class="{ on: batch }"
          :title="trade('selectAll')"
          :aria-pressed="batch"
          @click="toggleBatch"
        >
          <ListChecks :size="17" />
          <span>{{ trade('selectAll') }}</span>
          <b v-if="picks.length" class="picked">{{ picks.length }}</b>
        </button>
        <button :title="w('find')" :aria-expanded="advanced" @click="toggleDemand" :class="{ on: advanced }">
          <Calculator :size="17" />
          <span>{{ w('find') }}</span>
        </button>
        <button
          :title="w('display')"
          :aria-label="w('display')"
          @click="
            () => {
              moreOpen = false
              shown = undefined
              showing = true
              display?.showModal()
            }
          "
        >
          <Monitor :size="17" />
          <span>{{ w('display') }}</span>
        </button>
        <button
          v-if="!pullEnabled"
          :aria-label="w('refresh')"
          @click="
            () => {
              moreOpen = false
              emit('refresh')
              loadMarks()
            }
          "
        >
          <RefreshCw :size="16" />
          <span v-if="phone">{{ w('refresh') }}</span>
        </button>
      </div>
    </DefineActions>
    <div class="finder-panel">
      <div v-if="phone" class="phone-head">
        <nav class="finder-nav" :aria-label="w('hub')">
          <RouterLink to="/catalog" :aria-label="t('nav.catalog')" aria-current-value="false">
            <ChevronLeft :size="21" />
          </RouterLink>
          <h2>{{ fav ? w('fav') : w('hub') }}</h2>
          <small class="count" aria-live="polite">
            {{ formatCount(results.length) }}
            <span>{{ w('items') }}</span>
          </small>
          <RouterLink
            v-if="customer"
            :to="fav ? '/catalog?hub=find' : '/catalog?hub=fav'"
            :aria-label="fav ? w('hub') : w('fav')"
            aria-current-value="false"
          >
            <component :is="fav ? ScanSearch : Star" :size="19" />
          </RouterLink>
        </nav>
        <button v-if="batch && canBatch" class="batch-cancel" @click="toggleBatch">
          {{ t('common.cancel') }} · {{ picks.length }}
        </button>
        <PopoverRoot v-else v-model:open="moreOpen">
          <PopoverTrigger as-child>
            <button class="more" :aria-label="t('common.more')"><Ellipsis :size="21" /></button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              align="end"
              :side-offset="5"
              :collision-padding="12"
              :aria-label="t('common.more')"
              class="menu-surface finder-menu max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto overscroll-contain p-2"
              @close-auto-focus="showing && $event.preventDefault()"
            >
              <FinderModes />
              <FinderActions />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
      <div v-else class="head">
        <nav class="finder-nav" :aria-label="w('hub')">
          <RouterLink :title="t('nav.catalog')" to="/catalog" aria-current-value="false">
            <Package class="mini" :size="18" />
            <span class="caption">{{ t('nav.catalog') }}</span>
          </RouterLink>
          <RouterLink
            :aria-current-value="fav ? 'false' : 'page'"
            :title="w('hub')"
            to="/catalog?hub=find"
            :aria-current="!fav ? 'page' : undefined"
          >
            <ScanSearch class="mini" :size="18" />
            <span class="caption">{{ w('hub') }}</span>
          </RouterLink>
          <RouterLink
            v-if="customer"
            :aria-current-value="fav ? 'page' : 'false'"
            :title="w('fav')"
            to="/catalog?hub=fav"
            :aria-current="fav ? 'page' : undefined"
          >
            <Star class="mini" :size="18" />
            <span class="caption">{{ w('fav') }}</span>
          </RouterLink>
        </nav>
        <div class="count">
          <h2 class="text-lg font-semibold">
            <span class="sr-only">{{ fav ? w('fav') : w('hub') }}</span>
            <small aria-live="polite" class="!text-xs !font-semibold tabular-nums">
              {{ results.length }}
              <span class="caption">{{ w('items') }}</span>
            </small>
          </h2>
        </div>
        <FinderActions />
      </div>
      <div class="tools filters" :class="{ collapsed: !showFilters }">
        <label class="flex items-center gap-2 grow min-w-0 rounded-xl px-3 bg-muted">
          <Search class="shrink-0 text-muted-foreground" :size="17" />
          <input
            v-model="q"
            :aria-label="t('common.search')"
            :placeholder="searchHint"
            type="search"
            class="grow w-24 !border-0 !bg-transparent"
          />
        </label>
        <button
          :title="t('catalogUi.filters')"
          class="toggle-filters"
          :class="{ on: showFilters || filterCount }"
          :aria-expanded="showFilters"
          @click="toggleFilters"
        >
          <SlidersHorizontal v-if="!phone || !filterCount" :size="17" />
          <span class="caption">{{ t('catalogUi.filters') }}</span>
          <span v-if="filterCount" class="filter-count">{{ filterCount }}</span>
        </button>
        <div class="filter-options">
          <div class="filter-pickers">
            <Select
              class="finder-select category-picker"
              v-model="category"
              :aria-label="t('customer.catalog.classification')"
              :options="[{ value: '', label: w('all') }, ...cats.map((value) => ({ value, label: value }))]"
            >
              <template #selected="{ label: selected }">
                {{ phone && !category ? t('customer.catalog.classification') : selected }}
              </template>
            </Select>
            <Select
              class="finder-select"
              v-model="size"
              :aria-label="t('funds.spec')"
              :options="[
                { value: '', label: phone ? t('funds.spec') : 'mm' },
                ...sizes.map((value) => ({ value, label: value })),
              ]"
            />
            <Select
              class="finder-select"
              v-model="finish"
              :aria-label="w('finish')"
              :options="[
                { value: '', label: w('finish') },
                ...['glossy', 'matte', 'satin'].map((value) => ({ value, label: t('accountPricing.finish.' + value) })),
              ]"
            />
          </div>
          <button :title="w('stock')" :aria-pressed="stock" :class="{ on: stock }" @click="stock = !stock">
            <PackageCheck class="mini" :size="17" />
            <span class="caption">{{ w('stock') }}</span>
          </button>
          <button
            :title="w('recent')"
            :aria-pressed="recentOnly"
            :class="{ on: recentOnly }"
            @click="recentOnly = !recentOnly"
          >
            <History class="mini" :size="17" />
            <span class="caption">{{ w('recent') }}</span>
          </button>
          <button v-if="phone && filterCount" class="clear-filters" @click="clearFilters">
            {{ t('common.clear') }}
          </button>
        </div>
        <FinderModes v-if="!phone" />
      </div>
    </div>
    <div v-if="advanced" class="demand">
      <div v-if="phone" class="flex w-full items-center justify-between font-semibold">
        {{ w('find') }}
        <button class="size-11" :aria-label="t('common.close')" @click="toggleDemand"><X :size="17" /></button>
      </div>
      <label>
        {{ w('area') }}
        <input v-model.trim="area" inputmode="decimal" placeholder="180" />
      </label>
      <label>
        {{ w('loss') }}
        <input v-model.trim="loss" inputmode="decimal" />
      </label>
      <label>
        {{ w('threshold') }}
        <input v-model.trim="minimum" inputmode="numeric" placeholder="—" />
      </label>
      <label>
        {{ t('share.color') }}
        <input v-model.trim="requestedShade" maxlength="16" placeholder="D1" />
      </label>
      <Select
        class="finder-select"
        v-model="level"
        :aria-label="t('share.grade')"
        :options="[1, 2].map((value) => ({ value, label: 'L' + value }))"
      />
      <label class="flex items-center gap-2">
        <input type="checkbox" v-model="same" />
        {{ w('same') }}
      </label>
      <button class="on" :disabled="busy || invalid" @click="apply">{{ busy ? '…' : w('go') }}</button>
      <button @click="reset">{{ w('reset') }}</button>
      <button :title="w('local')" @click="saved = JSON.stringify(draft())">
        <Bookmark :size="16" />
        {{ saved === JSON.stringify(draft()) ? w('saved') : w('save') }}
      </button>
      <button v-if="saved" @click="restore">{{ w('savedFilter') }}</button>
      <p class="w-full text-xs" role="status">
        {{ invalid ? w('invalid') : w('notice') }}
        <span v-if="active && area && base.some((p) => !demand(p, level, num(area), num(loss)))">
          · {{ w('unknown') }} {{ base.filter((p) => !demand(p, level, num(area), num(loss))).length }}
        </span>
      </p>
    </div>
    <div v-if="active && !advanced" class="tools text-sm">
      <button @click="toggleDemand">
        L{{ level }} · {{ area ? area + ' ㎡ + ' + loss + '%' : minimum + ' ' + t('customer.catalog.box') }} ·
        {{ same ? w('same') : w('total') }}
      </button>
      <button class="ml-auto" @click="reset">× {{ w('reset') }}</button>
    </div>
    <div v-if="fav" class="tools">
      <Select
        class="finder-select"
        v-model="group"
        :aria-label="w('group')"
        :options="[
          { value: '', label: w('group') + ' · ' + w('local') },
          ...groupNames.map((value) => ({ value, label: value })),
        ]"
      />
      <Alerts :uid="uid" :products="products" />
    </div>
    <p v-if="failed || markError" role="alert" class="text-destructive">{{ w('fail') }}</p>
    <p
      v-if="!results.length && !busy && !failed && !markError"
      class="rounded-2xl border border-dashed p-6 text-center text-muted-foreground"
    >
      {{ w('empty') }}
    </p>
    <div v-if="picks.length && canBatch" class="flex flex-wrap items-center gap-2">
      <template v-if="picks.length">
        <RouterLink
          class="text-sm px-3 py-2 rounded-xl bg-primary text-primary-foreground"
          :to="{ path: '/purchase', query: { pick: picks.join(',') } }"
        >
          {{ t('tradeBuy') }}
        </RouterLink>
        <RouterLink
          v-if="sales"
          class="text-sm px-3 py-2 rounded-xl bg-primary/10 text-primary"
          :to="{ path: '/sales', query: { pick: picks.join(',') } }"
        >
          {{ t('tradeSell') }}
        </RouterLink>
      </template>
    </div>
    <div class="tiles" :class="mode" @keydown="moveFocus">
      <article
        v-for="{ p, n, best, sum } in results.slice(0, limit)"
        :id="'finder-' + p.product_id"
        :key="p.product_id"
        :class="{ selected: route.query.product === p.product_id }"
      >
        <input
          v-if="batch"
          class="!size-5 !min-h-0 m-2 accent-primary"
          type="checkbox"
          :value="p.product_id"
          :aria-label="trade('select') + p.model"
          v-model="picks"
          :disabled="picks.length >= 100 && !picks.includes(p.product_id)"
        />
        <button class="tile" @click="open(p, best?.code)">
          <span v-if="p.image_url" class="photo relative block overflow-hidden">
            <ProgressivePhoto
              :src="productImageUrl(p.image_url, 'list') ?? undefined"
              loading="lazy"
              decoding="async"
              alt=""
              class="absolute inset-0 size-full object-cover"
            />
          </span>
          <span v-else class="blank"><Photo /></span>
          <span class="title">
            <strong>{{ p.model }}</strong>
            <small>{{ p.category }} · {{ sizeOf(p) }}</small>
          </span>
          <span v-if="!active" class="nums stock-pair">
            <b :class="{ 'text-muted-foreground font-normal': !p.total_boxes_level1 }">
              L1 · {{ p.total_boxes_level1 }}
            </b>
            <small :class="{ '!text-primary !font-semibold': p.total_boxes_level2 }">
              L2 · {{ p.total_boxes_level2 }} {{ t('customer.catalog.box') }}
            </small>
          </span>
          <span v-else class="nums">
            <b>L{{ level }} · {{ w('need') }} {{ n }} {{ t('customer.catalog.box') }}</b>
            <small>
              {{ same ? w('max') : w('total') }} · {{ same && best ? shadeLabel(best.code, t) + ' ' + best.n : sum }}
            </small>
          </span>
          <ChevronRight v-if="mode !== 'grid'" :size="16" />
        </button>
        <button
          v-if="customer"
          class="star"
          :disabled="saving"
          :aria-label="w('fav') + ' ' + p.model"
          :aria-pressed="marks.includes(p.product_id)"
          @click="toggle(p.product_id)"
        >
          <Star :size="16" :fill="marks.includes(p.product_id) ? 'currentColor' : 'none'" />
        </button>
        <button v-if="fav" @click="tagId = tagId === p.product_id ? '' : p.product_id">
          {{ w('group') }} {{ labels[p.product_id]?.join(' · ') }}
        </button>
        <div v-if="fav && tagId === p.product_id" class="p-2">
          <button
            v-for="g in groupNames"
            :key="g"
            :class="{ on: labels[p.product_id]?.includes(g) }"
            @click="tag(p.product_id, g)"
          >
            {{ g }}
          </button>
          <input v-model="label" maxlength="36" :placeholder="w('group')" class="w-full" />
          <button @click="tag(p.product_id, label)">{{ w('save') }}</button>
        </div>
      </article>
    </div>
    <button v-if="results.length > limit" @click="limit += 24">{{ w('more') }}</button>
    <dialog ref="display" class="showcase" @close="showing = false">
      <button class="sticky top-0 bg-card" @click="display?.close()">{{ w('exit') }} ×</button>
      <button v-if="shown" @click="shown = undefined">← {{ w('all') }}</button>
      <div v-if="shown" class="text-center">
        <h2>{{ shown.model }} · {{ sizeOf(shown) }}</h2>
        <div
          v-for="url in [...new Set([shown.image_url, ...(shown.image_urls || [])].filter(Boolean))]"
          :key="url!"
          class="relative mx-auto mt-3 aspect-[4/3] max-h-[75dvh] overflow-hidden"
        >
          <ProgressivePhoto
            :src="url!"
            alt=""
            class="absolute inset-0 size-full object-contain"
            loading="lazy"
            decoding="async"
          />
        </div>
      </div>
      <div v-else-if="showing" class="tiles grid">
        <button v-for="{ p } in results" :key="p.product_id" class="!block" @click="shown = p">
          <span v-if="p.image_url" class="photo relative block overflow-hidden">
            <ProgressivePhoto
              :src="productImageUrl(p.image_url, 'list') ?? undefined"
              loading="lazy"
              decoding="async"
              alt=""
              class="absolute inset-0 size-full object-cover"
            />
          </span>
          {{ p.model }} · {{ sizeOf(p) }}
        </button>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.finder {
  @apply space-y-2 min-w-0;
}
.head,
.tools,
.demand {
  @apply flex flex-wrap items-center gap-1.5;
}
.head .count {
  @apply mr-auto;
}
.tools,
.demand {
  @apply border rounded-2xl bg-card p-2;
}
button,
input,
.finder-select {
  @apply text-sm rounded-xl px-2.5 min-h-10 min-w-0 max-w-full;
}
button {
  @apply inline-flex justify-center items-center gap-1.5 font-medium hover:bg-muted;
}
input,
.finder-select {
  @apply border bg-background;
}
.head button {
  @apply border bg-card;
}
button.on {
  @apply bg-primary text-primary-foreground;
}
.demand {
  @apply bg-primary/5 p-3 gap-3 text-sm items-end;
}
.demand input:not([type='checkbox']) {
  @apply block mt-1 w-28;
}
.demand label:has([type='checkbox']) {
  @apply min-h-10;
}
.tiles.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 185px), 1fr));
  gap: 12px;
}
article.selected {
  @apply border-primary bg-primary/5;
}
article {
  @apply bg-card rounded-2xl border overflow-hidden relative min-w-0;
}
.tile {
  @apply w-full text-left justify-start gap-4 p-2;
}
.title,
.nums {
  @apply flex flex-col gap-1 min-w-0;
  overflow-wrap: anywhere;
}
.nums {
  @apply ml-auto text-primary;
}
small {
  @apply text-xs font-normal text-muted-foreground;
}
.grid .tile {
  @apply flex-col items-start p-0 gap-2 pb-3;
}
.grid .title,
.grid .nums {
  @apply px-3 mx-0;
}
.photo,
.blank {
  @apply size-16 object-cover rounded-lg bg-muted;
}
.blank {
  @apply flex items-center justify-center text-muted-foreground;
}
.grid .photo,
.grid .blank {
  @apply w-full h-auto aspect-[4/3] rounded-none;
}
.star {
  @apply text-primary;
}
.grid .star {
  @apply absolute top-2 right-2 bg-card shadow-sm rounded-full;
}
.list article,
.table article {
  @apply flex items-center mb-1 flex-wrap;
}
.list .tile,
.table .tile {
  flex: 1 1 70%;
}
.table article {
  @apply rounded-md mb-0;
}
.table .photo,
.table .blank {
  @apply size-9;
}
.table .nums {
  @apply sm:flex-row sm:w-1/2 sm:justify-around sm:items-center;
}
.showcase {
  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  @apply bg-background text-foreground p-4;
}
.showcase::backdrop {
  background: var(--background);
}
@media (max-width: 640px) {
  .tiles.grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .tile {
    gap: 6px;
  }
  .list .photo,
  .list .blank {
    width: 40px;
    height: 40px;
  }
  .table .photo,
  .table .blank {
    display: none;
  }
  .demand input:not([type='checkbox']) {
    font-size: 16px;
  }
  .demand label:not(:has(input[type='checkbox'])) {
    flex: 1 1 40%;
    min-width: 0;
  }
  .demand input:not([type='checkbox']) {
    width: 100%;
  }
}
button:focus-visible,
.finder-select:focus-visible,
.tools label:focus-within {
  @apply outline-none ring-2 ring-primary ring-inset;
}
button:disabled {
  @apply opacity-50 cursor-wait;
}
.nums {
  font-variant-numeric: tabular-nums;
}
.table article + article {
  border-top: 0;
}
.table article:nth-child(even) {
  @apply bg-muted/40;
}
.table article.selected {
  @apply bg-primary/10;
}
.showcase > button {
  @apply z-10 shadow-sm border;
}
@media (hover: hover) {
  article:hover {
    @apply border-primary/40;
  }
}
.finder-nav {
  @apply flex items-center flex-wrap text-sm gap-1;
}
.finder-nav a {
  @apply inline-flex items-center min-h-10 px-2 rounded-lg text-muted-foreground hover:bg-muted;
}
.finder-nav [aria-current='page'] {
  @apply bg-primary/10 text-primary font-semibold;
}
.head button:not(.on) {
  @apply bg-transparent border-transparent hover:bg-muted;
}
.head .on {
  color: hsl(var(--primary-foreground));
  background: hsl(var(--primary));
}
@media (min-width: 768px) {
  .head button,
  .filters :is(button, input, .finder-select) {
    min-height: 36px;
    font-size: 13px;
    padding-inline: 8px;
  }
  .filters {
    border-radius: 12px;
  }
  .tiles.grid {
    gap: 10px;
  }
}
.tiles.table {
  display: block;
  width: 100%;
  border: 1px solid hsl(var(--border));
  border-radius: 12px;
  overflow: hidden;
}
.tiles.table article {
  border-radius: 0;
  border: 0;
  border-bottom: 1px solid hsl(var(--border));
}
.tiles.table article:last-child {
  border: 0;
}
.tiles.table .tile {
  padding-block: var(--ui-cell);
}
.tiles.table .tile .title {
  flex: 1;
}
.tiles.table .tile .nums {
  font-variant-numeric: tabular-nums;
}
.tiles article:has(input:checked) {
  box-shadow: inset 3px 0 hsl(var(--primary));
  background: hsl(var(--primary) / 0.07);
}
.tiles .tile:focus-visible {
  outline-offset: -3px;
}
@media (min-width: 900px) {
  .tiles.list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
    gap: 8px;
  }
  .tiles.list article {
    margin: 0;
  }
  .tiles.table .tile .title {
    flex-direction: row;
    align-items: center;
    gap: 18px;
  }
  .tiles.table .title b {
    min-width: 35%;
  }
}
.filters .toggle-filters {
  display: none;
}
.finder-panel {
  @apply rounded-xl border bg-card;
  container-type: inline-size;
}
.head {
  padding: 4px 8px;
  gap: 10px;
  border-bottom: 1px solid hsl(var(--border));
}
.finder-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.finder-actions button {
  font-size: 13px;
}
.finder-actions button:not(.on):hover {
  background: hsl(var(--muted));
  color: hsl(var(--primary));
}
.filters {
  border: 0;
  border-radius: 12px;
}
.filter-pickers :deep(.finder-select) {
  height: 36px;
  max-width: 10rem;
}
.filters label {
  min-width: 180px;
  max-width: 36rem;
}
.filters label input {
  min-width: 0;
  width: 0;
}
.filters button:not(.finder-select)[aria-pressed='false'] {
  color: hsl(var(--muted-foreground));
}
.grid .stock-pair {
  width: 100%;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  font-size: 12px;
  line-height: 1.4;
}
.grid .title {
  gap: 2px;
}
.grid .tile {
  gap: 6px;
  padding-bottom: 9px;
}
.filter-options,
.filter-pickers {
  display: contents;
}
.view-modes {
  @apply flex ml-auto rounded-xl bg-muted;
}
@container (max-width: 980px) {
  /* Collapse the picker group itself. Select renders its trigger through Radix. */
  .filters.collapsed .filter-pickers {
    display: none;
  }
  .filters .toggle-filters {
    display: inline-flex;
  }
  .filter-pickers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    order: 5;
    flex-basis: 100%;
    gap: 6px;
  }
  .filter-pickers :deep(.finder-select) {
    width: 100%;
    max-width: none;
  }
}
.mini {
  display: none;
}
@media (min-width: 768px) {
  @container (max-width: 740px) {
    .caption,
    .finder-actions button span {
      @apply sr-only;
    }
    .mini {
      display: block;
    }
    .head,
    .filters {
      gap: 0;
      padding: 3px 4px;
    }
    .head .count {
      margin: 0 auto 0 5px;
    }
    .finder-nav,
    .finder-actions {
      gap: 0;
      flex-wrap: nowrap;
    }
    .finder-actions button,
    .finder-nav a,
    .filters button:not(.finder-select) {
      position: relative;
      justify-content: center;
      min-height: 40px;
      width: clamp(36px, 10cqi, 44px);
      padding: 0;
      gap: 0;
    }
    .filters label {
      min-width: 130px;
      flex: 1 1 0;
      padding-inline: 8px;
      gap: 0;
      margin-right: 3px;
    }
    .filters label input {
      padding-inline: 5px;
    }
    .filter-count,
    .picked {
      position: absolute;
      top: 0;
      right: 0;
      font-size: 10px;
    }
    .filter-pickers {
      padding-top: 4px;
    }
  }
}
.phone-head {
  @apply flex items-center px-1 pt-1 text-primary;
}
.phone-head .finder-nav {
  @apply flex-1 flex-nowrap gap-0 min-w-0;
}
.phone-head a,
.phone-head button {
  @apply shrink-0 min-h-11 min-w-11 justify-center;
}
.phone-head h2 {
  @apply text-base font-semibold leading-tight text-foreground;
  overflow-wrap: anywhere;
}
.phone-head .count {
  @apply mx-2 mr-auto rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary whitespace-nowrap;
}
.phone-head .more {
  @apply p-0 data-[state=open]:bg-muted;
}
.phone-head .batch-cancel {
  @apply text-sm font-semibold;
}
.finder-menu .view-modes {
  @apply grid grid-cols-3 gap-1 p-1;
}
.finder-menu .view-modes button {
  @apply flex-col min-h-14 gap-1 px-1 text-xs text-muted-foreground;
}
.finder-menu .view-modes .on {
  @apply bg-card font-semibold text-primary shadow-sm;
}
.finder-menu .finder-actions {
  @apply flex-col items-stretch gap-0 mt-2;
}
.finder-menu .finder-actions button {
  @apply justify-start gap-3 min-h-11 text-sm;
}
.finder-menu .finder-actions svg {
  @apply text-primary;
}
.finder-menu .finder-actions button.on {
  @apply bg-primary/10 text-primary;
}
@media (max-width: 767px) {
  .finder-panel {
    @apply rounded-2xl;
  }
  .filters {
    @apply gap-2 bg-transparent p-2.5 pt-1.5;
  }
  .filters label {
    flex: 1 1 0;
    min-width: 0;
    max-width: none;
  }
  .filters label input {
    min-height: 44px;
    font-size: 16px;
    padding: 0;
  }
  .filters .toggle-filters {
    @apply min-h-11 bg-primary/10 text-primary px-3;
  }
  .filters .toggle-filters.on {
    @apply bg-primary text-primary-foreground;
  }
  .filter-count {
    @apply inline-grid size-[18px] place-items-center rounded-full bg-card text-xs font-semibold text-primary;
  }
  .filters.collapsed .filter-options {
    display: none;
  }
  .filter-options {
    @apply w-full flex flex-wrap items-center gap-2 pt-0.5;
  }
  .filter-pickers {
    order: 0;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.15fr) minmax(0, 1fr);
  }
  .filter-pickers :deep(.finder-select) {
    @apply h-11 gap-1 px-1.5 text-[13px];
  }
  .filter-options > button {
    @apply min-h-11 text-[13px] bg-muted;
  }
  .filter-options > button.on {
    @apply bg-primary/10 text-primary font-semibold;
  }
  .filter-options .mini {
    @apply block shrink-0;
  }
  .filter-options .clear-filters {
    @apply bg-transparent text-primary ml-auto;
  }
  @container (max-width: 350px) {
    .phone-head .count span,
    .filter-options .mini {
      display: none;
    }
    .filter-pickers {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .filter-pickers :deep(.category-picker) {
      grid-column: span 2;
    }
  }
}
</style>

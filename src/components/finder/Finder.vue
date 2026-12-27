<script setup lang="ts">
import { productImageUrl } from '@/lib/productImages'
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import Select from '@/components/ui/Select.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { signal } from '@/lib/usageSignal'
import { ref, computed, watch, shallowRef, onActivated, onDeactivated, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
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
  { t } = useI18n(),
  w = useWords(),
  cart = useCart()
const { fetchCatalogDetails } = useProducts()
const customer = computed(() => ['customer', 'fin_customer'].includes(appUser.value?.role || ''))
const fav = computed<boolean>(
  (previous) => customer.value && (route.path === '/catalog' ? route.query.hub === 'fav' : !!previous),
)
const showFilters = ref(false)
const phone = useMediaQuery('(max-width:767px)')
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
const detail = shallowRef(new Map<string, Product>())
let generation = 0
function reset() {
  q.value = category.value = size.value = finish.value = area.value = minimum.value = group.value = ''
  requestedShade.value = ''
  stock.value = recentOnly.value = false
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
    <div class="finder-panel">
      <div class="head">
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
        <div class="finder-actions">
          <button
            :class="{ on: batch }"
            v-if="appUser && accessible(appUser, '/purchase')"
            :title="trade('selectAll')"
            :aria-pressed="batch"
            @click="
              () => {
                batch = !batch
                picks = []
              }
            "
          >
            <ListChecks :size="17" />
            <span class="caption">{{ trade('selectAll') }}</span>
            <b v-if="picks.length" class="picked">{{ picks.length }}</b>
          </button>
          <button :title="w('find')" :aria-expanded="advanced" @click="advanced = !advanced" :class="{ on: advanced }">
            <Calculator :size="16" />
            <span class="caption">{{ w('find') }}</span>
          </button>
          <button
            :title="w('display')"
            :aria-label="w('display')"
            @click="
              () => {
                shown = undefined
                showing = true
                display?.showModal()
              }
            "
          >
            <Monitor :size="16" />
            <span class="hidden md:inline">{{ w('display') }}</span>
          </button>
          <button
            v-if="!pullEnabled"
            :aria-label="w('refresh')"
            @click="
              () => {
                emit('refresh')
                loadMarks()
              }
            "
          >
            <RefreshCw :size="16" />
          </button>
        </div>
      </div>
      <div class="tools filters" :class="{ collapsed: !showFilters }">
        <label class="flex items-center gap-2 grow min-w-0 rounded-xl px-3 bg-muted">
          <Search :size="17" />
          <input
            v-model="q"
            :aria-label="t('common.search')"
            :placeholder="t('common.search') + (phone ? '' : ' · 600×600')"
            type="search"
            class="grow w-24 !border-0 !bg-transparent"
          />
        </label>
        <button
          :title="t('catalogUi.filters')"
          class="toggle-filters"
          :class="{ on: showFilters || category || size || finish }"
          :aria-expanded="showFilters"
          @click="showFilters = !showFilters"
        >
          <SlidersHorizontal class="mini" :size="17" />
          <span class="caption">{{ t('catalogUi.filters') }}</span>
          <span v-if="category || size || finish">{{ [category, size, finish].filter(Boolean).length }}</span>
        </button>
        <Select
          class="finder-select"
          v-model="category"
          :aria-label="w('all')"
          :options="[{ value: '', label: w('all') }, ...cats.map((value) => ({ value, label: value }))]"
        />
        <Select
          class="finder-select"
          v-model="size"
          aria-label="mm"
          :options="[{ value: '', label: 'mm' }, ...sizes.map((value) => ({ value, label: value }))]"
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
        <div class="flex ml-auto bg-muted rounded-xl">
          <button
            v-for="(icon, k) in { grid: Grid2X2, list: List, table: Table2 }"
            :key="k"
            :aria-pressed="mode === k"
            :class="{ on: mode === k }"
            :aria-label="w('mode') + ' ' + k"
            @click="mode = k"
          >
            <component :is="icon" :size="17" />
          </button>
        </div>
      </div>
    </div>
    <div v-if="advanced" class="demand">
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
      <button @click="advanced = true">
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
    <div v-if="picks.length && appUser && accessible(appUser, '/purchase')" class="flex flex-wrap items-center gap-2">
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
  .tools label {
    flex-basis: 100%;
  }
  .table .photo,
  .table .blank {
    display: none;
  }
  .filters .finder-select {
    flex: 1 1 29%;
    padding-inline: 4px;
  }
  .filters button:not(.finder-select),
  .head button {
    padding-inline: 8px;
  }
  .filters input,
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
  .head {
    gap: 4px;
  }
  .head button {
    border: none;
    background: transparent;
    color: hsl(var(--primary));
  }
  .head button.on {
    @apply bg-primary text-primary-foreground;
  }
  .head .count {
    min-width: fit-content;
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
@media (max-width: 767px) {
  .head button {
    min-height: 44px;
    padding-inline: 6px;
    font-size: 13px;
  }
  .finder-nav a {
    padding-inline: 6px;
    font-size: 13px;
  }
  .head .count {
    margin-left: auto;
    margin-right: 0;
  }
  .filters {
    padding: 6px;
    gap: 4px;
  }
  .filters input {
    font-size: 16px;
  }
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
.filters .finder-select {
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
@container (max-width: 980px) {
  .filters:not(.collapsed)::after {
    content: '';
    order: 4;
    flex-basis: 100%;
    height: 0;
  }

  .filters.collapsed .finder-select {
    display: none;
  }
  .filters .toggle-filters {
    display: inline-flex;
  }
  .filters .finder-select {
    order: 5;
    flex: 1 1 29%;
    max-width: none;
    min-width: 0;
  }
}

.mini {
  display: none;
}
@container (max-width:740px) {
  .caption,
  .finder-actions button span {
    @apply sr-only;
  }
  .mini {
    display: block;
  }
  .head,
  .filters {
    display: flex;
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
  .finder-actions {
    margin-left: auto;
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
    min-width: 0;
    flex: 1 1 0;
    padding-inline: 8px;
    gap: 0;
    margin-right: 3px;
  }
  .filters label input {
    padding-inline: 5px;
  }
  .filters .finder-select {
    height: 44px;
    padding-inline: 6px;
    gap: 3px;
    margin-top: 4px;
  }
  .filters button:not(.finder-select) span:not(.caption),
  .picked {
    position: absolute;
    top: 0;
    right: 0;
    font-size: 10px;
  }
  .filters > div {
    margin-left: 3px;
  }
  .filters > div button {
    width: clamp(32px, 9cqi, 42px);
  }
}
@container (max-width:337px) {
  .count {
    @apply sr-only;
  }
  .filters label svg {
    display: none;
  }
  .filters label {
    padding-inline: 0;
  }
}
</style>

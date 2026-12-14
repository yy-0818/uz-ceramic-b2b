<!--
  src/views/customer/ProductBrowsePage.vue
  客户"盲价列表" —— 移动端优先 + 三级导航
  - 第 1 级：瓷砖分类 (12J / 12P / 12F ...)
  - 第 2 级：型号 (A12P001)
  - 第 3 级：色号 (D1 D2 ... A1 ...) + 该色号箱数
  - 不显示单价；按"整箱"下单；每箱 = conversion_rate 平方米
-->
<script setup lang="ts">
import CollectionCover from '@/components/product/CollectionCover.vue'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import { productImageUrl } from '@/lib/productImages'
import Select from '@/components/ui/Select.vue'
import { ref, computed, onActivated, onBeforeUnmount, onDeactivated, watch, reactive, defineAsyncComponent } from 'vue'
import { Check, Search, Plus, Minus, ChevronLeft, Box, ShoppingCart, Trash2, SlidersHorizontal } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { fmtM2 } from '@/lib/utils'
import { useRouter, useRoute } from 'vue-router'

import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Input from '@/components/ui/Input.vue'
import CategoryCardSkeleton from '@/components/ui/CategoryCardSkeleton.vue'
import ProductPagination from '@/components/product/ProductPagination.vue'
import CatalogProductCard from '@/components/product/CatalogProductCard.vue'
import CatalogStockFilter from '@/components/product/CatalogStockFilter.vue'
import { defaultStockFilter, matchesCatalogStock } from '@/lib/catalogStockFilter'
import ProductShowroom from '@/components/product/ProductShowroom.vue'
import ProductImage from '@/components/product/ProductImage.vue'

import type { AccountProductRow } from '@/composables/useAccountProducts'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useCart, type CartItem } from '@/composables/useCart'
import { testProducts } from '@/lib/testCatalog'
import { useAuth } from '@/composables/useAuth'
import { supabase } from '@/lib/supabase'
import { isCartPanelOpen } from '@/composables/useFabState'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const visibleProducts = ref<AccountProductRow[]>([])
const fetched = ref(false)
const refreshError = ref<string | null>(null)
let refreshInFlight: Promise<void> | null = null
defineOptions({ name: 'ProductBrowsePage' })
const productsApi = useProducts()
const MaterialPreview = defineAsyncComponent(() => import('@/components/product/ProductMaterialPreview.vue'))
const materialPreviewOpen = ref(false)
const faceSplit = ref<ShowroomLayout>({ columns: 0, rows: 0 })
const cart = useCart()
const { isAdmin, role } = useAuth()
type CartRow = CartItem

function boxArea(product: ProductWithColors, level: number) {
  return level === 2 ? (product.conversion_rate_level2 ?? product.conversion_rate) : product.conversion_rate
}

const allProducts = ref<ProductWithColors[]>([])

const loadProducts = async () => {
  // 客户目录由数据库按登录账号过滤。
  if (isAdmin.value || ['customer', 'fin_customer', 'test_customer'].includes(role.value ?? '')) {
    allProducts.value = role.value === 'test_customer' ? testProducts : await productsApi.fetchAllWithColors()
    visibleProducts.value = allProducts.value.map((p) => ({
      account_id: '',
      product_id: p.product_id,
      is_visible: true,
      stock_level_1: p.total_boxes_level1,
      stock_level_2: p.total_boxes_level2,
      updated_at: '',
      product: {
        id: p.product_id,
        model: p.model,
        category: p.category,
        conversion_rate: p.conversion_rate,
        remark: p.remark,
      },
    }))
    return
  }
  // 客户/审核员视角：按 stock_group 白名单
  // 1. 拿到当前父账号绑定的所有库存组
  const { data: groups, error: groupsError } = await supabase
    .from('customer_group_mappings')
    .select('customer_group')
    .eq('is_active', true)
  if (groupsError) throw groupsError
  const myGroups = (groups ?? []).map((r: any) => r.customer_group)
  if (myGroups.length === 0) {
    visibleProducts.value = []
    allProducts.value = []
    return
  }
  const allowedIds = new Set<string>()
  let cursor = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const { data, error: productsError } = await supabase
      .from('products')
      .select('id')
      .in('stock_group', myGroups)
      .gt('id', cursor)
      .order('id')
      .limit(500)
    if (productsError) throw productsError
    const page = (data ?? []) as { id: string }[]
    if (!page.length) break
    for (const product of page) allowedIds.add(product.id)
    cursor = page[page.length - 1].id
  }
  allProducts.value = await productsApi.fetchAllWithColors()
  const allowedFull = allProducts.value.filter((p) => allowedIds.has(p.product_id))
  visibleProducts.value = allowedFull.map((p) => ({
    account_id: '',
    product_id: p.product_id,
    is_visible: true,
    stock_level_1: p.total_boxes_level1,
    stock_level_2: p.total_boxes_level2,
    updated_at: '',
    product: {
      id: p.product_id,
      model: p.model,
      category: p.category,
      conversion_rate: p.conversion_rate,
      remark: p.remark,
    },
  }))
}

const refresh = () => {
  if (refreshInFlight) return refreshInFlight
  refreshError.value = null
  refreshInFlight = (async () => {
    try {
      await loadProducts()
      if (
        selectedCategory.value &&
        !visibleProducts.value.some((p) => p.product?.category === selectedCategory.value)
      ) {
        selectedCategory.value = ''
        if (view.value === 'models') view.value = 'categories'
      }
      if (route.path === '/catalog') syncModel('refresh')
    } catch (e) {
      refreshError.value = e instanceof Error ? e.message : String(e)
    } finally {
      fetched.value = true
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

// onActivated also runs on the initial mount: one request per visit.
onActivated(() => {
  if (fetched.value) syncModel('return')
  void refresh()
})
onDeactivated(() => {
  materialPreviewOpen.value = false
  cartDetailOpen.value = false
  filtersOpen.value = false
  isCartPanelOpen.value = false
})

// 三级状态
const view = ref<'categories' | 'models' | 'colors'>('categories')
const selectedCategory = ref<string>('')
const selectedModel = ref<ProductWithColors | null>(null)
const previewImage = computed(() => selectedModel.value?.image_url || selectedModel.value?.image_urls?.[0] || null)
watch([() => selectedModel.value?.product_id, previewImage], () => {
  faceSplit.value = { columns: 0, rows: 0 }
  materialPreviewOpen.value = false
})
const search = ref('')
const stockFilter = ref(defaultStockFilter())
const stockFilterActive = computed(() => stockFilter.value.preset !== 'inStock')
const stockFilterLabel = computed(() => {
  const filter = stockFilter.value
  if (filter.preset !== 'custom') return t(`catalogUi.stock.${filter.preset}`)
  if (filter.min !== null && filter.max !== null) return t('catalogUi.rangeLabel', { min: filter.min, max: filter.max })
  return filter.min !== null ? t('catalogUi.minLabel', { n: filter.min }) : t('catalogUi.maxLabel', { n: filter.max })
})
const stockFilteredProducts = computed(() =>
  visibleProducts.value.filter(
    (row) => row.product && matchesCatalogStock(row.stock_level_1 + row.stock_level_2, stockFilter.value),
  ),
)
function resetStockFilter() {
  stockFilter.value = defaultStockFilter()
}
const filtersOpen = ref(false)
const query = computed(() => search.value.trim().toLowerCase())
const showModels = computed(
  () =>
    view.value === 'models' ||
    (view.value === 'categories' && visibleProducts.value.length > 0 && Boolean(query.value)),
)
const cartDetailOpen = ref(false) // 详情面板是否展开（FAB 直接触发）

// 第 1 级：分类列表（按白名单聚合：型号数 / 箱数 / 色号数）
const categoriesWithCount = computed(() => {
  type Agg = { models: number; boxes: number; colors: number; cover: string | null }
  const map = new Map<string, Agg>()
  const fullMap = new Map<string, ProductWithColors>()
  for (const p of allProducts.value) fullMap.set(p.product_id, p)
  for (const row of stockFilteredProducts.value) {
    if (!row.product) continue
    const cat = row.product.category
    const full = fullMap.get(row.product.id)
    let agg = map.get(cat)
    if (!agg) {
      agg = { models: 0, boxes: 0, colors: 0, cover: null }
      map.set(cat, agg)
    }
    if (!agg.cover && full?.image_url) agg.cover = full.image_url
    agg.models += 1
    agg.boxes += row.stock_level_1 + row.stock_level_2
    agg.colors += (full?.colors ?? []).length
  }
  return Array.from(map.entries())
    .map(([cat, agg]) => ({ cat, ...agg }))
    .sort((a, b) => a.cat.localeCompare(b.cat))
})

// 第 2 级：选定分类下的型号列表（join 色号视图）
const matchingModels = computed(() => {
  const apMap = new Map<string, number>() // product_id -> stock_level_1 + stock_level_2
  for (const row of stockFilteredProducts.value) {
    if (!row.product) continue
    if (!query.value && row.product.category !== selectedCategory.value) continue
    apMap.set(row.product.id, row.stock_level_1 + row.stock_level_2)
  }
  const q = query.value
  return allProducts.value
    .filter((p) => apMap.has(p.product_id))
    .filter((p) => {
      if (!q) return true
      return (
        p.model.toLowerCase().includes(q) ||
        (p.remark ?? '').toLowerCase().includes(q) ||
        (p.colors ?? []).some((c) => c.color_code.toLowerCase().includes(q))
      )
    })
    .map((p) => ({
      ...p,
      availableBoxes: apMap.get(p.product_id) ?? 0,
    }))
    .sort(
      (a, b) =>
        Number(b.model.toLowerCase() === q) - Number(a.model.toLowerCase() === q) || a.model.localeCompare(b.model),
    )
})

const productPanel = ref<HTMLElement>()
const relatedModels = computed(() => {
  const current = selectedModel.value
  if (!current?.category) return []
  const ids = new Set(stockFilteredProducts.value.map((row) => row.product?.id))
  return allProducts.value
    .filter(
      (p) =>
        p.category === current.category &&
        p.product_id !== current.product_id &&
        ids.has(p.product_id) &&
        (p.image_url || p.image_urls?.length),
    )
    .slice(0, 10)
})

const modelPage = ref(1)
const modelPageSize = 48
const pagedModels = computed(() =>
  matchingModels.value.slice((modelPage.value - 1) * modelPageSize, modelPage.value * modelPageSize),
)
watch(
  [selectedCategory, query, stockFilter],
  () => {
    modelPage.value = 1
  },
  { flush: 'sync' },
)
watch(
  () => matchingModels.value.length,
  (total) => {
    modelPage.value = Math.min(modelPage.value, Math.max(1, Math.ceil(total / modelPageSize)))
  },
)

const colorsInModel = computed(() => (selectedModel.value?.colors ?? []).filter((color) => color.boxes > 0))
const grades = computed(() => [...new Set(colorsInModel.value.map((color) => color.stock_level))].sort())
const grade = ref<number>()
const colorCode = ref<string>()
const quantity = ref<number | string>(1)
const addedBoxes = ref(0)
const cartPulse = ref(0)
let addFeedbackTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(addFeedbackTimer))
onDeactivated(() => {
  clearTimeout(addFeedbackTimer)
  addedBoxes.value = 0
})
const gradeColors = computed(() => colorsInModel.value.filter((color) => color.stock_level === grade.value))
const colorOptions = computed(() =>
  gradeColors.value.map((option) => ({
    value: option.color_code,
    label: option.color_code || t('orderingUi.noColor'),
    available: Math.max(
      0,
      option.boxes -
        (selectedModel.value
          ? cart.qtyOfColor(selectedModel.value.product_id, option.color_code, option.stock_level)
          : 0),
    ),
  })),
)
const specification = computed(() => gradeColors.value.find((color) => color.color_code === colorCode.value))
const inCart = computed(() => {
  const option = specification.value
  return selectedModel.value && option
    ? cart.qtyOfColor(selectedModel.value.product_id, option.color_code, option.stock_level)
    : 0
})
const remaining = computed(() => Math.max(0, (specification.value?.boxes ?? 0) - inCart.value))
const conversionRate = computed(() =>
  selectedModel.value && specification.value ? boxArea(selectedModel.value, specification.value.stock_level) : 0,
)
const enteredBoxes = computed(() => Number(quantity.value))
const canAdd = computed(
  () => Number.isInteger(enteredBoxes.value) && enteredBoxes.value > 0 && enteredBoxes.value <= remaining.value,
)

function changeQuantity(delta: number) {
  const current = Number.isFinite(enteredBoxes.value) ? Math.trunc(enteredBoxes.value) : 0
  if (remaining.value) quantity.value = Math.min(remaining.value, Math.max(1, current + delta))
}

watch(grades, (options) => {
  if (grade.value === undefined || !options.includes(grade.value)) grade.value = options[0]
})
watch(gradeColors, (options) => {
  if (!options.some((option) => option.color_code === colorCode.value)) colorCode.value = options[0]?.color_code
})
watch([grade, colorCode], () => {
  quantity.value = 1
  addedBoxes.value = 0
})

const addSpecification = () => {
  const model = selectedModel.value
  const option = specification.value
  if (!model || !option || !canAdd.value) return
  const boxes = enteredBoxes.value
  cart.setQty(
    model.product_id,
    model.model,
    conversionRate.value,
    inCart.value + boxes,
    option.color_code,
    option.stock_level,
  )
  addedBoxes.value = boxes
  cartPulse.value++
  clearTimeout(addFeedbackTimer)
  addFeedbackTimer = setTimeout(() => {
    addedBoxes.value = 0
  }, 1600)
  quantity.value = 1
}

const openCategory = (cat: string) => {
  selectedCategory.value = cat
  search.value = ''
  view.value = 'models'
}

function showModel(p: ProductWithColors) {
  grade.value = undefined
  colorCode.value = undefined
  quantity.value = 1
  addedBoxes.value = 0
  selectedModel.value = p
  view.value = 'colors'
}

function setProductLink(product?: string, replace = true) {
  const target = { path: '/catalog', query: { ...route.query, product }, hash: route.hash }
  void (replace ? router.replace(target) : router.push(target))
}

function closeModel() {
  selectedModel.value = null
  view.value = selectedCategory.value ? 'models' : 'categories'
}

function syncModel(source: 'return' | 'refresh' | 'route') {
  // A return via the catalog tab keeps the draft. Back within the catalog removes the selection.
  const requested = route.query.product
  const id = requested === undefined && source !== 'route' ? selectedModel.value?.product_id : requested
  const product =
    typeof id === 'string' && visibleProducts.value.some((row) => row.product_id === id)
      ? allProducts.value.find((item) => item.product_id === id)
      : undefined
  if (product) {
    if (selectedModel.value?.product_id === product.product_id) selectedModel.value = product
    else showModel(product)
  } else if (selectedModel.value) closeModel()
  // A link missing from the cache may still be valid in the incoming inventory.
  if (requested !== product?.product_id && (source === 'refresh' || (source === 'route' && !refreshInFlight))) {
    setProductLink(product?.product_id)
  }
}

watch(
  () => [route.path, route.query.product] as const,
  ([path, id], [oldPath, oldId]) => {
    if (path === '/catalog' && oldPath === path && id !== oldId && fetched.value) syncModel('route')
  },
)

function openModel(p: ProductWithColors) {
  setProductLink(p.product_id, view.value === 'colors')
  showModel(p)
}

function openRelated(item: ProductWithColors) {
  openModel(item)
  productPanel.value?.scrollIntoView({ block: 'start' })
}

const back = () => {
  if (view.value === 'colors') {
    closeModel()
    if (route.query.product !== undefined) setProductLink()
  } else if (view.value === 'models') {
    selectedCategory.value = ''
    search.value = ''
    view.value = 'categories'
  }
}

const goCheckout = () => {
  cartDetailOpen.value = false
  router.push('/checkout')
}

const cartTotalBoxes = computed(() => cart.totalBoxes())
const cartTotalM2 = computed(() => cart.totalM2())
const cartHasItems = computed(() => cartTotalBoxes.value > 0)
const cartItemsCount = computed(() => cart.items.value.length)
const cartImages = computed(() => {
  const cartProductIds = new Set(cart.items.value.map((item) => item.product_id))
  const visibleIds = new Set(visibleProducts.value.map((row) => row.product_id))
  return new Map(
    allProducts.value
      .filter((product) => cartProductIds.has(product.product_id) && visibleIds.has(product.product_id))
      .map((product) => [product.product_id, product.image_url ?? product.image_urls?.[0]]),
  )
})

watch(cartItemsCount, (n) => {
  if (n === 0) cartDetailOpen.value = false
})

// 关闭详情面板前，把所有未提交的草稿一次性收敛进 cart，避免用户
// 改了数字但没点 -/+/blur 就关掉面板，导致键入的数字被静默丢弃。
watch(cartDetailOpen, (open) => {
  isCartPanelOpen.value = open
  if (open) return
  for (const item of cart.items.value) {
    const k = cart.keyOf(item)
    if (lineDrafts.has(k)) commitLineDraft(item)
  }
})

// 在详情面板里调整单条数量：超过该色号可用箱数则限制。
const onLineQty = (item: CartRow, delta: number) => {
  const current = cart.qtyOfColor(item.product_id, item.color_code, item.stock_level)
  const next = Math.max(0, current + delta)
  if (delta > 0 && next > stockForColor(item.product_id, item.color_code, item.stock_level)) return
  if (next === 0) cart.remove(item.product_id, item.color_code, item.stock_level)
  else cart.setQty(item.product_id, item.model, item.conversion_rate, next, item.color_code, item.stock_level)
}

// 详情面板里调整数量时需找到该商品对应色号的库存上限。
// （按 (product, color, level) 精确定位）
const stockForColor = (productId: string, colorCode: string, stockLevel: number) => {
  const full = allProducts.value.find((p) => p.product_id === productId)
  if (!full) return 0
  const c = (full.colors ?? []).find((x) => x.color_code === colorCode && x.stock_level === stockLevel)
  return c?.boxes ?? 0
}

/** 用 (product, color, level) 生成的草稿 key */
type ColorKey = string
const lineDrafts = reactive(new Map<ColorKey, string>())
const draftKey = (productId: string, colorCode: string, stockLevel: number) =>
  `${productId}::${colorCode}::${stockLevel}`

const draftOf = (productId: string, colorCode: string, stockLevel: number, fallback: number) =>
  lineDrafts.get(draftKey(productId, colorCode, stockLevel)) ?? String(fallback)

const setDraft = (productId: string, colorCode: string, stockLevel: number, value: string) => {
  const k = draftKey(productId, colorCode, stockLevel)
  if (value === '' || /^\d+$/.test(value)) lineDrafts.set(k, value)
  else lineDrafts.set(k, lineDrafts.get(k) ?? '0')
}

const clearDraft = (k: ColorKey) => lineDrafts.delete(k)
/** 详情面板里某行（cart item）的草稿提交 */
const commitLineDraft = (item: CartRow) => {
  const k = draftKey(item.product_id, item.color_code, item.stock_level)
  const raw = lineDrafts.get(k)
  clearDraft(k)
  if (raw === undefined) return
  let n = parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 0) n = 0
  const max = stockForColor(item.product_id, item.color_code, item.stock_level)
  if (n > max) n = max
  if (n === item.boxes) return
  if (n === 0) cart.remove(item.product_id, item.color_code, item.stock_level)
  else cart.setQty(item.product_id, item.model, item.conversion_rate, n, item.color_code, item.stock_level)
}

// - / + 点击：先把任何未提交的草稿收敛，再调整（避免点击时草稿被无视）。
const onLineBtn = (item: CartRow, delta: number) => {
  const k = draftKey(item.product_id, item.color_code, item.stock_level)
  if (lineDrafts.has(k)) commitLineDraft(item)
  onLineQty(item, delta)
}
</script>

<template>
  <div class="catalog space-y-4 tabular-nums sm:space-y-5" :class="{ '!space-y-2.5 sm:!space-y-4': view === 'colors' }">
    <CollectionCover v-if="view === 'categories' && !showModels" :title="t('customer.catalog.title')" />
    <header
      class="catalog-tools glass sticky top-[calc(4.5rem+env(safe-area-inset-top))] md:top-24 z-20 space-y-2 rounded-[16px] border border-border/60 bg-card p-3 shadow-sm sm:p-4"
      :class="{ '!p-1.5 sm:!px-3 sm:!py-2': view === 'colors' }"
    >
      <div class="flex items-center gap-2">
        <Button
          v-if="view !== 'categories'"
          size="icon"
          variant="ghost"
          :aria-label="t('catalogUi.back')"
          class="shrink-0"
          @click="back"
        >
          <ChevronLeft class="h-5 w-5" />
        </Button>
        <div class="min-w-0 flex-1" :class="{ 'sm:flex sm:items-center sm:gap-3': view === 'colors' }">
          <h1 v-if="view !== 'categories' || showModels" class="truncate text-base sm:text-xl font-semibold">
            <span v-if="view === 'colors'" class="font-mono tracking-tight sm:text-xl">{{ selectedModel?.model }}</span>
            <span v-else-if="query">{{ t('catalogUi.searchResults') }}</span>
            <span v-else>{{ selectedCategory || t('customer.catalog.title') }}</span>
          </h1>
          <p class="text-xs text-muted-foreground" aria-live="polite">
            <span
              v-if="view === 'colors'"
              class="inline-flex rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary"
            >
              {{ selectedModel?.category }}
            </span>
            <span v-else-if="showModels">{{ matchingModels.length }} {{ t('customer.catalog.modelsUnit') }}</span>
            <span v-else>{{ t('customer.catalog.subtitle') }}</span>
          </p>
        </div>
        <Button
          type="button"
          class="h-auto min-h-11 max-w-[65%] shrink-0 gap-1.5 rounded-full px-3 py-1 shadow-sm sm:gap-2 md:px-4"
          :aria-label="t('common.cart')"
          :aria-expanded="cartDetailOpen"
          @click="cartDetailOpen = true"
        >
          <ShoppingCart :key="cartPulse" class="h-4 w-4 shrink-0" :class="{ 'cart-feedback-icon': cartPulse }" />
          <span class="truncate font-semibold" :class="{ 'max-[359px]:sr-only': view === 'colors' }">
            {{ t('common.cart') }}
          </span>
          <span
            class="flex shrink-0 flex-col items-center gap-0.5 rounded-lg bg-primary-foreground/15 px-2 py-1 text-xs leading-[14px] tabular-nums"
          >
            <span>{{ cartTotalBoxes }} {{ t('customer.catalog.box') }}</span>
            <span v-if="view === 'colors'" class="text-[10px] font-medium leading-3">
              {{ fmtM2(cartTotalM2) }}
            </span>
          </span>
        </Button>
      </div>
      <div v-if="view !== 'colors'" class="flex items-center gap-2">
        <div class="relative min-w-0 flex-1">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            v-model="search"
            type="search"
            :aria-label="t('catalogUi.searchAll')"
            :placeholder="t('catalogUi.searchAll')"
            class="h-11 rounded-full border-border/50 bg-card/80 pl-9 text-base sm:text-sm"
          />
        </div>
        <Button
          variant="outline"
          class="h-11 shrink-0 gap-1.5"
          :aria-expanded="filtersOpen"
          @click="filtersOpen = true"
        >
          <SlidersHorizontal class="h-4 w-4" />
          {{ t('catalogUi.filters') }}
          <span v-if="stockFilterActive" class="rounded-full bg-primary/10 px-1.5 text-primary">1</span>
        </Button>
      </div>
      <div v-if="view !== 'colors'" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <button type="button" class="min-h-9 min-w-0 break-words text-left text-primary" @click="filtersOpen = true">
          {{ t('catalogUi.stockFilter') }}: {{ stockFilterLabel }}
        </button>
        <button
          v-if="stockFilterActive"
          type="button"
          class="min-h-9 text-muted-foreground underline"
          @click="resetStockFilter"
        >
          {{ t('catalogUi.resetFilters') }}
        </button>
      </div>
    </header>
    <CatalogStockFilter v-model="stockFilter" v-model:open="filtersOpen" />

    <p v-if="role === 'test_customer'" class="mb-3 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary">
      {{ t('testCustomer.notice') }}
    </p>
    <div v-if="refreshError" role="alert" class="rounded-md border border-destructive/40 p-3 text-sm text-destructive">
      {{ refreshError }}
      <Button size="sm" variant="outline" class="ml-2" @click="refresh">{{ t('common.refresh') }}</Button>
    </div>

    <!-- First visit loads a skeleton; later visits retain UI state while refreshing. -->
    <div v-if="!fetched" class="space-y-4">
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <CategoryCardSkeleton v-for="i in 6" :key="i" />
      </div>
    </div>

    <!-- 第 1 级：分类网格 -->
    <div v-else-if="view === 'categories' && !showModels">
      <!-- 智能空状态：区分"全库空" vs "白名单空" vs "分类未映射" -->
      <div v-if="categoriesWithCount.length === 0" class="space-y-3 py-10">
        <div v-if="visibleProducts.length > 0" class="text-center">
          <p class="mb-3 text-sm text-muted-foreground">{{ t('catalogUi.noStockMatch') }}</p>
          <Button v-if="stockFilterActive" variant="outline" @click="resetStockFilter">
            {{ t('catalogUi.resetFilters') }}
          </Button>
          <Button v-else variant="outline" @click="stockFilter = { preset: 'all', min: null, max: null }">
            {{ t('catalogUi.stock.all') }}
          </Button>
        </div>
        <!-- admin：库里压根没商品 -->
        <div
          v-else-if="isAdmin && allProducts.length === 0"
          class="text-center text-sm text-muted-foreground border border-dashed rounded-lg p-6"
        >
          <p class="font-medium text-foreground">{{ t('customer.catalog.emptyNoProducts') }}</p>
          <p class="mt-1">
            {{ t('customer.catalog.emptyNoProductsHint') }}
          </p>
        </div>
        <!-- admin：有商品 → admin 视角下理论上能看到全部 -->
        <div
          v-else-if="isAdmin && allProducts.length > 0"
          class="text-center text-sm text-amber-800 border border-amber-200 bg-amber-50 rounded-lg p-6"
        >
          <p class="font-medium">⚠ {{ t('customer.catalog.emptyAdminVisible', { n: allProducts.length }) }}</p>
          <p class="mt-1 text-xs"><span v-html="t('customer.catalog.emptyAdminHint')"></span></p>
        </div>
        <!-- 客户：白名单为空 -->
        <div v-else class="text-center text-sm text-muted-foreground border border-dashed rounded-lg p-6">
          <p class="font-medium text-foreground">{{ t('customer.catalog.emptyNoAccess') }}</p>
          <p class="mt-1">{{ t('customer.catalog.emptyNoAccessHint') }}</p>
        </div>
      </div>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button
          v-for="{ cat, models, boxes, colors, cover } in categoriesWithCount"
          :key="cat"
          type="button"
          class="group flex min-w-0 items-center gap-4 rounded-2xl border border-border/60 bg-card p-3 text-left shadow-sm transition hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
          @click="openCategory(cat)"
        >
          <div class="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-muted/50 sm:h-24 sm:w-24">
            <ProductImage :url="cover" :model="cat" compact catalog />
          </div>
          <div class="min-w-0 flex-1 space-y-1.5">
            <p class="truncate text-lg font-semibold tracking-tight" :title="cat">{{ cat }}</p>
            <p class="text-xs text-muted-foreground">
              {{ models }} {{ t('customer.catalog.modelsUnit') }} · {{ colors }} {{ t('customer.catalog.colorsUnit') }}
            </p>
            <p class="flex flex-wrap items-center gap-1.5 text-sm font-semibold tabular-nums text-primary">
              <Box class="h-3.5 w-3.5 shrink-0" />
              {{ boxes.toLocaleString() }} {{ t('customer.catalog.box') }}
            </p>
          </div>
          <ChevronLeft
            class="h-4 w-4 shrink-0 rotate-180 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        </button>
      </div>
    </div>

    <!-- 第 2 级：型号卡片网格（含图片） -->
    <div v-else-if="showModels">
      <!-- 空状态：搜索无果 -->
      <div v-if="matchingModels.length === 0" class="py-12 text-center">
        <div class="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Search class="h-5 w-5" />
        </div>
        <p class="text-sm text-muted-foreground">{{ t('catalogUi.noStockMatch') }}</p>
        <p v-if="query" class="mt-1 break-words text-xs text-muted-foreground">
          {{ t('customer.catalog.searchNotFound', { q: search.trim() }) }}
        </p>
        <Button v-if="stockFilterActive" variant="outline" class="mt-3" @click="resetStockFilter">
          {{ t('catalogUi.resetFilters') }}
        </Button>
        <Button v-else variant="outline" class="mt-3" @click="stockFilter = { preset: 'all', min: null, max: null }">
          {{ t('catalogUi.stock.all') }}
        </Button>
      </div>
      <div v-else class="tile-grid grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <CatalogProductCard
          v-for="p in pagedModels"
          :key="p.product_id"
          :p="p"
          :available-boxes="p.availableBoxes"
          @open="openModel(p)"
        />
      </div>
      <ProductPagination v-model:page="modelPage" :total="matchingModels.length" :page-size="modelPageSize" />
    </div>

    <!-- 第 3 级：展厅与下单 -->
    <div
      v-else-if="view === 'colors' && selectedModel"
      ref="productPanel"
      class="w-full scroll-mt-40 space-y-5 pb-24 md:pb-0"
    >
      <Card class="grid overflow-hidden rounded-[1.4rem] lg:grid-cols-[minmax(0,1fr)_clamp(22rem,30vw,28rem)]">
        <div class="flex min-w-0 flex-col justify-center bg-muted/40">
          <ProductShowroom
            v-if="previewImage"
            :key="selectedModel.product_id + previewImage"
            :paused="materialPreviewOpen || cartDetailOpen"
            :split="faceSplit"
            :url="previewImage"
            :urls="selectedModel.image_urls"
            :model="selectedModel.model"
            @preview="materialPreviewOpen = true"
          />
          <ProductImage v-else :url="null" :model="selectedModel.model" media-class="!h-24 sm:!h-36 lg:!h-64" />
        </div>
        <p v-if="colorsInModel.length === 0" class="self-center p-5 text-center text-sm text-muted-foreground">
          {{ t('customer.catalog.noColors') }}
        </p>
        <form
          v-else
          id="catalog-specification"
          class="flex min-w-0 flex-col justify-center gap-2 border-t border-border/70 p-3 min-[360px]:gap-3 sm:gap-4 sm:p-5 lg:border-l lg:border-t-0 xl:p-6"
          @submit.prevent="addSpecification"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 class="text-xs font-semibold min-[360px]:text-sm sm:text-lg">{{ t('orderingUi.choose') }}</h2>
            <span
              v-if="specification"
              class="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold max-[359px]:px-2"
              :class="remaining ? 'text-primary' : 'text-muted-foreground'"
            >
              <Box class="size-3.5 max-[359px]:hidden" aria-hidden="true" />
              {{ t('orderingUi.available', { n: remaining }) }}
            </span>
          </div>
          <div class="space-y-2">
            <div class="grid grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] gap-2 sm:gap-3">
              <label class="grid min-w-0 gap-1 text-xs font-medium sm:text-sm">
                {{ t('orderingUi.grade') }}
                <Select
                  v-model="grade"
                  :aria-label="t('orderingUi.grade')"
                  :options="grades.map((level) => ({ value: level, label: `L${level}` }))"
                />
              </label>
              <label class="grid min-w-0 gap-1 text-xs font-medium sm:text-sm">
                {{ t('orderingUi.color') }}
                <Select v-model="colorCode" :aria-label="t('orderingUi.color')" :options="colorOptions">
                  <template #option-extra="{ option }">
                    <span
                      class="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums"
                      :class="
                        option.available <= 10
                          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'bg-primary/10 text-primary'
                      "
                    >
                      {{ t('orderingUi.available', { n: option.available }) }}
                    </span>
                  </template>
                </Select>
              </label>
            </div>
            <p v-if="inCart" class="text-xs text-muted-foreground">{{ t('orderingUi.inCart', { n: inCart }) }}</p>
          </div>
          <div>
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-x-2">
              <label for="catalog-quantity" class="text-xs font-medium sm:text-sm">
                {{ t('customer.cart.qty') }} ({{ t('customer.catalog.box') }})
              </label>
              <span class="text-xs text-muted-foreground">
                {{ conversionRate }} {{ t('customer.checkout.m2PerBox') }}
              </span>
            </div>
            <div class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
              <div
                class="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center overflow-hidden rounded-xl border border-input/80 bg-card focus-within:ring-1 focus-within:ring-primary/40"
              >
                <button
                  type="button"
                  class="grid h-11 place-items-center text-primary hover:bg-primary/10 disabled:opacity-35"
                  :aria-label="t('common.decrease')"
                  :disabled="enteredBoxes <= 1 || !remaining"
                  @click="changeQuantity(-1)"
                >
                  <Minus class="h-4 w-4" aria-hidden="true" />
                </button>
                <Input
                  id="catalog-quantity"
                  v-model="quantity"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  :max="remaining"
                  step="1"
                  :disabled="!remaining"
                  class="h-11 min-w-0 appearance-none rounded-none !border-0 !bg-transparent px-0 !shadow-none text-center text-base font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  class="grid h-11 place-items-center text-primary hover:bg-primary/10 disabled:opacity-35"
                  :aria-label="t('common.increase')"
                  :disabled="enteredBoxes >= remaining || !remaining"
                  @click="changeQuantity(1)"
                >
                  <Plus class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <button
                v-for="increment in [10, 50]"
                :key="increment"
                type="button"
                class="h-11 min-w-11 rounded-xl bg-primary/5 px-2 text-sm font-semibold text-primary hover:bg-primary/15 disabled:opacity-35 sm:min-w-14"
                :aria-label="'+' + increment + ' ' + t('customer.catalog.box')"
                :disabled="enteredBoxes >= remaining || !remaining"
                @click="changeQuantity(increment)"
              >
                +{{ increment }}
              </button>
            </div>
            <p v-if="remaining > 0 && !canAdd" class="mt-2 text-xs text-destructive">
              {{ t('orderingUi.quantityRange', { n: remaining }) }}
            </p>
          </div>
          <div class="space-y-2 border-t border-border/70 pt-2 sm:space-y-4 sm:pt-5">
            <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span class="text-xs font-medium text-muted-foreground sm:text-sm">{{ t('orderingUi.subtotal') }}</span>
              <strong class="text-lg font-semibold tracking-tight text-primary sm:text-2xl">
                {{ fmtM2(canAdd ? enteredBoxes * conversionRate : 0) }}
              </strong>
            </div>
            <Button
              type="submit"
              :disabled="!canAdd"
              class="h-11 w-full gap-2 rounded-xl text-sm font-semibold sm:h-12 max-md:scroll-mb-[calc(4rem+env(safe-area-inset-bottom))]"
            >
              <Check v-if="addedBoxes" class="h-4 w-4" aria-hidden="true" />
              <ShoppingCart v-else class="h-4 w-4" aria-hidden="true" />
              {{ addedBoxes ? t('orderingUi.addedTotal', { n: cartTotalBoxes }) : t('orderingUi.add') }}
            </Button>
            <p v-if="addedBoxes" role="status" class="sr-only">{{ t('orderingUi.added', { n: addedBoxes }) }}</p>
          </div>
        </form>
      </Card>
      <p v-if="selectedModel.remark" class="px-1 text-sm leading-relaxed text-muted-foreground">
        {{ selectedModel.remark }}
      </p>
      <section v-if="relatedModels.length" class="min-w-0 pt-2">
        <h2 class="mb-3 flex items-center gap-2 text-sm font-semibold sm:text-base">
          {{ t('orderingUi.related') }}
          <span class="rounded-md bg-primary/10 px-2 py-0.5 text-xs text-primary">{{ selectedModel.category }}</span>
        </h2>
        <div class="flex gap-3 overflow-x-auto overscroll-x-contain pb-3">
          <button
            v-for="item in relatedModels"
            :key="item.product_id"
            type="button"
            class="group w-32 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-card text-left transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:w-48 xl:w-[calc((100%-3.75rem)/6)]"
            @click="openRelated(item)"
          >
            <img
              :src="productImageUrl(item.image_url || item.image_urls?.[0], 'list') ?? undefined"
              alt=""
              loading="lazy"
              class="aspect-[5/3] w-full object-cover"
            />
            <span class="block truncate px-3 py-2 font-mono text-sm font-semibold group-hover:text-primary">
              {{ item.model }}
            </span>
          </button>
        </div>
      </section>
    </div>

    <div
      v-if="cartHasItems && view !== 'colors'"
      class="cart-dock glass sticky z-20 flex items-center justify-between gap-2 p-2"
    >
      <button
        type="button"
        class="flex flex-wrap items-center gap-x-3 px-2 text-sm font-semibold min-h-11"
        @click="cartDetailOpen = true"
      >
        <ShoppingCart class="hidden sm:block w-5 h-5" />
        <span>{{ cartTotalBoxes }} {{ t('customer.catalog.box') }}</span>
        <span class="text-primary">{{ fmtM2(cartTotalM2) }}</span>
      </button>
      <Button class="min-h-11 h-auto whitespace-normal max-w-[55%]" @click="goCheckout">
        {{ t('customer.cart.checkoutBtn') }}
      </Button>
    </div>
    <MaterialPreview
      v-if="materialPreviewOpen && view === 'colors' && selectedModel && previewImage"
      v-model:split="faceSplit"
      :url="previewImage"
      :model="selectedModel.model"
      @close="materialPreviewOpen = false"
    />
    <Dialog
      v-model:open="cartDetailOpen"
      :title="t('customer.cart.title')"
      size="lg"
      class="self-end md:self-auto"
      focus-content
    >
      <!-- 明细列表（可滚动） -->
      <p v-if="!cartHasItems" class="rounded-2xl bg-muted/40 px-5 py-12 text-center text-sm text-muted-foreground">
        {{ t('customer.cart.empty') }}
      </p>
      <div v-else>
        <ul class="space-y-2">
          <li
            v-for="c in cart.items.value"
            :key="cart.keyOf(c)"
            class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 rounded-2xl border border-border/50 bg-card p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:p-4"
          >
            <div class="h-14 w-14 overflow-hidden rounded-xl bg-muted sm:h-16 sm:w-16">
              <ProductImage :url="cartImages.get(c.product_id)" :model="c.model" compact />
            </div>
            <div class="min-w-0">
              <p class="font-mono text-sm font-semibold truncate" :title="c.model">{{ c.model }}</p>
              <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                <span class="font-mono">{{ c.color_code || t('orderingUi.noColor') }}</span>
                · L{{ c.stock_level }} · {{ c.conversion_rate }} {{ t('customer.checkout.m2PerBox') }} · ≈
                {{ fmtM2(c.boxes * c.conversion_rate) }}
              </p>
            </div>
            <!-- 步进器：[-] [input] [+]，中间是可直接键入的数量框 -->
            <div
              class="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center justify-end gap-1 sm:col-span-1 sm:col-start-auto sm:row-start-auto"
            >
              <button
                type="button"
                class="grid h-11 w-11 place-items-center rounded-md border bg-background hover:bg-muted transition active:scale-95 disabled:opacity-40 disabled:hover:bg-background"
                :disabled="draftOf(c.product_id, c.color_code, c.stock_level, c.boxes) === '0'"
                :aria-label="t('common.decrease')"
                @click="onLineBtn(c, -1)"
              >
                <Minus class="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                inputmode="numeric"
                min="0"
                :max="stockForColor(c.product_id, c.color_code, c.stock_level)"
                :value="draftOf(c.product_id, c.color_code, c.stock_level, c.boxes)"
                :aria-label="t('customer.cart.qty')"
                class="h-11 w-12 min-w-0 rounded-md sm:w-16 border bg-background text-center font-mono text-base font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                @input="setDraft(c.product_id, c.color_code, c.stock_level, ($event.target as HTMLInputElement).value)"
                @blur="commitLineDraft(c)"
                @keydown.enter.prevent="
                  commitLineDraft(c)
                  ;($event.target as HTMLInputElement).blur()
                "
              />
              <button
                type="button"
                class="grid h-11 w-11 place-items-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition active:scale-95 disabled:opacity-40"
                :disabled="
                  Number(draftOf(c.product_id, c.color_code, c.stock_level, c.boxes)) >=
                  stockForColor(c.product_id, c.color_code, c.stock_level)
                "
                :aria-label="t('common.increase')"
                @click="onLineBtn(c, 1)"
              >
                <Plus class="h-3.5 w-3.5" />
              </button>
            </div>
            <!-- 移除 -->
            <button
              type="button"
              class="col-start-3 row-start-1 grid h-11 w-11 place-items-center rounded-md sm:col-start-auto sm:row-start-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition active:scale-95 shrink-0"
              :aria-label="t('customer.cart.remove')"
              @click="cart.remove(c.product_id, c.color_code, c.stock_level)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </li>
        </ul>
      </div>

      <!-- 底部汇总 + 去结算 -->
      <template v-if="cartHasItems" #footer>
        <div class="space-y-3">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('customer.cart.totalBoxes') }}</span>
            <span class="font-mono font-semibold">{{ cartTotalBoxes }}</span>
          </div>
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('customer.cart.totalM2') }}</span>
            <span class="text-lg font-semibold tabular-nums">{{ fmtM2(cartTotalM2) }}</span>
          </div>
          <Button class="h-12 w-full gap-2 font-semibold" @click="goCheckout">
            {{ t('customer.cart.checkoutBtn') }}
          </Button>
        </div>
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
@keyframes cart-feedback {
  45% {
    transform: translateY(-3px) scale(1.15);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .cart-feedback-icon {
    animation: cart-feedback 320ms ease-out;
  }
}
</style>

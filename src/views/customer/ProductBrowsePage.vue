<!--
  src/views/customer/ProductBrowsePage.vue
  客户"盲价列表" —— 移动端优先 + 三级导航
  - 第 1 级：瓷砖分类 (12J / 12P / 12F ...)
  - 第 2 级：型号 (A12P001)
  - 第 3 级：色号 (D1 D2 ... A1 ...) + 该色号箱数
  - 不显示单价；按"整箱"下单；每箱 = conversion_rate 平方米
-->
<script setup lang="ts">
import { ref, computed, onActivated, onDeactivated, watch, reactive } from 'vue'
import {
  Search,
  Plus,
  Minus,
  ChevronLeft,
  Package,
  Box,
  Tag,
  Hash,
  ShoppingCart,
  Trash2,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useRouter } from 'vue-router'

import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Input from '@/components/ui/Input.vue'
import Badge from '@/components/ui/Badge.vue'
import CategoryCardSkeleton from '@/components/ui/CategoryCardSkeleton.vue'
import ProductPagination from '@/components/product/ProductPagination.vue'
import ProductImage from '@/components/product/ProductImage.vue'

import type { AccountProductRow } from '@/composables/useAccountProducts'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useCart, type CartItem } from '@/composables/useCart'
import { useAuth } from '@/composables/useAuth'
import { supabase } from '@/lib/supabase'
import { isCartPanelOpen } from '@/composables/useFabState'

const { t } = useI18n()
const router = useRouter()
const visibleProducts = ref<AccountProductRow[]>([])
const fetched = ref(false)
const refreshError = ref<string | null>(null)
let refreshInFlight: Promise<void> | null = null
defineOptions({ name: 'ProductBrowsePage' })
const productsApi = useProducts()
const cart = useCart()
const { isAdmin, role } = useAuth()
type CartRow = CartItem

function boxArea(product: ProductWithColors, level: number) {
  return level === 2 ? (product.conversion_rate_level2 ?? product.conversion_rate) : product.conversion_rate
}

const allProducts = ref<ProductWithColors[]>([])

const loadProducts = async () => {
  // 客户目录由数据库按登录账号过滤。
  if (isAdmin.value || role.value === 'customer' || role.value === 'fin_customer') {
    allProducts.value = await productsApi.fetchAllWithColors()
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
      // Keep the selected model's identity, but replace its inventory snapshot.
      if (selectedModel.value) {
        const id = selectedModel.value.product_id
        selectedModel.value = visibleProducts.value.some((p) => p.product_id === id)
          ? (allProducts.value.find((p) => p.product_id === id) ?? null)
          : null
        if (!selectedModel.value) view.value = selectedCategory.value ? 'models' : 'categories'
      }
      if (
        selectedCategory.value &&
        !visibleProducts.value.some((p) => p.product?.category === selectedCategory.value)
      ) {
        selectedCategory.value = ''
        selectedModel.value = null
        view.value = 'categories'
      }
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
const catalogActive = ref(true)
onActivated(() => {
  catalogActive.value = true
  void refresh()
})
onDeactivated(() => {
  catalogActive.value = false
  cartDetailOpen.value = false
  filtersOpen.value = false
  isCartPanelOpen.value = false
})

// 三级状态
const view = ref<'categories' | 'models' | 'colors'>('categories')
const selectedCategory = ref<string>('')
const selectedModel = ref<ProductWithColors | null>(null)
const search = ref('')
const showUnavailable = ref(false)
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
  type Agg = { models: number; boxes: number; colors: number }
  const map = new Map<string, Agg>()
  const fullMap = new Map<string, ProductWithColors>()
  for (const p of allProducts.value) fullMap.set(p.product_id, p)
  for (const row of visibleProducts.value) {
    if (!row.product || (!showUnavailable.value && row.stock_level_1 + row.stock_level_2 <= 0)) continue
    const cat = row.product.category
    const full = fullMap.get(row.product.id)
    let agg = map.get(cat)
    if (!agg) {
      agg = { models: 0, boxes: 0, colors: 0 }
      map.set(cat, agg)
    }
    agg.models += 1
    agg.boxes += row.stock_level_1 + row.stock_level_2
    agg.colors += (full?.colors ?? []).length
  }
  return Array.from(map.entries())
    .map(([cat, agg]) => ({ cat, ...agg }))
    .sort((a, b) => a.cat.localeCompare(b.cat))
})

// 分类卡片色板（基于 cat 名称 hash 选 preset，避免所有卡都一个色）
const PALETTES = [
  {
    bg: 'from-blue-500/15 to-blue-500/5',
    fg: 'text-blue-600 dark:text-blue-400',
    ring: 'hover:border-blue-500/40',
    glow: 'group-hover:shadow-blue-500/10',
  },
  {
    bg: 'from-emerald-500/15 to-emerald-500/5',
    fg: 'text-emerald-600 dark:text-emerald-400',
    ring: 'hover:border-emerald-500/40',
    glow: 'group-hover:shadow-emerald-500/10',
  },
  {
    bg: 'from-amber-500/15 to-amber-500/5',
    fg: 'text-amber-600 dark:text-amber-400',
    ring: 'hover:border-amber-500/40',
    glow: 'group-hover:shadow-amber-500/10',
  },
  {
    bg: 'from-rose-500/15 to-rose-500/5',
    fg: 'text-rose-600 dark:text-rose-400',
    ring: 'hover:border-rose-500/40',
    glow: 'group-hover:shadow-rose-500/10',
  },
  {
    bg: 'from-violet-500/15 to-violet-500/5',
    fg: 'text-violet-600 dark:text-violet-400',
    ring: 'hover:border-violet-500/40',
    glow: 'group-hover:shadow-violet-500/10',
  },
  {
    bg: 'from-cyan-500/15 to-cyan-500/5',
    fg: 'text-cyan-600 dark:text-cyan-400',
    ring: 'hover:border-cyan-500/40',
    glow: 'group-hover:shadow-cyan-500/10',
  },
  {
    bg: 'from-orange-500/15 to-orange-500/5',
    fg: 'text-orange-600 dark:text-orange-400',
    ring: 'hover:border-orange-500/40',
    glow: 'group-hover:shadow-orange-500/10',
  },
  {
    bg: 'from-teal-500/15 to-teal-500/5',
    fg: 'text-teal-600 dark:text-teal-400',
    ring: 'hover:border-teal-500/40',
    glow: 'group-hover:shadow-teal-500/10',
  },
] as const
const paletteFor = (cat: string) => {
  let h = 0
  for (let i = 0; i < cat.length; i++) h = (h * 31 + cat.charCodeAt(i)) >>> 0
  return PALETTES[h % PALETTES.length]
}

// 第 2 级：选定分类下的型号列表（join 色号视图）
const matchingModels = computed(() => {
  const apMap = new Map<string, number>() // product_id -> stock_level_1 + stock_level_2
  for (const row of visibleProducts.value) {
    if (!row.product) continue
    if (!query.value && row.product.category !== selectedCategory.value) continue
    if (!showUnavailable.value && row.stock_level_1 + row.stock_level_2 <= 0) continue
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

const modelPage = ref(1)
const modelPageSize = 48
const pagedModels = computed(() =>
  matchingModels.value.slice((modelPage.value - 1) * modelPageSize, modelPage.value * modelPageSize),
)
watch(
  [selectedCategory, query, showUnavailable],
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
const gradeColors = computed(() => colorsInModel.value.filter((color) => color.stock_level === grade.value))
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
  quantity.value = 1
}

const openCategory = (cat: string) => {
  selectedCategory.value = cat
  search.value = ''
  view.value = 'models'
}

const openModel = (p: ProductWithColors) => {
  grade.value = undefined
  colorCode.value = undefined
  quantity.value = 1
  addedBoxes.value = 0
  selectedModel.value = p
  view.value = 'colors'
}

const back = () => {
  if (view.value === 'colors') {
    selectedModel.value = null
    view.value = selectedCategory.value ? 'models' : 'categories'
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

const fmtM2 = (n: number) => `${n.toFixed(2)} м²`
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
  <div class="space-y-3 pb-24">
    <header class="sticky top-16 z-20 space-y-2 rounded-xl border bg-card p-2.5 shadow-sm sm:p-3">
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
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-base font-semibold">
            <span v-if="view === 'colors'" class="font-mono">{{ selectedModel?.model }}</span>
            <span v-else-if="query">{{ t('catalogUi.searchResults') }}</span>
            <span v-else>{{ selectedCategory || t('customer.catalog.title') }}</span>
          </h1>
          <p class="text-xs text-muted-foreground" aria-live="polite">
            <span v-if="view === 'colors'">{{ selectedModel?.category }}</span>
            <span v-else-if="showModels">{{ matchingModels.length }} {{ t('customer.catalog.modelsUnit') }}</span>
            <span v-else>{{ t('customer.catalog.subtitle') }}</span>
          </p>
        </div>
        <Button
          type="button"
          class="h-11 max-w-[65%] shrink-0 gap-2 rounded-lg px-3 shadow-sm md:px-4"
          :aria-label="t('common.cart')"
          :aria-expanded="cartDetailOpen"
          @click="cartDetailOpen = true"
        >
          <ShoppingCart class="h-4 w-4 shrink-0" />
          <span class="truncate font-semibold">{{ t('common.cart') }}</span>
          <span class="shrink-0 rounded bg-primary-foreground/15 px-1.5 py-0.5 text-xs tabular-nums">
            {{ cartTotalBoxes }} {{ t('customer.catalog.box') }}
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
            class="h-11 pl-9 text-base sm:h-9 sm:text-sm"
          />
        </div>
        <Button
          variant="outline"
          class="h-11 gap-1.5 sm:hidden"
          :aria-expanded="filtersOpen"
          @click="filtersOpen = true"
        >
          <SlidersHorizontal class="h-4 w-4" />
          {{ t('catalogUi.filters') }}
          <span v-if="showUnavailable">1</span>
        </Button>
        <label class="hidden min-h-9 cursor-pointer items-center gap-2 text-sm sm:flex">
          <input v-model="showUnavailable" type="checkbox" class="h-4 w-4 accent-primary" />
          {{ t('catalogUi.showUnavailable') }}
        </label>
      </div>
    </header>
    <Dialog v-model:open="filtersOpen" :title="t('catalogUi.filters')" class="self-end sm:self-auto">
      <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input v-model="showUnavailable" type="checkbox" class="h-5 w-5 accent-primary" />
        {{ t('catalogUi.showUnavailable') }}
      </label>
      <template #footer>
        <Button class="min-h-11 w-full" @click="filtersOpen = false">{{ t('catalogUi.done') }}</Button>
      </template>
    </Dialog>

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
        <div v-if="visibleProducts.length > 0 && !showUnavailable" class="text-center">
          <p class="mb-3 text-sm text-muted-foreground">{{ t('catalogUi.noAvailable') }}</p>
          <Button variant="outline" @click="showUnavailable = true">{{ t('catalogUi.showUnavailable') }}</Button>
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
      <div v-else class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          v-for="{ cat, models, boxes, colors } in categoriesWithCount"
          :key="cat"
          :class="
            [
              'group cursor-pointer overflow-hidden border-2 transition-all active:scale-[0.98]',
              paletteFor(cat).ring,
              'hover:shadow-md',
              paletteFor(cat).glow,
            ].join(' ')
          "
          @click="openCategory(cat)"
        >
          <CardContent class="flex items-center gap-3 pt-5 pb-4 px-4">
            <!-- Icon 区（带色板渐变） -->
            <div
              class="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br transition-transform duration-200 group-hover:scale-105"
              :class="paletteFor(cat).bg"
            >
              <Tag class="h-5 w-5" :class="paletteFor(cat).fg" />
            </div>

            <!-- 文本信息 -->
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline gap-1.5">
                <span class="truncate font-mono text-base font-bold tracking-tight" :title="cat">
                  {{ cat }}
                </span>
                <span class="text-[11px] text-muted-foreground shrink-0">
                  {{ t('customer.catalog.classification') }}
                </span>
              </div>
              <!-- 元信息：型号 / 箱数 / 色号 -->
              <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-medium text-foreground"
                >
                  <Package class="h-3 w-3 text-muted-foreground" />
                  {{ models }} {{ t('customer.catalog.modelsUnit') }}
                </span>
                <span
                  class="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-mono font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  <Box class="h-3 w-3" />
                  {{ boxes.toLocaleString() }} {{ t('customer.catalog.box') }}
                </span>
                <span
                  class="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10.5px] font-medium text-blue-700 dark:text-blue-400"
                >
                  <Hash class="h-3 w-3" />
                  {{ colors }} {{ t('customer.catalog.colorsUnit') }}
                </span>
              </div>
            </div>

            <!-- 右箭头 -->
            <ChevronLeft
              class="h-4 w-4 shrink-0 rotate-180 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground"
            />
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- 第 2 级：型号卡片网格（含图片） -->
    <div v-else-if="showModels">
      <!-- 空状态：搜索无果 -->
      <div v-if="matchingModels.length === 0" class="py-12 text-center">
        <div class="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Search class="h-5 w-5" />
        </div>
        <p class="text-sm text-muted-foreground">
          {{
            showUnavailable && query
              ? t('customer.catalog.searchNotFound', { q: search.trim() })
              : showUnavailable
                ? t('customer.catalog.empty')
                : t('catalogUi.noAvailable')
          }}
        </p>
        <Button v-if="!showUnavailable" variant="outline" class="mt-3" @click="showUnavailable = true">
          {{ t('catalogUi.showUnavailable') }}
        </Button>
      </div>
      <div v-else class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
        <Card
          v-for="p in pagedModels"
          :key="p.product_id"
          class="group cursor-pointer overflow-hidden transition-all hover:border-primary/40 hover:shadow-md hover:shadow-primary/5 active:scale-[0.98]"
          style="content-visibility: auto; contain-intrinsic-size: auto 280px"
          @click="openModel(p)"
        >
          <ProductImage
            :url="p.image_url"
            :urls="p.image_urls"
            :model="p.model"
            variant="list"
            media-class="aspect-[4/3] !h-auto"
            caption-class="px-2.5 pt-1.5"
          >
            <template #badge>
              <Badge
                class="absolute left-1.5 top-1.5 bg-background/85 px-1.5 py-0.5 text-[10px] text-foreground backdrop-blur"
              >
                {{ p.category }}
              </Badge>
            </template>
            <template #caption>
              <p class="min-w-0 flex-1 font-mono text-sm font-semibold leading-tight" :title="p.model">
                <button
                  type="button"
                  class="block w-full truncate text-left focus-visible:outline-primary"
                  @click.stop="openModel(p)"
                >
                  {{ p.model }}
                </button>
              </p>
            </template>
          </ProductImage>
          <CardContent class="space-y-1 px-2.5 pb-2.5 pt-1">
            <p v-if="p.remark" class="line-clamp-1 text-[11px] text-muted-foreground" :title="p.remark">
              {{ p.remark }}
            </p>
            <div class="flex items-center justify-between gap-1 pt-0.5 text-[11px]">
              <span class="text-muted-foreground">
                {{ p.conversion_rate }}
                <span class="text-[10px]">м²/ящ</span>
              </span>
              <span
                class="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono font-semibold"
                :class="p.availableBoxes > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-muted text-muted-foreground'"
              >
                <Box class="h-3 w-3" />
                {{ p.availableBoxes > 0 ? p.availableBoxes.toLocaleString() : t('catalogUi.unavailable') }}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
      <ProductPagination v-model:page="modelPage" :total="matchingModels.length" :page-size="modelPageSize" />
    </div>

    <!-- 第 3 级：型号详情（hero + 色号卡片） -->
    <div v-else-if="view === 'colors' && selectedModel">
      <!-- Hero：型号大图 + 信息 -->
      <Card class="overflow-hidden">
        <ProductImage
          :key="selectedModel.product_id"
          :url="selectedModel.image_url"
          :urls="selectedModel.image_urls"
          :model="selectedModel.model"
          variant="detail"
          :lazy="false"
          zoomable
          media-class="aspect-[2/1] !h-auto sm:aspect-[2.5/1]"
          caption-class="p-4"
        >
          <template #badge>
            <Badge class="absolute left-3 top-3 bg-background/90 px-2 py-0.5 text-xs backdrop-blur">
              {{ selectedModel.category }}
            </Badge>
          </template>
          <template #caption>
            <div class="min-w-0 flex-1">
              <h2 class="truncate font-mono text-xl font-semibold leading-tight" :title="selectedModel.model">
                {{ selectedModel.model }}
              </h2>
              <p v-if="selectedModel.remark" class="mt-0.5 text-xs text-muted-foreground">{{ selectedModel.remark }}</p>
            </div>
          </template>
        </ProductImage>
      </Card>

      <Card v-if="colorsInModel.length === 0" class="mt-3 p-5 text-center text-sm text-muted-foreground">
        {{ t('customer.catalog.noColors') }}
      </Card>
      <Card v-else class="mt-3 p-4 sm:p-5">
        <form id="catalog-specification" class="space-y-4" @submit.prevent="addSpecification">
          <h3 class="text-base font-semibold">{{ t('orderingUi.choose') }}</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="grid gap-1.5 text-sm font-medium">
              {{ t('orderingUi.grade') }}
              <select v-model="grade" class="min-h-11 rounded-md border bg-background px-3 text-base">
                <option v-for="level in grades" :key="level" :value="level">L{{ level }}</option>
              </select>
            </label>
            <label class="grid gap-1.5 text-sm font-medium">
              {{ t('orderingUi.color') }}
              <select v-model="colorCode" class="min-h-11 rounded-md border bg-background px-3 text-base">
                <option v-for="option in gradeColors" :key="option.color_code" :value="option.color_code">
                  {{ option.color_code || t('orderingUi.noColor') }} ·
                  {{ t('orderingUi.available', { n: option.boxes }) }}
                </option>
              </select>
            </label>
          </div>
          <div v-if="specification" class="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-sm">
            <span class="font-medium">{{ t('orderingUi.available', { n: specification.boxes }) }}</span>
            <span>{{ conversionRate }} {{ t('customer.checkout.m2PerBox') }}</span>
            <span v-if="inCart" class="text-muted-foreground">{{ t('orderingUi.inCart', { n: inCart }) }}</span>
          </div>
          <div class="grid items-end gap-3 sm:grid-cols-[minmax(7rem,10rem)_1fr]">
            <label class="grid gap-1.5 text-sm font-medium">
              {{ t('customer.cart.qty') }} ({{ t('customer.catalog.box') }})
              <Input
                v-model="quantity"
                type="number"
                inputmode="numeric"
                min="1"
                :max="remaining"
                step="1"
                :disabled="remaining === 0"
                class="h-11 text-base"
              />
            </label>
            <p class="flex items-center justify-between gap-2 text-sm sm:min-h-11 sm:justify-start">
              <span class="text-muted-foreground">{{ t('orderingUi.subtotal') }}</span>
              <strong class="tabular-nums">{{ fmtM2(canAdd ? enteredBoxes * conversionRate : 0) }}</strong>
            </p>
          </div>
          <p v-if="remaining > 0 && !canAdd" class="text-sm text-destructive">
            {{ t('orderingUi.quantityRange', { n: remaining }) }}
          </p>
          <p v-if="addedBoxes" role="status" class="text-sm font-medium text-primary">
            {{ t('orderingUi.added', { n: addedBoxes }) }}
          </p>
        </form>
      </Card>
    </div>

    <Teleport to="body">
      <Button
        v-if="catalogActive && view === 'colors' && selectedModel && colorsInModel.length"
        type="submit"
        form="catalog-specification"
        :disabled="!canAdd"
        class="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-4 z-30 h-11 gap-2 rounded-full px-4 shadow-lg md:bottom-6 md:left-auto md:right-4"
      >
        <ShoppingCart class="h-4 w-4" />
        {{ t('orderingUi.add') }}
      </Button>
    </Teleport>

    <Dialog
      v-model:open="cartDetailOpen"
      :title="t('customer.cart.title')"
      size="lg"
      class="self-end md:self-auto"
      focus-content
    >
      <!-- 明细列表（可滚动） -->
      <p v-if="!cartHasItems" class="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
        {{ t('customer.cart.empty') }}
      </p>
      <div v-else>
        <ul class="space-y-2">
          <li
            v-for="c in cart.items.value"
            :key="cart.keyOf(c)"
            class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg border bg-card p-2 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-x-3 sm:p-3"
          >
            <div class="h-11 w-11 overflow-hidden rounded-md border bg-muted sm:h-12 sm:w-12">
              <ProductImage :url="cartImages.get(c.product_id)" :model="c.model" compact />
            </div>
            <div class="min-w-0">
              <p class="font-mono text-sm font-semibold truncate" :title="c.model">{{ c.model }}</p>
              <p class="text-[11px] text-muted-foreground mt-0.5">
                <span class="font-mono">{{ c.color_code || t('orderingUi.noColor') }}</span>
                · L{{ c.stock_level }} · {{ c.conversion_rate }} м²/ящ · ≈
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
        <div class="space-y-2">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('customer.cart.totalBoxes') }}</span>
            <span class="font-mono font-semibold">{{ cartTotalBoxes }}</span>
          </div>
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('customer.cart.totalM2') }}</span>
            <span class="font-mono font-semibold">{{ fmtM2(cartTotalM2) }}</span>
          </div>
          <Button class="w-full h-11 font-medium" @click="goCheckout">
            {{ t('customer.cart.checkoutBtn') }}
          </Button>
        </div>
      </template>
    </Dialog>
  </div>
</template>

<!--
  src/views/customer/ProductBrowsePage.vue
  客户"盲价列表" —— 移动端优先 + 三级导航
  - 第 1 级：瓷砖分类 (12J / 12P / 12F ...)
  - 第 2 级：型号 (A12P001)
  - 第 3 级：色号 (D1 D2 ... A1 ...) + 该色号箱数
  - 不显示单价；按"整箱"下单；每箱 = conversion_rate 平方米
-->
<script setup lang="ts">
import { allows } from '@/lib/staffPermissions'
import { useAuth, catalogPainted } from '@/composables/useAuth'
import { pageRead } from '@/lib/pageCache'

import { tileSpecification, type TileSpecification } from '@/lib/tileSpecification'
import { surface } from '@/lib/tileFinish'
import { supabase } from '@/lib/supabase'
import CollectionCover from '@/components/product/CollectionCover.vue'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import { useLocalStorage } from '@vueuse/core'
import { ref, computed, onActivated, onDeactivated, watch, defineAsyncComponent } from 'vue'
import { List, LayoutGrid, Search, ChevronLeft, Box, ShoppingCart, SlidersHorizontal } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { fmtQuantity, fmtM2 } from '@/lib/formatters'
import { useRouter, useRoute } from 'vue-router'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Input from '@/components/ui/Input.vue'
import CategoryCardSkeleton from '@/components/ui/CategoryCardSkeleton.vue'
import ProductPagination from '@/components/product/ProductPagination.vue'
import CatalogProductCard from '@/components/product/CatalogProductCard.vue'
import CatalogStockFilter from '@/components/product/CatalogStockFilter.vue'
import { defaultStockFilter } from '@/lib/catalogStockFilter'
const ProductShowroom = defineAsyncComponent(() => import('@/components/product/ProductShowroom.vue'))
import ProductImage from '@/components/product/ProductImage.vue'

import { takePreview, type ProductWithColors } from '@/composables/useProducts'
import { useCart } from '@/composables/useCart'
import { isCartPanelOpen } from '@/composables/useFabState'
import { availableBoxes, useCatalogInventory } from './catalog/useCatalogInventory'
import CatalogSpecification from './catalog/CatalogSpecification.vue'
import CatalogCartDialog from './catalog/CatalogCartDialog.vue'

const { t, numberLocale } = useI18n()
const router = useRouter()
const route = useRoute()
const fetched = ref(false)
const refreshError = ref<string | null>(null)
let refreshInFlight: Promise<void> | null = null
defineOptions({ name: 'ProductBrowsePage' })
const MaterialPreview = defineAsyncComponent(() => import('@/components/product/ProductMaterialPreview.vue'))
const materialPreviewOpen = ref(false)
const faceSplit = ref<ShowroomLayout>({ columns: 0, rows: 0 })
const { appUser } = useAuth()
const canOrder = computed(() => allows(appUser.value, 'checkout'))
const cart = useCart()
const {
  isAdmin,
  role,
  loadProducts,
  loadDetails,
  needsDetail,
  detailError,
  loadSelection,
  products,
  productsById,
  selectedProductId,
  selectedModel,
  selectedCategory,
  search,
  query,
  stockFilter,
  categoriesWithCount: fullCategories,
  matchingModels,
  relatedModels,
  modelPage,
  modelPageSize,
  pagedModels,
} = useCatalogInventory()

const initialCategories = takePreview()
const previewVisible = computed(
  () =>
    !fetched.value &&
    !refreshError.value &&
    initialCategories.length > 0 &&
    !route.query.product &&
    !route.query.model &&
    !query.value &&
    selectedCategory.value === undefined &&
    stockFilter.value.preset === 'inStock',
)
const categoriesWithCount = computed(() => (previewVisible.value ? initialCategories : fullCategories.value))
const groups = ref(new Map<string, string>())
const dimensions = ref<TileSpecification>()
const selectedSpec = computed(() => {
  const product = selectedModel.value
  return product && tileSpecification(product.category ?? '', product.model, product.conversion_rate)
})
const selectedSurface = computed(() => surface(selectedModel.value?.category ?? '', groups.value))
function surfaceLabel(category = '') {
  const { finish } = surface(category, groups.value)
  return finish ? t(`accountPricing.finish.${finish}`) : ''
}
async function refreshGroups() {
  const data = await pageRead('surfaces:catalog', 1800000, async () => {
    const { data, error } = await supabase.rpc('catalog_surface_groups')
    if (error) throw error
    return data
  })
  const rows = data as { code: string; grp: string }[] | null
  if (rows?.length) groups.value = new Map(rows.map(({ code, grp }) => [code.trim().toUpperCase(), grp]))
}
const refresh = () => {
  if (refreshInFlight) return refreshInFlight
  refreshError.value = null
  refreshInFlight = (async () => {
    try {
      const inventory = loadProducts()
      void refreshGroups().catch(() => undefined)
      await inventory
      if (selectedCategory.value !== undefined && !products.value.some((p) => p.category === selectedCategory.value)) {
        selectedCategory.value = undefined
      }
      if (route.path === '/catalog') {
        syncModel('refresh')
        catalogPainted()
      }
    } catch (e) {
      if (route.path === '/catalog') catalogPainted(true)
      refreshError.value = e instanceof Error ? e.message : String(e)
    } finally {
      fetched.value = fetched.value || !refreshError.value
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

// Reuse the latest inventory snapshot on short navigation round trips.
onActivated(() => {
  if (previewVisible.value) catalogPainted()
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
const view = computed(() =>
  selectedModel.value ? 'colors' : selectedCategory.value !== undefined ? 'models' : 'categories',
)
const previewImage = computed(() => selectedModel.value?.image_url || selectedModel.value?.image_urls?.[0] || null)
watch([() => selectedModel.value?.product_id, previewImage], () => {
  dimensions.value = undefined
  faceSplit.value = { columns: 0, rows: 0 }
  materialPreviewOpen.value = false
})
const stockFilterActive = computed(() => stockFilter.value.preset !== 'inStock')
const stockFilterLabel = computed(() => {
  const filter = stockFilter.value
  if (filter.preset !== 'custom') return t(`catalogUi.stock.${filter.preset}`)
  if (filter.min !== null && filter.max !== null) return t('catalogUi.rangeLabel', { min: filter.min, max: filter.max })
  return filter.min !== null ? t('catalogUi.minLabel', { n: filter.min }) : t('catalogUi.maxLabel', { n: filter.max })
})
function resetStockFilter() {
  stockFilter.value = defaultStockFilter()
}
const quick = useLocalStorage('catalog:quick', false)
const quickProduct = ref('')
const quickOrder = computed(() => canOrder.value && quickProduct.value === selectedModel.value?.product_id)
function added() {
  cartPulse.value++
  if (quickOrder.value) back()
}
const filtersOpen = ref(false)
const showModels = computed(
  () => view.value === 'models' || (view.value === 'categories' && products.value.length > 0 && Boolean(query.value)),
)
const productPanel = ref<HTMLElement>()
const cartPulse = ref(0)
const cartDetailOpen = ref(false)
const openingCart = ref(false)
async function openCart() {
  if (openingCart.value) return
  openingCart.value = true
  try {
    await loadDetails(cart.items.value.map((item) => item.product_id))
    cartDetailOpen.value = true
  } catch {
    refreshError.value = t('feedback.failed')
  } finally {
    openingCart.value = false
  }
}
watch(cartDetailOpen, (open) => {
  isCartPanelOpen.value = open
})

const openCategory = (cat: string) => {
  selectedCategory.value = cat
  search.value = ''
}

function setProductLink(product?: string, replace = true, preserveSpec = false) {
  const query = {
    ...route.query,
    product,
    model: undefined,
    color: preserveSpec ? route.query.color : undefined,
    level: preserveSpec ? route.query.level : undefined,
  }
  const target = { path: '/catalog', query, hash: route.hash }
  void (replace ? router.replace(target) : router.push(target))
}

function syncModel(source: 'return' | 'refresh' | 'route') {
  const model = route.query.model
  if (typeof model === 'string' && model) {
    if (source === 'return' || (source === 'route' && refreshInFlight)) {
      selectedProductId.value = undefined
      return
    }
    const match = products.value.find((product) => product.model === model)
    selectedProductId.value = match?.product_id
    if (!match) {
      selectedCategory.value = undefined
      search.value = model
    }
    setProductLink(match?.product_id, true, !!match)
    return
  }
  // A return via the catalog tab keeps the draft. Back within the catalog removes the selection.
  const requested = route.query.product
  const id = requested === undefined && source !== 'route' ? selectedProductId.value : requested
  selectedProductId.value = typeof id === 'string' && productsById.value.has(id) ? id : undefined
  // A link missing from the cache may still be valid in the incoming inventory.
  if (requested !== selectedProductId.value && (source === 'refresh' || (source === 'route' && !refreshInFlight))) {
    setProductLink(selectedProductId.value)
  }
}

watch(
  () => [route.path, route.query.product, route.query.model] as const,
  ([path, id, model], [oldPath, oldId, oldModel]) => {
    if (path === '/catalog' && oldPath === path && (id !== oldId || model !== oldModel) && fetched.value)
      syncModel('route')
  },
)

function openModel(p: ProductWithColors, fast = false) {
  quickProduct.value = fast ? p.product_id : ''
  setProductLink(p.product_id, view.value === 'colors')
  selectedProductId.value = p.product_id
}

function openRelated(item: ProductWithColors) {
  openModel(item)
  productPanel.value?.scrollIntoView({ block: 'start' })
}

const back = () => {
  if (view.value === 'colors') {
    quickProduct.value = ''
    selectedProductId.value = undefined
    if (route.query.product !== undefined) setProductLink()
  } else if (view.value === 'models') {
    selectedCategory.value = undefined
    search.value = ''
  }
}

const goCheckout = () => {
  cartDetailOpen.value = false
  router.push('/checkout')
}

const cartTotalBoxes = computed(() => cart.totalBoxes())
const cartTotalM2 = computed(() => cart.totalM2())
const cartHasItems = computed(() => cartTotalBoxes.value > 0)
</script>

<template>
  <div
    class="catalog space-y-3 tabular-nums"
    :class="{ '!space-y-2.5 sm:!space-y-4 max-md:flex max-md:flex-col max-md:grow': view === 'colors' }"
  >
    <CollectionCover v-if="view === 'categories' && !showModels" :title="t('customer.catalog.title')" />
    <header
      class="catalog-tools glass sticky top-[calc(4.5rem+env(safe-area-inset-top))] md:top-24 z-20 rounded-[16px] border border-border/60 bg-card shadow-sm"
      :class="view === 'colors' ? 'space-y-2 p-1.5 sm:px-3 sm:py-2' : 'browse-tools'"
    >
      <div class="catalog-heading flex items-center gap-2">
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
              {{ selectedModel?.category }} {{ surfaceLabel(selectedModel?.category) }}
            </span>
            <span v-else-if="showModels">{{ matchingModels.length }} {{ t('customer.catalog.modelsUnit') }}</span>
            <span v-else>{{ t('customer.catalog.subtitle') }}</span>
          </p>
        </div>
        <Button
          type="button"
          v-if="canOrder"
          class="catalog-cart h-auto min-h-11 max-w-[65%] shrink-0 gap-1.5 rounded-full px-3 py-1 shadow-sm sm:gap-2 md:px-4"
          :aria-label="t('common.cart')"
          :aria-expanded="cartDetailOpen"
          :class="cartHasItems ? 'cart-filled' : ''"
          :disabled="openingCart"
          @click="openCart"
        >
          <span class="relative shrink-0" aria-hidden="true">
            <ShoppingCart
              :key="cartPulse"
              class="size-[18px]"
              :class="{ 'cart-feedback-icon': cartHasItems && !cartDetailOpen }"
            />
            <span v-if="cartHasItems" class="cart-dot" />
          </span>
          <span class="truncate font-semibold" :class="{ 'max-[359px]:sr-only': view === 'colors' }">
            {{ t('common.cart') }}
          </span>
          <span
            class="cart-count flex shrink-0 flex-col items-center gap-0.5 rounded-lg bg-primary-foreground/15 px-2 py-1 text-xs leading-[14px] tabular-nums"
          >
            <span>{{ fmtQuantity(cartTotalBoxes) }} {{ t('customer.catalog.box') }}</span>
            <span v-if="view === 'colors'" class="text-[10px] font-medium leading-3">
              {{ fmtM2(cartTotalM2) }}
            </span>
          </span>
        </Button>
      </div>
      <div v-if="view !== 'colors'" class="catalog-search flex items-center gap-2">
        <div
          class="flex min-w-0 flex-1 items-center rounded-full bg-card/80 ring-1 ring-inset ring-border focus-within:ring-2 focus-within:ring-primary/40"
        >
          <div class="relative min-w-0 flex-1">
            <Search
              class="max-[359px]:hidden pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              v-model="search"
              type="search"
              :aria-label="t('catalogUi.searchAll')"
              :placeholder="t('catalogUi.searchAll')"
              class="h-11 rounded-full border-0 bg-transparent pl-9 max-[359px]:pl-3 pr-2 text-base sm:text-sm focus-visible:ring-0"
            />
          </div>
          <div
            v-if="canOrder && showModels"
            class="flex shrink-0 items-center pr-1 before:h-5 before:w-px before:bg-border"
          >
            <button
              v-for="mode in ['quick', 'gallery']"
              :key="mode"
              type="button"
              :aria-label="t('workspace.' + mode)"
              :title="t('workspace.' + mode)"
              :aria-pressed="quick === (mode === 'quick')"
              @click="quick = mode === 'quick'"
              class="group flex size-11 items-center justify-center text-muted-foreground hover:text-primary aria-pressed:text-accent-foreground xl:w-auto"
            >
              <span
                class="flex h-9 w-10 items-center justify-center gap-1.5 rounded-full group-aria-pressed:bg-accent xl:h-8 xl:w-auto xl:px-3"
              >
                <component :is="mode === 'quick' ? List : LayoutGrid" class="size-4" aria-hidden="true" />
                <span class="hidden whitespace-nowrap text-sm font-semibold xl:inline">
                  {{ t('workspace.' + mode) }}
                </span>
              </span>
            </button>
          </div>
        </div>
        <Button
          variant="outline"
          class="relative h-11 shrink-0 gap-1.5 max-lg:w-11 max-lg:px-0"
          :title="t('catalogUi.filters')"
          :aria-expanded="filtersOpen"
          @click="filtersOpen = true"
        >
          <SlidersHorizontal class="h-4 w-4" />
          <span class="max-lg:sr-only">{{ t('catalogUi.filters') }}</span>
          <span
            v-if="stockFilterActive"
            class="rounded-full bg-accent px-1.5 text-primary max-lg:absolute max-lg:right-0 max-lg:top-0 max-lg:text-[10px]"
          >
            1
          </span>
        </Button>
      </div>
      <div v-if="view !== 'colors'" class="catalog-stock flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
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
      <span v-if="previewVisible" role="status" class="text-xs text-muted-foreground">{{ t('common.loading') }}</span>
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
    <div v-if="!fetched && !previewVisible" class="space-y-4">
      <div v-if="!refreshError" class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <CategoryCardSkeleton v-for="i in 6" :key="i" />
      </div>
    </div>

    <!-- 第 1 级：分类网格 -->
    <div v-else-if="view === 'categories' && !showModels">
      <div v-if="categoriesWithCount.length === 0" class="space-y-3 py-10">
        <div v-if="products.length > 0" class="text-center">
          <p class="mb-3 text-sm text-muted-foreground">{{ t('catalogUi.noStockMatch') }}</p>
          <Button v-if="stockFilterActive" variant="outline" @click="resetStockFilter">
            {{ t('catalogUi.resetFilters') }}
          </Button>
          <Button v-else variant="outline" @click="stockFilter = { preset: 'all', min: null, max: null }">
            {{ t('catalogUi.stock.all') }}
          </Button>
        </div>
        <!-- admin：库里压根没商品 -->
        <div v-else-if="isAdmin" class="text-center text-sm text-muted-foreground border border-dashed rounded-lg p-6">
          <p class="font-medium text-foreground">{{ t('customer.catalog.emptyNoProducts') }}</p>
          <p class="mt-1">
            {{ t('customer.catalog.emptyNoProductsHint') }}
          </p>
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
            <p class="truncate text-lg font-semibold tracking-tight" :title="cat">
              <span class="mr-1">{{ cat }}</span>
              <span class="text-xs font-medium text-muted-foreground">{{ surfaceLabel(cat) }}</span>
            </p>
            <p class="text-xs text-muted-foreground">
              {{ models }} {{ t('customer.catalog.modelsUnit') }} · {{ colors }} {{ t('customer.catalog.colorsUnit') }}
            </p>
            <p class="flex flex-wrap items-center gap-1.5 text-sm font-semibold tabular-nums text-primary">
              <Box class="h-3.5 w-3.5 shrink-0" />
              {{ boxes.toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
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
      <Card v-else-if="quick && canOrder" class="divide-y">
        <div v-for="p in pagedModels" :key="p.product_id" class="flex items-center gap-3 p-3">
          <button class="w-14 shrink-0" :aria-label="t('workspace.product') + ' ' + p.model" @click="openModel(p)">
            <img v-if="p.image_url" :src="p.image_url" alt="" loading="lazy" class="size-14 rounded-lg object-cover" />
            <span v-else class="grid size-14 place-items-center rounded-lg bg-muted text-xs">{{ p.category }}</span>
          </button>
          <button
            class="flex min-h-12 flex-1 min-w-0 flex-wrap items-center justify-between gap-2 text-left"
            @click="openModel(p, true)"
          >
            <span class="min-w-0">
              <strong class="block break-all text-base font-semibold">{{ p.model }}</strong>
              <span class="text-xs text-muted-foreground">
                {{ p.category }} · {{ p.conversion_rate }} {{ t('customer.checkout.m2PerBox') }}
              </span>
            </span>
            <span
              class="text-sm tabular-nums font-semibold"
              :class="availableBoxes(p) > 0 ? 'text-primary' : 'text-amber-700 dark:text-amber-300'"
            >
              {{ availableBoxes(p).toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }} ›
            </span>
          </button>
        </div>
      </Card>
      <div v-else class="tile-grid grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <CatalogProductCard
          v-for="p in pagedModels"
          :key="p.product_id"
          :p="p"
          :available-boxes="availableBoxes(p)"
          @open="openModel(p)"
        />
      </div>
      <ProductPagination v-model:page="modelPage" :total="matchingModels.length" :page-size="modelPageSize" />
    </div>

    <!-- 第 3 级：展厅与下单 -->
    <div
      v-else-if="view === 'colors' && selectedModel"
      ref="productPanel"
      class="w-full scroll-mt-40 max-md:grow flex flex-col gap-5"
    >
      <Card
        :class="{
          'max-md:grow max-md:grid-rows-[1fr_auto] max-md:[--shade-list-limit:clamp(7rem,17dvh,11rem)]':
            previewImage && !quickOrder,
          'mx-auto w-full max-w-xl': quickOrder,
          'lg:grid-cols-[minmax(0,1fr)_clamp(22rem,30vw,28rem)]': !quickOrder,
        }"
        class="grid overflow-hidden"
      >
        <div v-if="!quickOrder" class="flex min-w-0 flex-col justify-center bg-muted/40">
          <ProductShowroom
            v-if="previewImage"
            :key="selectedModel.product_id + previewImage"
            :paused="materialPreviewOpen || cartDetailOpen"
            :split="faceSplit"
            :finish="selectedSurface.finish"
            :span="selectedSurface.span"
            :spec="selectedSpec"
            v-model:dimensions="dimensions"
            :url="previewImage"
            :urls="selectedModel.image_urls"
            :model="selectedModel.model"
            @preview="materialPreviewOpen = true"
          />
          <ProductImage v-else :url="null" :model="selectedModel.model" media-class="!h-24 sm:!h-36 lg:!h-64" />
        </div>
        <div v-if="needsDetail" class="grid min-h-40 place-content-center">
          <Button v-if="detailError" @click="loadSelection">{{ t('common.refresh') }}</Button>
          <span v-else role="status">{{ t('common.loading') }}</span>
        </div>
        <div v-else-if="!canOrder" class="divide-y p-4 text-sm">
          <div v-for="(color, i) in selectedModel.colors" :key="i" class="flex justify-between gap-3 py-2">
            <span>
              {{ color.color_code }} ·
              {{ t(color.stock_level === 1 ? 'catalogUi.firstStock' : 'catalogUi.secondStock') }}
            </span>
            <strong>{{ fmtQuantity(color.boxes) }} {{ t('customer.catalog.box') }}</strong>
          </div>
        </div>
        <CatalogSpecification
          v-else
          :key="JSON.stringify([selectedModel.product_id, route.query.level, route.query.color])"
          :product="selectedModel"
          :initial-level="Number(route.query.level) || undefined"
          :initial-color="typeof route.query.color === 'string' ? route.query.color : undefined"
          @added="added"
        />
      </Card>
      <p v-if="selectedModel.remark" class="px-1 text-sm leading-relaxed text-muted-foreground">
        {{ selectedModel.remark }}
      </p>
      <section v-if="relatedModels.length" class="hidden min-w-0 pt-2 md:block">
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
            <ProductImage
              :url="item.image_url || item.image_urls?.[0]"
              :model="item.model"
              catalog
              aria-hidden="true"
              media-class="!h-auto aspect-[5/3]"
            />
            <span class="block truncate px-3 py-2 font-mono text-sm font-semibold group-hover:text-primary">
              {{ item.model }}
            </span>
          </button>
        </div>
      </section>
    </div>

    <div
      v-if="canOrder && cartHasItems && view !== 'colors'"
      class="cart-dock sticky z-20 flex items-center justify-between gap-2 p-2"
    >
      <button
        type="button"
        class="flex flex-wrap items-center gap-x-3 px-2 text-sm font-semibold min-h-11"
        :disabled="openingCart"
        @click="openCart"
      >
        <ShoppingCart class="hidden sm:block w-5 h-5" />
        <span>{{ fmtQuantity(cartTotalBoxes) }} {{ t('customer.catalog.box') }}</span>
        <span class="text-emerald-100">{{ fmtM2(cartTotalM2) }}</span>
      </button>
      <Button class="min-h-11 h-auto whitespace-normal max-w-[55%]" @click="goCheckout">
        {{ t('customer.cart.checkoutBtn') }}
      </Button>
    </div>
    <MaterialPreview
      v-if="materialPreviewOpen && view === 'colors' && selectedModel && previewImage"
      v-model:split="faceSplit"
      :finish="selectedSurface.finish"
      :span="selectedSurface.span"
      :spec="selectedSpec"
      v-model:dimensions="dimensions"
      :url="previewImage"
      :model="selectedModel.model"
      @close="materialPreviewOpen = false"
    />
    <CatalogCartDialog v-if="canOrder" v-model:open="cartDetailOpen" :products="productsById" @checkout="goCheckout" />
  </div>
</template>

<style scoped>
.browse-tools {
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  align-items: center;
  gap: 0.25rem 0.5rem;
  padding: 0.5rem 0.75rem;
}
@media (min-width: 640px) {
  .browse-tools {
    grid-template-columns: auto minmax(0, 1fr) fit-content(42%);
  }
  .browse-tools .catalog-heading {
    display: contents;
  }
  .browse-tools .catalog-heading > div {
    grid-row: 2;
    grid-column: 1 / 3;
    display: flex;
    align-items: baseline;
    gap: 0.625rem;
  }
  .browse-tools .catalog-heading h1 {
    font-size: 1rem;
    line-height: 1.5rem;
  }
  .browse-tools .catalog-heading p {
    flex-shrink: 0;
  }
  .browse-tools .catalog-cart {
    grid-column: 3;
    grid-row: 1;
    max-width: none;
    min-height: 2.5rem;
  }
  .catalog-search {
    grid-column: 1 / 3;
    grid-row: 1;
  }
  .browse-tools .catalog-heading > button:first-child {
    grid-area: 1 / 1;
  }
  .catalog-heading:has(> button:first-child) + .catalog-search {
    grid-column: 2;
  }
  .catalog-search :is(input, button) {
    height: 2.5rem;
  }
  .catalog-stock {
    grid-row: 2;
    grid-column: 3;
    justify-content: flex-end;
  }
  .catalog-stock button {
    min-height: 1.75rem;
  }
}

.pressable.cart-filled,
.cart-dock {
  background: linear-gradient(160deg, #17674f, #094838);
  color: white;
  box-shadow:
    inset 0 1px 0 #ffffff38,
    0 4px 12px #073e322b;
}
.cart-dot {
  position: absolute;
  right: -2px;
  top: -2px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ffd28a;
  box-shadow: 0 0 0 2px #155f49;
}
.cart-filled .cart-count {
  background: transparent;
  border-radius: 0;
  border-left: 1px solid #ffffff42;
  margin-left: 2px;
  padding: 0 2px 0 10px;
}
.cart-filled .cart-count > :first-child {
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1rem;
}
.cart-filled .cart-count > :nth-child(2) {
  color: #c8e6da;
  font-size: 11px;
}
.cart-dock .pressable {
  background: #f1faf6;
  color: #104d3e;
}
/* A short, damped wiggle followed by 5.52 seconds at rest. */
@keyframes cart-feedback {
  0%,
  8%,
  100% {
    transform: rotate(0);
  }
  1.6% {
    transform: rotate(-9deg);
  }
  3.2% {
    transform: rotate(7deg);
  }
  4.8% {
    transform: rotate(-5deg);
  }
  6.4% {
    transform: rotate(3deg);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .cart-feedback-icon {
    transform-origin: 50% 65%;
    animation: cart-feedback 6s ease-in-out infinite;
  }
}
</style>

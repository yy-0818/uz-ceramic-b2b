<!--
  src/views/customer/ProductBrowsePage.vue
  客户"盲价列表" —— 移动端优先 + 三级导航
  - 第 1 级：瓷砖分类 (12J / 12P / 12F ...)
  - 第 2 级：型号 (A12P001)
  - 第 3 级：色号 (D1 D2 ... A1 ...) + 该色号箱数
  - 不显示单价；按"整箱"下单；每箱 = conversion_rate 平方米
-->
<script setup lang="ts">
import TaskState from '@/components/ui/TaskState.vue'
import { vChange } from '@/directives/change'
import { interactionText as ui } from '@/lib/interactionText'
import { notify } from '@/composables/useFeedback'
import { catalogContext } from '@/composables/chat/catalogContext'
import { inject, shallowRef, onBeforeUnmount } from 'vue'
import { type CartAddition, cartRevision } from '@/composables/useCart'
import { pageSection } from '@/components/ui/pageSection'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { signal } from '@/lib/usageSignal'
import { useWords } from '@/components/finder/tools'
import { Compass } from 'lucide-vue-next'
const fw = useWords(),
  productMenu = ref<HTMLDialogElement>()
import { invalidatePages } from '@/lib/pageCache'
import FinderSkeleton from '@/components/finder/FinderSkeleton.vue'
import ProductNav from '@/components/finder/ProductNav.vue'
const loadFinder = () => import('@/components/finder/Finder.vue')
const sizing = ref<{ product: string; area: number; loss: number; boxes: number } | null>(null)
const Finder = pageSection(loadFinder, FinderSkeleton)

import { shadeLabel } from '@/lib/shadeLabel'

import { catalogUnit } from '@/lib/catalogUnit'
import { allows } from '@/lib/staffPermissions'
import { useAuth, catalogPainted } from '@/composables/useAuth'
import { pageRead } from '@/lib/pageCache'

import { tileSpecification, type TileSpecification } from '@/lib/tileSpecification'
import { catalogCategoryLabel } from '@/lib/catalogCategoryLabel'
import { surface } from '@/lib/tileFinish'
import { supabase } from '@/lib/supabase'
import CatalogBoxRates from '@/components/product/CatalogBoxRates.vue'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import {
  createReusableTemplate,
  useElementBounding,
  useElementSize,
  useLocalStorage,
  useMediaQuery,
} from '@vueuse/core'
import { nextTick, ref, computed, onActivated, onDeactivated, watch, defineAsyncComponent } from 'vue'
import {
  List,
  LayoutGrid,
  Search,
  ArrowRight,
  ChevronLeft,
  Box,
  X,
  ShoppingCart,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { fmtQuantity, fmtM2 } from '@/lib/formatters'
import { useRouter, useRoute } from 'vue-router'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Dialog from '@/components/ui/Dialog.vue'
import Input from '@/components/ui/Input.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import MobileModelsSkeleton from './catalog/MobileModelsSkeleton.vue'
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
import CatalogSpecificationSkeleton from './catalog/CatalogSpecificationSkeleton.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import CatalogCartDialog from './catalog/CatalogCartDialog.vue'

const { t, locale, numberLocale } = useI18n()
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
  finderPage,
  fetchFinderPage,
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
  previewCount,
  categoriesWithCount: fullCategories,
  mobileSelection,
  mobileCategory,
  matchingModels,
  relatedModels,
  modelPage,
  modelPageSize,
  pagedModels,
} = useCatalogInventory()

const hub = computed<boolean>(
  (previous) =>
    role.value !== 'test_customer' &&
    (route.path === '/catalog' ? ['find', 'fav', 'area', 'recent'].includes(String(route.query.hub)) : !!previous),
)
const owner = appUser.value?.id
const recent = useLocalStorage<string[]>('finder:' + owner + ':recent', [])
const searching = ref(false)
const searches = ref<string[]>([])
watch(
  () => appUser.value?.id,
  () => {
    searches.value = []
    searching.value = false
  },
)
const suggestions = computed(() =>
  appUser.value?.id !== owner || !Array.isArray(recent.value)
    ? []
    : recent.value
        .flatMap((id) => {
          const item = productsById.value.get(id)
          return item ? [item] : []
        })
        .slice(0, 4),
)
const suggest = computed(
  () =>
    searching.value &&
    !query.value &&
    appUser.value &&
    role.value !== 'test_customer' &&
    (suggestions.value.length || searches.value.length),
)
function rememberSearch() {
  const term = search.value.trim()
  if (!term || term.length > 80 || !matchingModels.value.length) return
  searches.value = [term, ...searches.value.filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, 4)
}
function leaveSearch(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) searching.value = false
}
function useSearch(term: string) {
  search.value = term
  searching.value = false
}
const chatModel = inject(catalogContext, null)
watch(
  [selectedModel, () => route.fullPath, () => appUser.value?.id],
  ([product, path, user], _, cleanup) => {
    if (
      !chatModel ||
      !product ||
      !user ||
      user !== owner ||
      route.path !== '/catalog' ||
      !(route.query.product === product.product_id || route.query.model === product.model)
    )
      return
    chatModel.value = { model: product.model, owner: user, path }
    const active = chatModel.value
    cleanup(() => {
      if (chatModel.value === active) chatModel.value = null
    })
  },
  { immediate: true },
)
watch(selectedModel, (p) => {
  if (p && appUser.value && owner === appUser.value.id && role.value !== 'test_customer')
    recent.value = [
      p.product_id,
      ...(Array.isArray(recent.value) ? recent.value : []).filter((id) => id !== p.product_id),
    ].slice(0, 32)
})
watch(
  () => route.query.hub,
  () => {
    if (route.path === '/catalog' && !route.query.product) clearSelection()
  },
)
// Fetch the optional finder code alongside inventory, including on a direct link.
watch(
  hub,
  (active) => {
    if (active && !fetched.value) void loadFinder().catch(() => undefined)
  },
  { immediate: true },
)
// For an unfiltered mobile landing, unblock the first 24 models while the
// complete search index is in flight. Cached visits skip the extra request.
const previewUser = computed(() => {
  const user = appUser.value
  if (!user || !['admin', 'guest', 'customer', 'fin_customer'].includes(user.role)) return
  if (fetched.value || route.path !== '/catalog' || route.query.hub !== 'find') return
  if (route.query.q || route.query.code || route.query.model) return
  return user.id
})
watch(
  previewUser,
  (uid, _, cleanup) => {
    finderPage.value = []
    if (!uid || route.query.product || !window.matchMedia('(max-width: 767px)').matches) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const rows = await fetchFinderPage(controller.signal)
        if (!controller.signal.aborted && previewUser.value === uid && !route.query.product && !refreshError.value)
          finderPage.value = rows
      } catch {
        // This optional first page must never fail or retry the full catalog read.
      }
    }, 120)
    cleanup(() => {
      clearTimeout(timer)
      controller.abort()
    })
  },
  { immediate: true },
)
const showingFinderPage = computed(() => !fetched.value && finderPage.value.length > 0)
const initialCategories = takePreview()
const previewVisible = computed(
  () =>
    !fetched.value &&
    !hub.value &&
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
      // Swap pages in the same render as fetched so search and open drafts stay mounted.
      finderPage.value = []
      if (selectedCategory.value !== undefined && !products.value.some((p) => p.category === selectedCategory.value)) {
        selectedCategory.value = undefined
      }
      if (route.path === '/catalog') {
        syncModel('refresh')
        catalogPainted()
      }
    } catch (e) {
      if (route.path === '/catalog') catalogPainted(true)
      refreshError.value = e instanceof Error && e.message ? e.message : t('catalogUi.loadFailed')
    } finally {
      fetched.value = fetched.value || !refreshError.value
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

async function refreshInventory() {
  if (!refreshInFlight) invalidatePages('inventory', 'surfaces')
  await refresh()
  return !refreshError.value
}

// Reuse the latest inventory snapshot on short navigation round trips.
onActivated(() => {
  if (previewVisible.value) catalogPainted()
  if (fetched.value) syncModel('return')
  void refresh()
})
onDeactivated(() => {
  productMenu.value?.close()
  if (sheetOpen.value) dismissSheet()
  materialPreviewOpen.value = false
  cartDetailOpen.value = false
  filtersOpen.value = false
  isCartPanelOpen.value = false
})

// 三级状态
const view = computed(() =>
  selectedModel.value && !sheetOpen.value ? 'colors' : selectedCategory.value !== undefined ? 'models' : 'categories',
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
const [DefineModes, CatalogModes] = createReusableTemplate()
const quick = useLocalStorage('catalog:quick', false)
const quickProduct = ref('')
const quickOrder = computed(() => canOrder.value && quickProduct.value === selectedModel.value?.product_id)
// A sheet is local to the list. Do not change the URL or replace the list behind it.
const sheetOpen = ref(false)
// Keep the contents mounted during the dialog's exit animation.
const sheetModel = computed<typeof selectedModel.value>((previous) =>
  sheetOpen.value ? selectedModel.value : previous,
)
function dismissSheet() {
  if (!sheetOpen.value) return
  sheetOpen.value = false
  selectedProductId.value = undefined
}
watch([canOrder, selectedModel], ([allowed, product]) => {
  if (!allowed || !product) dismissSheet()
})
const receipt = shallowRef<CartAddition>()
let receiptTimer: ReturnType<typeof setTimeout>
const addedCount = computed(() => receipt.value?.lines.reduce((sum, line) => sum + line.boxes, 0) ?? 0)
const additionLabel = computed(
  () => ui('added') + ' +' + fmtQuantity(addedCount.value) + ' ' + t('customer.catalog.box'),
)
function dismissReceipt() {
  clearTimeout(receiptTimer)
  receipt.value = undefined
}
onBeforeUnmount(dismissReceipt)
onDeactivated(dismissReceipt)
watch([cart.items, canOrder], dismissReceipt, { deep: true, flush: 'sync' })
function undoAddition() {
  const last = receipt.value
  if (!last) return
  dismissReceipt()
  if (last.undo()) notify.info(ui('undone'))
  else notify.info(ui('stale'))
}
function added(batch: CartAddition) {
  if (batch.revision && batch.revision === cartRevision()) {
    receipt.value = batch
    clearTimeout(receiptTimer)
    receiptTimer = setTimeout(dismissReceipt, 6500)
  }
  cartPulse.value++
  if (sheetOpen.value) dismissSheet()
  else if (quickOrder.value) closeOptions()
}
const filtersOpen = ref(false)
const wide = useMediaQuery('(min-width: 1100px)')
const narrow = useMediaQuery('(max-width: 639px)')
const hasList = computed(() => selectedCategory.value !== undefined || (products.value.length > 0 && !!query.value))
// Only a deliberate quick-order selection gets the split view. Shared links still open the full product.
const splitOrder = computed(() => wide.value && quick.value && quickOrder.value && hasList.value)
const finderSplit = computed(() => hub.value && wide.value && view.value === 'colors')
const fullDetail = computed(() => view.value === 'colors' && !splitOrder.value)
const showModels = computed(() => !fullDetail.value && hasList.value)
const listBack = computed(() => selectedCategory.value !== undefined && !fullDetail.value)
const listPanel = ref<HTMLElement>()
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
  if (open) {
    cartPulse.value = 0
    dismissReceipt()
  }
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
    need: preserveSpec ? route.query.need : undefined,
  }
  const target = { path: '/catalog', query, hash: route.hash }
  void (replace ? router.replace(target) : router.push(target))
}

function syncModel(source: 'return' | 'refresh' | 'route') {
  if (sheetOpen.value) {
    if (source === 'refresh' && !route.query.model && !route.query.product) return
    dismissSheet()
  }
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
    if (
      path === '/catalog' &&
      oldPath === path &&
      (id !== oldId || model !== oldModel) &&
      (fetched.value || showingFinderPage.value)
    )
      syncModel('route')
  },
)

function openModel(p: ProductWithColors, fast = false) {
  rememberSearch()
  searching.value = false
  if (fast && !wide.value && canOrder.value) {
    quickProduct.value = ''
    selectedProductId.value = p.product_id
    sheetOpen.value = true
    return
  }
  quickProduct.value = fast ? p.product_id : ''
  setProductLink(p.product_id, view.value === 'colors')
  selectedProductId.value = p.product_id
  if (splitOrder.value) void nextTick(() => productPanel.value?.focus({ preventScroll: true }))
}

function enterModel(event: KeyboardEvent) {
  if (!event.isComposing) rememberSearch()
  if (event.isComposing || !quick.value || !canOrder.value || !query.value || !showModels.value || refreshInFlight)
    return
  const matches = matchingModels.value.filter((p) => p.model.toLowerCase() === query.value)
  if (matches.length !== 1) return
  event.preventDefault()
  ;(event.target as HTMLInputElement).blur()
  openModel(matches[0]!, true)
}
function openRelated(item: ProductWithColors) {
  openModel(item)
  productPanel.value?.scrollIntoView({ block: 'start' })
}

function clearSelection() {
  quickProduct.value = ''
  selectedProductId.value = undefined
  if (route.query.product !== undefined) setProductLink()
}

function closeOptions() {
  const trigger = listPanel.value?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
  clearSelection()
  trigger?.focus({ preventScroll: true })
}

function switchMobileCategory(cat: string) {
  mobileSelection.value = cat
  void changeModelPage(1)
}

async function changeModelPage(page: number) {
  modelPage.value = page
  await nextTick()
  const panel = listPanel.value
  if (!panel) return
  panel.querySelector('.quick-list')?.scrollTo(0, 0)
  const tools = catalogRoot.value?.querySelector('.catalog-tools')
  if (tools && panel.getBoundingClientRect().top < tools.getBoundingClientRect().bottom) {
    panel.style.scrollMarginTop = tools.getBoundingClientRect().bottom + 12 + 'px'
    panel.scrollIntoView({ block: 'start' })
  }
}

function backFromToolbar() {
  if (fullDetail.value) return clearSelection()
  selectedCategory.value = undefined
  search.value = ''
}

// A new list context must not keep an order form for a product outside it.
watch([query, selectedCategory, stockFilter, modelPage, quick], () => {
  dismissSheet()
  if (route.path === '/catalog' && quickOrder.value) clearSelection()
})

const goCheckout = () => {
  cartDetailOpen.value = false
  router.push('/checkout')
}

const cartTotalBoxes = computed(() => cart.totalBoxes())
const cartTotalM2 = computed(() => cart.totalM2())
const toolbar = ref<HTMLElement>()
const { height: toolbarHeight } = useElementSize(toolbar, undefined, { box: 'border-box' })
const catalogRoot = ref<HTMLElement>()
const cartDock = ref<HTMLElement>()
const {
  left: catalogLeft,
  width: catalogWidth,
  update: measureCatalog,
} = useElementBounding(
  computed(() => listPanel.value ?? catalogRoot.value),
  { windowScroll: false },
)
const { height: dockHeight } = useElementSize(cartDock, undefined, { box: 'border-box' })
onActivated(() => void nextTick(measureCatalog))
const cartHasItems = computed(() => cartTotalBoxes.value > 0)
watch(selectedProductId, (id) => {
  if (id) signal('view', [id])
})

const pullEnabled = onPageRefresh(refreshInventory, {
  context: 'catalogUi',
  when: () =>
    !sheetOpen.value &&
    !cartDetailOpen.value &&
    !openingCart.value &&
    !filtersOpen.value &&
    !materialPreviewOpen.value &&
    !isCartPanelOpen.value,
})
function stockArea(p: Parameters<typeof availableBoxes>[0]) {
  const second = p.conversion_rate_level2 ?? p.conversion_rate
  if ((p.total_boxes_level1 && !(p.conversion_rate > 0)) || (p.total_boxes_level2 && !(second > 0))) return ''
  const area = p.total_boxes_level1 * p.conversion_rate + p.total_boxes_level2 * second
  return area > 0 ? fmtM2(area) : ''
}
</script>

<template>
  <div
    ref="catalogRoot"
    class="catalog space-y-3 tabular-nums"
    :style="
      canOrder && cartHasItems && !fullDetail
        ? { paddingBottom: 'var(--dock-space)', '--dock-space': Math.max(60, dockHeight) + 24 + 'px' }
        : undefined
    "
    :class="{
      '!space-y-2.5 sm:!space-y-4 max-md:flex max-md:flex-col max-md:grow': fullDetail,
      'split-order': splitOrder,
      'finder-split': finderSplit,
    }"
  >
    <DefineModes>
      <div
        class="mode-switch flex shrink-0 items-center pr-1 [.catalog-search_&]:before:h-5 [.catalog-search_&]:before:w-px [.catalog-search_&]:before:bg-border"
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
    </DefineModes>
    <div v-if="refreshError" role="alert" class="rounded-md border border-destructive/40 p-3 text-sm text-destructive">
      {{ refreshError }}
      <span v-if="pullEnabled" class="block mt-1 text-muted-foreground">{{ t('catalogUi.pullRefresh.pull') }}</span>
      <Button size="sm" variant="outline" class="ml-2" @click="refreshInventory">
        {{ t('common.refresh') }}
      </Button>
    </div>

    <FinderSkeleton v-if="hub && appUser && !fetched && !showingFinderPage && !refreshError" :uid="appUser.id" busy />
    <Finder
      v-else-if="hub && appUser && (fetched || showingFinderPage)"
      v-show="!fullDetail || finderSplit"
      :key="appUser.id"
      :uid="appUser.id"
      :products="showingFinderPage ? finderPage : products"
      :preview="showingFinderPage"
      @sizing="sizing = $event"
      :load-failed="!!refreshError"
      :groups="groups"
      @refresh="refreshInventory"
    />
    <header
      v-if="!hub || fullDetail"
      ref="toolbar"
      class="catalog-tools sticky top-[calc(3.25rem+env(safe-area-inset-top))] md:top-14 z-20 rounded-[16px] border border-border/60 bg-card"
      :class="fullDetail ? 'space-y-2 p-1.5 sm:px-3 sm:py-2' : ['browse-tools', { 'catalog-home': !showModels }]"
    >
      <div class="catalog-heading flex items-center gap-2">
        <Button
          v-if="fullDetail || listBack"
          size="icon"
          variant="ghost"
          :aria-label="t('catalogUi.back')"
          class="shrink-0"
          @click="backFromToolbar"
        >
          <ChevronLeft class="h-5 w-5" />
        </Button>
        <div
          class="min-w-0 flex-1"
          :class="{ 'sm:flex sm:items-center sm:gap-3': fullDetail, 'max-sm:sr-only': !fullDetail && !showModels }"
        >
          <h1 v-if="!fullDetail && !showModels" class="sr-only">{{ t('customer.catalog.title') }}</h1>
          <h1
            v-else
            :aria-label="fullDetail ? selectedModel?.model : undefined"
            class="truncate text-base sm:text-xl font-semibold"
          >
            <button
              v-if="fullDetail && role !== 'test_customer'"
              class="inline-flex items-center gap-1 max-w-full font-mono tracking-tight sm:text-xl"
              :aria-label="fw('hub') + ' ' + selectedModel?.model"
              @click="productMenu?.showModal()"
            >
              <span class="truncate">{{ selectedModel?.model }}</span>
              <Compass class="shrink-0 text-primary" :size="16" />
            </button>
            <span v-else-if="fullDetail">{{ selectedModel?.model }}</span>
            <span v-else-if="query">{{ t(narrow ? 'workspace.results' : 'catalogUi.searchResults') }}</span>
            <span v-else>{{ selectedCategory || t('customer.catalog.title') }}</span>
          </h1>
          <p class="text-xs text-muted-foreground" aria-live="polite">
            <span v-if="fullDetail" class="inline-flex rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
              {{ catalogCategoryLabel(selectedModel?.category) }} {{ surfaceLabel(selectedModel?.category) }}
            </span>
            <span v-else-if="showModels">
              {{ matchingModels.length }} {{ t(catalogUnit(locale, matchingModels.length, 'model')) }}
              <span v-if="narrow && !stockFilterActive" class="whitespace-nowrap text-primary">
                · {{ stockFilterLabel }}
              </span>
            </span>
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
          :disabled="openingCart || showingFinderPage"
          @click="openCart"
        >
          <span class="relative shrink-0" aria-hidden="true">
            <ShoppingCart
              :key="cartPulse"
              class="size-[18px]"
              :class="{ 'cart-feedback-icon': cartPulse > 0 && cartHasItems && !cartDetailOpen }"
            />
            <span v-if="cartHasItems" class="cart-dot" />
          </span>
          <span class="truncate font-semibold max-[359px]:sr-only">
            {{ t('common.cart') }}
          </span>
          <span
            class="cart-count flex shrink-0 flex-col items-center gap-0.5 rounded-lg bg-primary-foreground/15 px-2 py-1 text-xs leading-[14px] tabular-nums"
          >
            <span v-change="cartTotalBoxes">{{ fmtQuantity(cartTotalBoxes) }} {{ t('customer.catalog.box') }}</span>
            <span v-if="fullDetail" class="text-[10px] font-medium leading-3">
              {{ fmtM2(cartTotalM2) }}
            </span>
          </span>
        </Button>
      </div>
      <div v-if="!fullDetail" class="catalog-search flex items-center gap-2">
        <div
          class="flex min-w-0 flex-1 items-center rounded-xl bg-muted/80 ring-1 ring-inset ring-transparent focus-within:ring-2 focus-within:ring-primary/40"
        >
          <div class="search-field relative min-w-0 flex-1" @focusout="leaveSearch" @keydown.esc="searching = false">
            <Search
              class="max-[359px]:hidden pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              v-model="search"
              @focus="searching = true"
              @blur="rememberSearch"
              @click="searching = true"
              @keydown.enter="enterModel"
              type="search"
              :aria-label="t('catalogUi.searchAll')"
              :placeholder="t(narrow ? 'workspace.modelSearch' : 'catalogUi.searchAll')"
              class="h-11 rounded-full border-0 bg-transparent pl-9 max-[359px]:pl-3 pr-2 text-base sm:text-sm focus-visible:ring-0"
            />
            <div
              v-if="suggest"
              class="search-history absolute left-0 top-full z-30 mt-2 max-h-[42svh] w-[min(21rem,75vw)] overflow-auto rounded-2xl border bg-card p-3 shadow-xl"
              @mousedown.prevent
            >
              <section v-if="searches.length">
                <h3 class="mb-1 text-xs text-muted-foreground">{{ ui('searches') }}</h3>
                <div class="flex flex-wrap gap-1">
                  <button
                    v-for="term in searches"
                    :key="term"
                    type="button"
                    class="max-w-full truncate rounded-xl bg-muted px-3 py-2 text-sm"
                    @click="useSearch(term)"
                  >
                    {{ term }}
                  </button>
                </div>
              </section>
              <section v-if="suggestions.length" class="mt-2">
                <h3 class="mb-1 text-xs text-muted-foreground">{{ ui('recent') }}</h3>
                <div class="grid grid-cols-2 gap-1">
                  <button
                    v-for="item in suggestions"
                    :key="item.product_id"
                    class="truncate rounded-xl px-2 py-2 text-left text-sm font-medium hover:bg-muted"
                    type="button"
                    @click="openModel(item)"
                  >
                    {{ item.model }}
                  </button>
                </div>
              </section>
            </div>
          </div>
          <CatalogModes v-if="canOrder && showModels" />
        </div>
        <RouterLink
          v-if="role !== 'test_customer'"
          :class="{ 'max-sm:hidden': showModels }"
          class="inline-flex h-11 min-w-10 max-md:min-w-11 items-center justify-center gap-1 rounded-xl bg-primary/10 px-2 text-sm text-primary shrink-0"
          :to="{ path: '/catalog', query: { hub: 'find', q: search || undefined } }"
          :aria-label="fw('hub')"
        >
          <Compass :size="18" />
          <span class="hidden xl:inline">{{ fw('hub') }}</span>
        </RouterLink>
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
      <div
        v-if="!fullDetail && (!narrow || !showModels || stockFilterActive)"
        class="catalog-stock flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs"
      >
        <CatalogModes v-if="canOrder && narrow && !showModels" />
        <button
          type="button"
          class="inline-flex items-center gap-1.5 min-h-9 min-w-0 break-words text-left text-primary"
          @click="filtersOpen = true"
        >
          <Box class="size-4 shrink-0 sm:hidden" aria-hidden="true" />
          <span>
            <span class="max-sm:sr-only">{{ t('catalogUi.stockFilter') }}:</span>
            {{ stockFilterLabel }}
          </span>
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
      <span v-if="previewVisible" role="status" class="max-sm:sr-only text-xs text-muted-foreground">
        {{ t('common.loading') }}
      </span>
    </header>
    <CatalogStockFilter
      v-model="stockFilter"
      v-model:open="filtersOpen"
      :preview-count="fetched ? previewCount : undefined"
    />

    <p v-if="role === 'test_customer'" class="mb-3 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary">
      {{ t('testCustomer.notice') }}
    </p>
    <!-- First visit loads a skeleton; later visits retain UI state while refreshing. -->
    <div
      v-loading-surface
      v-if="!hub && !fetched && !previewVisible && !refreshError"
      class="space-y-4"
      aria-busy="true"
    >
      <div
        v-if="narrow && !showModels"
        aria-hidden="true"
        class="grid grid-cols-[clamp(3.25rem,15vw,4rem)_minmax(0,1fr)] items-start gap-1.5"
      >
        <div class="rounded-xl bg-muted/50 p-0.5">
          <div v-for="i in 8" :key="i" class="grid h-11 place-items-center">
            <Skeleton class="h-4 w-2/3" />
          </div>
        </div>
        <MobileModelsSkeleton :quick="quick && canOrder" />
      </div>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <CategoryCardSkeleton v-for="i in 6" :key="i" />
      </div>
    </div>

    <!-- 第 1 级：分类网格 -->
    <div v-else-if="!hub && (fetched || previewVisible) && view === 'categories' && !showModels">
      <div v-if="categoriesWithCount.length === 0">
        <TaskState v-if="products.length" kind="search" :title="t('catalogUi.noStockMatch')">
          <Button v-if="stockFilterActive" variant="outline" @click="resetStockFilter">
            {{ t('catalogUi.resetFilters') }}
          </Button>
          <Button v-else variant="outline" @click="stockFilter = { preset: 'all', min: null, max: null }">
            {{ t('catalogUi.stock.all') }}
          </Button>
        </TaskState>
        <TaskState
          v-else-if="!refreshError"
          kind="search"
          :title="t(isAdmin ? 'customer.catalog.emptyNoProducts' : 'customer.catalog.emptyNoAccess')"
          :hint="t(isAdmin ? 'customer.catalog.emptyNoProductsHint' : 'customer.catalog.emptyNoAccessHint')"
        >
          <Button variant="outline" @click="refreshInventory">{{ t('common.refresh') }}</Button>
        </TaskState>
      </div>
      <div
        v-else-if="narrow"
        ref="listPanel"
        data-page-motion
        class="mobile-samples min-w-0"
        :style="{
          '--rail-top': 'calc(3.25rem + env(safe-area-inset-top) + ' + (toolbarHeight + 12) + 'px)',
          '--rail-dock': (canOrder && cartHasItems ? dockHeight + 12 : 0) + 'px',
        }"
      >
        <div class="grid grid-cols-[clamp(3.25rem,15vw,4rem)_minmax(0,1fr)] items-start gap-1.5">
          <div
            data-no-pull
            class="sample-rail sticky top-[var(--rail-top)] overflow-y-auto overscroll-contain rounded-xl bg-muted/80 p-0.5"
          >
            <button
              v-for="{ cat } in categoriesWithCount"
              :key="cat"
              type="button"
              :aria-label="catalogCategoryLabel(cat)"
              :aria-pressed="cat === mobileCategory?.cat"
              class="block min-h-11 w-full rounded-lg py-1 text-[13px] leading-4 font-medium text-muted-foreground [overflow-wrap:anywhere] aria-pressed:bg-primary aria-pressed:font-bold aria-pressed:text-primary-foreground"
              @click="switchMobileCategory(cat)"
            >
              <span
                v-for="(part, i) in catalogCategoryLabel(cat).split(/[;；]/)"
                :key="i"
                :class="{ 'block text-xs font-normal opacity-80': i }"
              >
                <span v-if="i" class="sr-only">;</span>
                {{ part }}
              </span>
            </button>
          </div>
          <div
            v-if="mobileCategory"
            :key="mobileCategory.cat"
            class="sample-panel min-w-0 rounded-2xl border border-border/60 bg-card px-2 pb-2"
          >
            <div
              class="flex flex-wrap items-center justify-between gap-1 border-b py-2.5 text-xs text-muted-foreground"
            >
              <div class="min-w-0 [overflow-wrap:anywhere]">
                <strong class="mr-1 text-lg tracking-tight text-foreground">
                  {{ catalogCategoryLabel(mobileCategory.cat) }}
                </strong>
                <span
                  v-if="surfaceLabel(mobileCategory.cat)"
                  class="inline-block rounded-md bg-accent px-1.5 py-0.5 text-accent-foreground"
                >
                  {{ surfaceLabel(mobileCategory.cat) }}
                </span>
              </div>
              <div class="text-right">
                <span class="block text-sm font-semibold text-primary">
                  {{ mobileCategory.boxes.toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
                </span>
                <span>{{ mobileCategory.models }} {{ t(catalogUnit(locale, mobileCategory.models, 'model')) }}</span>
              </div>
            </div>
            <div v-if="quick && canOrder" class="quick-list divide-y divide-border/60">
              <div
                v-for="p in pagedModels"
                :key="p.product_id"
                v-change="receipt?.lines[0].product_id === p.product_id"
                class="flex items-center gap-2 py-2"
              >
                <button
                  class="size-11 shrink-0"
                  :aria-label="t('workspace.product') + ' ' + p.model"
                  @click="openModel(p)"
                >
                  <ProductImage
                    :url="p.image_url"
                    :model="p.model"
                    compact
                    catalog
                    media-class="!size-11 rounded-lg [&>img]:[scale:1.32]"
                  />
                </button>
                <button
                  class="quick-model min-h-12 min-w-0 flex-1 text-left [overflow-wrap:anywhere]"
                  aria-haspopup="dialog"
                  :aria-expanded="sheetOpen && selectedProductId === p.product_id"
                  @click="openModel(p, true)"
                >
                  <strong class="block text-sm">{{ p.model }}</strong>
                  <span class="flex flex-wrap items-center justify-between gap-x-1 text-xs">
                    <CatalogBoxRates :product="p" />
                    <span class="rounded-md bg-primary/[0.07] px-1.5 py-0.5 font-semibold text-primary">
                      {{ availableBoxes(p).toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
                    </span>
                  </span>
                  <span v-if="cart.qtyOf(p.product_id)" class="text-xs text-primary">
                    {{ t('orderingUi.inCart', { n: cart.qtyOf(p.product_id) }) }}
                  </span>
                </button>
              </div>
            </div>
            <div v-else class="tile-grid grid grid-cols-2 gap-x-3 gap-y-5 pt-3">
              <button
                v-for="p in pagedModels"
                :key="p.product_id"
                type="button"
                class="photo-card min-w-0 self-start text-left [overflow-wrap:anywhere] active:opacity-75"
                :aria-label="p.model"
                @click="openModel(p)"
              >
                <ProductImage
                  :url="p.image_url"
                  :urls="p.image_urls"
                  :model="p.model"
                  aria-hidden="true"
                  variant="list"
                  catalog
                  media-class="aspect-square !h-auto rounded-xl [&>img]:[scale:1.32]"
                />
                <span class="mt-2 block text-[15px] font-semibold leading-tight">{{ p.model }}</span>
                <span class="tile-stock mt-1 flex flex-wrap items-baseline gap-x-1.5 text-xs tabular-nums">
                  <strong :class="availableBoxes(p) ? 'text-primary' : 'text-muted-foreground'">
                    {{ availableBoxes(p).toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
                  </strong>
                  <span class="tile-area text-muted-foreground">{{ stockArea(p) }}</span>
                </span>
              </button>
            </div>
          </div>
          <MobileModelsSkeleton v-else :quick="quick && canOrder" aria-busy="true" />
        </div>
        <ProductPagination
          :page="modelPage"
          :total="matchingModels.length"
          :page-size="modelPageSize"
          @update:page="changeModelPage"
        />
      </div>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button
          v-for="{ cat, models, boxes, colors, cover } in categoriesWithCount"
          :key="cat"
          type="button"
          class="category-card group flex min-w-0 items-center gap-3 rounded-2xl border border-border/80 bg-card p-3 text-left transition hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
          @click="openCategory(cat)"
        >
          <div class="size-14 shrink-0 overflow-hidden rounded-[10px] bg-muted/50 min-[360px]:size-16 xl:size-20">
            <ProductImage :url="cover" :model="catalogCategoryLabel(cat)" compact catalog />
          </div>
          <div class="min-w-0 flex-1 space-y-1.5">
            <p class="truncate text-lg font-semibold tracking-tight" :title="catalogCategoryLabel(cat)">
              <span class="mr-1">{{ catalogCategoryLabel(cat) }}</span>
              <span class="text-xs font-medium text-muted-foreground">{{ surfaceLabel(cat) }}</span>
            </p>
            <p class="flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground">
              <span>{{ models }} {{ t(catalogUnit(locale, models, 'model')) }}</span>
              <span>{{ colors }} {{ t(catalogUnit(locale, colors, 'shade')) }}</span>
            </p>
          </div>
          <span class="trade-metric max-w-[38%] text-sm text-primary sm:text-base">
            {{ boxes.toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
          </span>
          <ChevronLeft
            class="h-4 w-4 shrink-0 rotate-180 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        </button>
      </div>
    </div>

    <!-- 第 2 级：型号卡片网格（含图片） -->
    <div v-else-if="!hub && showModels" ref="listPanel" data-page-motion class="model-list min-w-0">
      <TaskState
        v-if="matchingModels.length === 0"
        kind="search"
        :title="t('catalogUi.noStockMatch')"
        :hint="query ? t('customer.catalog.searchNotFound', { q: search.trim() }) : undefined"
      >
        <Button v-if="query" @click="search = ''">{{ t('common.clear') }}</Button>
        <Button v-if="stockFilterActive" variant="outline" @click="resetStockFilter">
          {{ t('catalogUi.resetFilters') }}
        </Button>
        <Button
          v-else-if="stockFilter.preset !== 'all'"
          variant="outline"
          @click="stockFilter = { preset: 'all', min: null, max: null }"
        >
          {{ t('catalogUi.stock.all') }}
        </Button>
        <Button v-else-if="!query" variant="outline" @click="backFromToolbar">{{ t('common.back') }}</Button>
      </TaskState>
      <Card v-else-if="quick && canOrder" class="quick-list divide-y overflow-hidden">
        <div
          v-for="p in pagedModels"
          :key="p.product_id"
          v-change="receipt?.lines[0].product_id === p.product_id"
          class="quick-row flex items-center gap-3 p-3 hover:bg-accent/40"
          :class="{ 'bg-accent shadow-[inset_3px_0_hsl(var(--primary))]': selectedProductId === p.product_id }"
        >
          <button class="size-14 shrink-0" :aria-label="t('workspace.product') + ' ' + p.model" @click="openModel(p)">
            <ProductImage
              v-if="p.image_url"
              :url="p.image_url"
              :model="p.model"
              compact
              catalog
              media-class="!size-14 rounded-lg"
            />
            <span v-else class="grid size-14 place-items-center rounded-lg bg-muted text-xs">
              {{ catalogCategoryLabel(p.category) }}
            </span>
          </button>
          <button
            class="quick-model flex min-h-12 flex-1 min-w-0 items-center justify-between gap-2 text-left"
            :aria-pressed="wide ? selectedProductId === p.product_id : undefined"
            :aria-haspopup="!wide ? 'dialog' : undefined"
            :aria-expanded="!wide ? sheetOpen && selectedProductId === p.product_id : undefined"
            @click="openModel(p, true)"
          >
            <span class="quick-description min-w-0">
              <span class="block">
                <strong class="break-all text-base font-semibold">{{ p.model }}</strong>
                <span
                  v-if="query || surfaceLabel(p.category)"
                  class="ml-2 text-xs text-muted-foreground max-[359px]:hidden"
                >
                  {{ query ? catalogCategoryLabel(p.category) : '' }} {{ surfaceLabel(p.category) }}
                </span>
              </span>
              <CatalogBoxRates :product="p" />
              <span
                v-if="cart.qtyOf(p.product_id)"
                class="mt-1 inline-block rounded-lg bg-primary/10 px-2 py-1 text-xs font-medium text-primary tabular-nums"
              >
                {{ t('orderingUi.inCart', { n: cart.qtyOf(p.product_id) }) }}
              </span>
            </span>
            <span
              class="shrink-0 max-w-[42%] text-right text-sm tabular-nums font-semibold [overflow-wrap:anywhere]"
              :class="availableBoxes(p) > 0 ? 'text-primary' : 'text-amber-700 dark:text-amber-300'"
            >
              {{ availableBoxes(p).toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
              <span aria-hidden="true" class="ml-1 max-[359px]:hidden">›</span>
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
          :area="stockArea(p)"
          @open="openModel(p)"
        />
      </div>
      <ProductPagination
        :page="modelPage"
        @update:page="changeModelPage"
        :total="matchingModels.length"
        :page-size="modelPageSize"
      />
    </div>

    <Dialog
      :open="sheetOpen"
      :title="sheetModel?.model"
      :description="
        sheetModel &&
        [catalogCategoryLabel(sheetModel.category), surfaceLabel(sheetModel.category)].filter(Boolean).join(' · ')
      "
      bottom-sheet
      swipe-to-close
      focus-content
      class="quick-order-sheet tabular-nums"
      @update:open="dismissSheet"
    >
      <CatalogSpecificationSkeleton
        v-if="sheetModel && 'color_codes' in sheetModel"
        sheet
        :product="sheetModel"
        :failed="detailError"
        @retry="loadSelection"
      />
      <CatalogSpecification
        v-else-if="sheetModel && canOrder"
        :key="sheetModel.product_id"
        :product="sheetModel"
        quick-order
        @added="added"
        @checkout="goCheckout"
      />
    </Dialog>

    <!-- 第 3 级：展厅与下单 -->
    <div
      v-if="view === 'colors' && selectedModel"
      ref="productPanel"
      data-page-motion
      :tabindex="splitOrder ? -1 : undefined"
      :aria-label="splitOrder ? selectedModel.model : undefined"
      :role="splitOrder ? 'region' : undefined"
      class="product-panel rounded-2xl focus-visible:outline-primary min-w-0 w-full scroll-mt-40 max-md:grow flex flex-col gap-5"
    >
      <Card
        :class="{
          'max-md:grow max-md:grid-rows-[1fr_auto] max-md:[--shade-list-limit:clamp(7rem,17dvh,11rem)]':
            previewImage && !quickOrder,
          'mx-auto w-full max-w-xl': quickOrder && !splitOrder,
          'lg:grid-cols-[minmax(0,1fr)_clamp(22rem,30vw,28rem)]': !quickOrder,
        }"
        class="grid overflow-hidden"
      >
        <div v-if="splitOrder" class="flex items-center gap-3 border-b p-4">
          <button
            v-if="previewImage"
            class="shrink-0"
            :aria-label="t('workspace.product') + ' ' + selectedModel.model"
            @click="openModel(selectedModel)"
          >
            <ProductImage
              :url="previewImage"
              :model="selectedModel.model"
              compact
              catalog
              media-class="!size-16 rounded-lg"
            />
          </button>
          <div class="min-w-0 flex-1">
            <h2 class="break-all text-xl font-semibold">{{ selectedModel.model }}</h2>
            <span class="text-sm text-muted-foreground">
              {{ catalogCategoryLabel(selectedModel.category) }} {{ surfaceLabel(selectedModel.category) }}
            </span>
          </div>
          <Button variant="ghost" size="icon" :aria-label="t('workspace.closeOptions')" @click="closeOptions">
            <X class="size-5" />
          </Button>
        </div>
        <div v-if="!quickOrder" class="flex min-w-0 flex-col justify-center bg-muted/40">
          <ProductShowroom
            v-if="previewImage"
            :key="selectedModel.product_id + previewImage"
            :paused="materialPreviewOpen || cartDetailOpen"
            :split="faceSplit"
            @layout="faceSplit = $event"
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
        <CatalogSpecificationSkeleton
          v-if="needsDetail"
          :product="selectedModel"
          :quick-order="quickOrder"
          :read-only="!canOrder"
          :failed="detailError"
          @retry="loadSelection"
        />
        <div v-else-if="!canOrder" class="divide-y p-4 text-sm">
          <div v-for="(color, i) in selectedModel.colors" :key="i" class="flex justify-between gap-3 py-2">
            <span>
              {{ shadeLabel(color.color_code, t) }} ·
              {{ t(color.stock_level === 1 ? 'catalogUi.firstStock' : 'catalogUi.secondStock') }}
            </span>
            <strong>{{ fmtQuantity(color.boxes) }} {{ t('customer.catalog.box') }}</strong>
          </div>
        </div>
        <CatalogSpecification
          v-else
          :key="JSON.stringify([selectedModel.product_id, route.query.level, route.query.color, route.query.need])"
          :product="selectedModel"
          :quick-order="quickOrder"
          :initial-level="Number(route.query.level) || undefined"
          :initial-color="typeof route.query.color === 'string' ? route.query.color : undefined"
          :sizing="sizing?.product === selectedModel.product_id ? sizing : undefined"
          :suggested-boxes="hub && typeof route.query.need === 'string' ? Number(route.query.need) : undefined"
          @added="added"
          @checkout="goCheckout"
        />
      </Card>

      <p v-if="selectedModel.remark" class="px-1 text-sm leading-relaxed text-muted-foreground">
        {{ selectedModel.remark }}
      </p>
      <section v-if="!splitOrder && relatedModels.length" class="hidden min-w-0 pt-2 md:block">
        <h2 class="mb-3 flex items-center gap-2 text-sm font-semibold sm:text-base">
          {{ t('orderingUi.related') }}
          <span class="rounded-md bg-primary/10 px-2 py-0.5 text-xs text-primary">
            {{ catalogCategoryLabel(selectedModel.category) }}
          </span>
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
      v-if="canOrder && cartHasItems && !fullDetail"
      ref="cartDock"
      :style="
        catalogWidth
          ? { left: catalogLeft + 'px', right: 'calc(100% - ' + (catalogLeft + catalogWidth) + 'px)' }
          : undefined
      "
      data-no-pull
      class="cart-dock fixed inset-x-3 z-30 flex items-center justify-between gap-2 p-2"
    >
      <button
        type="button"
        class="cart-totals flex min-w-0 items-center gap-x-2 md:gap-x-3 px-2 text-sm font-semibold min-h-11 [overflow-wrap:anywhere]"
        :disabled="openingCart || showingFinderPage"
        @click="openCart"
      >
        <ShoppingCart class="size-5 shrink-0 text-primary md:text-white" aria-hidden="true" />
        <span class="flex min-w-0 flex-wrap items-center gap-x-2 md:gap-x-3 text-start">
          <span v-change="cartTotalBoxes">{{ fmtQuantity(cartTotalBoxes) }} {{ t('customer.catalog.box') }}</span>
          <span v-change="cartTotalM2" class="text-muted-foreground md:text-emerald-100">{{ fmtM2(cartTotalM2) }}</span>
        </span>
      </button>
      <Button
        class="min-h-11 h-auto max-md:shrink-0 whitespace-normal max-w-[55%] gap-2 px-4 sm:px-6 font-bold"
        @click="goCheckout"
      >
        {{ t('customer.cart.checkoutBtn') }}
        <ArrowRight class="size-4 shrink-0" aria-hidden="true" />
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
    <dialog
      v-if="selectedModel"
      ref="productMenu"
      class="w-[min(92vw,26rem)] m-auto bg-card text-foreground rounded-2xl p-4 backdrop:bg-black/40"
    >
      <div class="flex items-center justify-between mb-2">
        <strong>{{ selectedModel.model }}</strong>
        <button class="size-10" @click="productMenu?.close()">×</button>
      </div>
      <ProductNav
        class="!flex-wrap"
        @click="productMenu?.close()"
        v-if="role !== 'test_customer'"
        :model="selectedModel.model"
        :product="selectedModel.product_id"
        :category="selectedModel.category"
      />
    </dialog>
    <Transition name="receipt">
      <div
        v-if="receipt && !sheetOpen && !cartDetailOpen && !filtersOpen && !materialPreviewOpen"
        :aria-live="fullDetail || splitOrder ? 'off' : 'polite'"
        class="cart-receipt fixed z-40 inset-x-3 mx-auto flex items-center gap-2 rounded-2xl border border-border bg-card p-2 pl-3 text-sm shadow-xl pointer-events-none"
        :style="{
          bottom: fullDetail ? 'auto' : 'calc(var(--nav-clearance, 4rem) + ' + (dockHeight + 16) + 'px)',
          top: fullDetail ? 'calc(var(--safe-top, 0px) + 4rem)' : 'auto',
        }"
      >
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold">{{ receipt.lines[0].model }} · L{{ receipt.lines[0].stock_level }}</p>
          <p class="truncate text-xs text-primary">
            {{ additionLabel }} ·
            {{ receipt.lines.map((line) => shadeLabel(line.color_code, t) + ' × ' + line.boxes).join(' · ') }}
          </p>
        </div>
        <button
          type="button"
          class="pointer-events-auto px-2 min-h-11 rounded-xl bg-accent text-primary font-semibold"
          @click="undoAddition"
        >
          {{ ui('undo') }}
        </button>
      </div>
    </Transition>
    <CatalogCartDialog v-if="canOrder" v-model:open="cartDetailOpen" :products="productsById" @checkout="goCheckout" />
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .search-field :deep(input) {
    transition:
      background 180ms,
      box-shadow 180ms,
      scale 180ms;
  }
  .search-field:focus-within :deep(input) {
    scale: 1 1.035;
  }
  .search-field :deep(input:focus) {
    background: hsl(var(--card));
    box-shadow: 0 3px 16px hsl(var(--primary) / 0.1);
  }
  .search-history {
    animation: search-in 175ms ease-out;
    transform-origin: top left;
  }
  @keyframes search-in {
    from {
      opacity: 0.25;
      transform: translateY(-4px) scale(0.97);
    }
  }
}
@media (max-width: 1279px) {
  .catalog-search .mode-switch {
    position: relative;
  }
  .catalog-search .mode-switch::after {
    content: '';
    position: absolute;
    left: 3px;
    top: 4px;
    bottom: 4px;
    width: 40px;
    background: hsl(var(--accent));
    border-radius: 999px;
    pointer-events: none;
  }
  .catalog-search .mode-switch:has(button:last-child[aria-pressed='true'])::after {
    transform: translateX(44px);
  }
  .catalog-search .mode-switch button {
    position: relative;
    z-index: 1;
  }
  .catalog-search .mode-switch button > span {
    background: transparent;
  }
  @media (prefers-reduced-motion: no-preference) {
    .catalog-search .mode-switch::after {
      transition: transform 210ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
  }
}
.sample-rail {
  max-height: max(44px, calc(100dvh - var(--rail-top) - var(--nav-clearance, 4rem) - var(--rail-dock) - 0.75rem));
  scrollbar-width: none;
}
@media (max-width: 767px) {
  /* Count the page gutter and card border once. Keep photos and tap targets full width. */
  .catalog {
    --chat-overlap: max(0px, var(--catalog-chat-inset, 0px) - var(--gutter) - 1px);
  }
  .sample-panel .quick-model {
    padding-inline-end: max(0px, var(--chat-overlap) - 0.5rem);
  }
  .photo-card:nth-child(even) > span {
    margin-inline-end: max(0px, var(--chat-overlap) - 0.5rem);
  }
  .quick-row .quick-model {
    padding-inline-end: max(0px, var(--chat-overlap) - 0.75rem);
    overflow-wrap: anywhere;
  }
  .quick-description :deep(.whitespace-nowrap),
  .model-list :deep(.tile-stock .whitespace-nowrap) {
    white-space: normal;
  }
  .quick-description {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .model-list :deep(.tile-caption) {
    padding-inline-end: max(0.5rem, var(--card-text-inset, 0px));
  }
  .model-list :deep(.tile-details) {
    padding-inline-end: max(0.75rem, var(--card-text-inset, 0px));
    overflow-wrap: anywhere;
  }
  .photo-card .tile-area,
  .model-list :deep(.tile-area) {
    overflow-wrap: anywhere;
  }
}
@media (max-width: 430px) {
  /* Match the stock and area baselines across both columns on phones. */
  .photo-card .tile-stock,
  .model-list :deep(.tile-stock) {
    flex-direction: column;
    align-items: flex-start;
    row-gap: 0.25rem;
  }
  .model-list :deep(.tile-area) {
    text-align: start;
  }
}
@media (max-width: 359px) {
  .model-list :deep(.tile-stock > .rounded-full) {
    padding-inline: 0.375rem;
  }
  .model-list :deep(.tile-stock svg) {
    display: none;
  }
  .sample-panel .tile-grid {
    column-gap: 0.5rem;
  }
  .photo-card .tile-stock {
    font-size: 0.6875rem;
    letter-spacing: -0.01em;
  }
}
@media (min-width: 640px) and (max-width: 767px) {
  .model-list .tile-card:nth-child(3n) {
    --card-text-inset: var(--chat-overlap);
  }
  .category-card:nth-child(even) {
    padding-inline-end: max(0.75rem, var(--chat-overlap));
  }
}
@media (max-width: 639px) {
  .model-list .tile-card:nth-child(even) {
    --card-text-inset: var(--chat-overlap);
  }
  .catalog-home.browse-tools {
    padding-inline: 0.5rem;
    border-radius: 1.25rem;
  }
  .catalog-home .catalog-cart {
    border-radius: 0.875rem;
  }
  .catalog-stock .mode-switch {
    position: relative;
    background: hsl(var(--muted));
    padding: 0;
    border-radius: 0.875rem;
  }
  .catalog-stock .mode-switch::before {
    content: '';
    position: absolute;
    inset: 3px auto 3px 3px;
    width: calc(50% - 6px);
    background: hsl(var(--card));
    box-shadow: 0 1px 4px rgb(0 0 0 / 12%);
    border-radius: 0.7rem;
  }
  .catalog-stock .mode-switch:has(button:last-child[aria-pressed='true'])::before {
    transform: translateX(calc(100% + 6px));
  }
  .catalog-stock .mode-switch button {
    position: relative;
  }
  .catalog-stock .mode-switch button > span {
    background: transparent;
  }
  .catalog-stock .mode-switch button[aria-pressed='true'] {
    color: hsl(var(--primary));
  }
}
@media (prefers-reduced-motion: no-preference) {
  .mode-switch::before {
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .sample-rail button,
  .sample-panel button,
  .mode-switch button,
  .catalog-home .catalog-cart {
    transition:
      background-color 180ms,
      color 180ms,
      scale 140ms;
  }
  .sample-rail button:active,
  .sample-panel button:active,
  .mode-switch button:active,
  .catalog-home .catalog-cart:active {
    scale: 0.96;
  }
  .sample-panel :is(.tile-grid, .quick-list) > :nth-child(-n + 8) {
    animation: reveal-samples 180ms ease-out backwards;
  }
  .sample-panel :is(.tile-grid, .quick-list) > :nth-child(n + 3) {
    animation-delay: 60ms;
  }
  .sample-panel :is(.tile-grid, .quick-list) > :nth-child(n + 5) {
    animation-delay: 120ms;
  }
  .sample-panel :is(.tile-grid, .quick-list) > :nth-child(n + 7) {
    animation-delay: 180ms;
  }
  @keyframes reveal-samples {
    from {
      opacity: 0.45;
    }
  }
}

.catalog-search :is(input, button) {
  height: 2.75rem;
  transition-property: color, background-color, border-color, box-shadow;
}
.finder-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(24rem, 43%);
  gap: 1rem;
  align-items: start;
}
.finder-split > .finder {
  grid-area: 1/1/4/2;
  max-height: calc(100dvh - 8rem);
  overflow: auto;
}
.finder-split > .catalog-tools,
.finder-split > .product-panel {
  grid-column: 2;
}
.finder-split > .product-panel > div:first-child {
  grid-template-columns: 1fr;
}

:global(.dialog-content.quick-order-sheet) {
  --opacity: 0.99;
  --shade-list-limit: clamp(8rem, 30dvh, 17rem);
  border-radius: 1.5rem 1.5rem 0 0;
  max-height: 92%;
}
:global(.quick-order-sheet > header) {
  padding-block: 1.125rem 0.75rem;
}
:global(.quick-order-sheet > header p) {
  margin-top: 0;
  font-size: 0.8125rem;
}
:global(.quick-order-sheet .dialog-body) {
  scroll-padding-bottom: 5rem;
  padding: 0;
}
:global(.quick-order-sheet #catalog-specification),
:global(.quick-order-sheet .specification-skeleton) {
  border: 0;
  padding: 0.875rem 1rem 0;
}
/* The compact catalog omits pallet sizes. Reserve the unit switch until details arrive. */
:global(.quick-order-sheet .single-spec) {
  min-height: 27.25rem;
  justify-content: space-between;
}
@media (max-height: 720px) and (max-width: 639px) {
  :global(.quick-order-sheet .single-spec) {
    min-height: 25.25rem;
  }
}
@media (min-width: 640px) {
  :global(.quick-order-sheet .single-spec) {
    min-height: 32.75rem;
  }
}
:global(.quick-order-sheet .order-summary) {
  position: sticky;
  bottom: 0;
  background: hsl(var(--card));
  padding-block: 0.75rem;
}
@media (max-width: 639px) {
  .catalog-home .catalog-heading {
    display: contents;
  }
  .catalog-home.browse-tools {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .catalog-home .catalog-search {
    grid-area: 1 / 1 / 2 / -1;
  }
  .catalog-home .catalog-cart {
    grid-area: 2 / 2;
    max-width: 100%;
    min-height: 2.75rem;
  }
  .catalog-home .catalog-stock > button {
    min-height: 2.75rem;
  }
  .catalog-home .catalog-stock > button:first-of-type {
    container-type: inline-size;
    flex: 1 1 4rem;
    overflow-wrap: anywhere;
  }
  @container (max-width: 85px) {
    .catalog-home .catalog-stock > button > svg {
      display: none;
    }
  }
  .catalog-home .catalog-stock {
    grid-area: 2 / 1;
    column-gap: 0.25rem;
  }
}
.split-order {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(22rem, 33vw, 30rem);
  column-gap: 1.25rem;
  align-items: start;
}
.split-order > :not(.product-panel, .model-list) {
  grid-column: 1 / -1;
}
.split-order > .model-list {
  grid-column: 1;
}
.split-order .product-panel {
  grid-column: 2;
}
@media (min-width: 1100px) {
  .quick-list {
    overflow-y: auto;
    max-height: max(22rem, calc(100dvh - 16.5rem));
    scroll-padding-bottom: var(--dock-space, 0px);
  }
  .quick-list:has(.quick-row:nth-child(5)) {
    padding-bottom: var(--dock-space, 0px);
  }
  .catalog:not(.split-order) .quick-description {
    display: grid;
    flex: 1;
    grid-template-columns: 40% 1fr;
    align-items: center;
    gap: 1rem;
  }
  .quick-row {
    padding-inline: 1.25rem;
  }
}

.browse-tools {
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  align-items: center;
  gap: 0.25rem 0.5rem;
  padding: 0.5rem 0.625rem;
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

  .catalog-stock {
    grid-row: 2;
    grid-column: 3;
    justify-content: flex-end;
  }
  .catalog-stock button {
    min-height: 1.75rem;
  }
}

/* Keep the filled cart above the shared button reset, regardless of CSS load order. */
.catalog-tools .catalog-cart.cart-filled,
.cart-dock {
  background: #094838 linear-gradient(160deg, #17674f, #094838);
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
.cart-dock {
  box-shadow:
    0 8px 26px #073e3238,
    0 2px 6px #073e3226;
}
.cart-dock .pressable {
  border-radius: 999px;
  box-shadow: none;
  background: #f1faf6;
  color: #104d3e;
}
@media (max-width: 767px) {
  .browse-tools .catalog-cart.cart-filled {
    color: hsl(var(--accent-foreground));
    background: hsl(var(--accent));
    box-shadow: inset 0 0 0 1px hsl(var(--primary) / 0.1);
  }
  .browse-tools .cart-filled .cart-count {
    border-color: hsl(var(--primary) / 0.23);
  }
  .browse-tools .cart-dot {
    background: hsl(var(--primary));
    box-shadow: 0 0 0 2px hsl(var(--accent));
  }
  .cart-dock {
    background: transparent;
    color: hsl(var(--foreground));
    box-shadow: none;
  }
  /* Extend only the background, keeping the measured checkout row and tab hit areas independent. */
  .cart-dock::before,
  .cart-dock::after {
    content: '';
    position: absolute;
    z-index: -1;
    inset: 0 0 calc(var(--nav-bottom) - var(--nav-clearance));
    border-radius: 1.375rem;
    pointer-events: none;
  }
  .cart-dock::before {
    border: 1px solid hsl(var(--border) / 0.7);
    background: var(--dock-surface, hsl(var(--card)));
    -webkit-backdrop-filter: var(--dock-blur, none);
    backdrop-filter: var(--dock-blur, none);
    box-shadow: var(--dock-shadow, var(--shadow-float));
  }
  /* Fade a solid veil rather than animating a second backdrop filter. */
  .cart-dock::after {
    border: 1px solid transparent;
    background: padding-box hsl(var(--card));
    opacity: var(--dock-veil, 0);
    transition: opacity 180ms ease;
  }
  /* Soften the dots behind the numbers only, especially over light tiles in dark mode. */
  .cart-totals {
    background: radial-gradient(ellipse 84% 74% at center, hsl(var(--card) / 0.54) 40%, transparent 76%);
  }
  .cart-totals .text-muted-foreground {
    color: hsl(var(--foreground) / 0.77);
  }
  .cart-dock .pressable {
    border-radius: 0.9375rem;
    background: hsl(var(--primary));
    color: hsl(var(--primary-foreground));
  }
  .cart-receipt {
    right: max(0.75rem, var(--catalog-chat-inset, 0px));
  }
}
.cart-receipt {
  max-width: min(24rem, calc(100vw - 2rem));
}
@media (min-width: 768px) {
  .cart-receipt {
    bottom: 5.7rem !important;
    top: auto !important;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .receipt-enter-active,
  .receipt-leave-active {
    transition:
      opacity 170ms,
      translate 190ms ease-out;
  }
  .receipt-enter-from,
  .receipt-leave-to {
    opacity: 0;
    translate: 0 6px;
  }
  .cart-feedback-icon {
    animation: cart-feedback 0.32s ease-out;
  }
}
@keyframes cart-feedback {
  40% {
    transform: scale(1.16) rotate(-8deg);
  }
  70% {
    transform: scale(0.96);
  }
}
</style>

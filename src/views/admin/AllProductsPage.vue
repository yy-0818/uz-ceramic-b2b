<script setup lang="ts">
import MobileActions from '@/components/ui/MobileActions.vue'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useWords } from '@/components/finder/tools'
const fw = useWords()
import { useRoute } from 'vue-router'
import { fits, sizeOf } from '@/components/finder/tools'
const libraryRoute = useRoute()
const incomplete = ref(false)
const missing = (p: ProductWithColors) => !p.image_url || !sizeOf(p) || !(p.conversion_rate > 0)

import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { invalidatePages } from '@/lib/pageCache'

import CollectionCover from '@/components/product/CollectionCover.vue'
import Select from '@/components/ui/Select.vue'
import { confirmAction } from '@/composables/useFeedback'
import { usePageBack } from '@/composables/usePageBack'
import { ref, computed, onMounted, shallowRef, watch } from 'vue'
import {
  Search,
  RefreshCw,
  Upload,
  Database,
  ArrowLeft,
  List,
  LayoutGrid,
  SlidersHorizontal,
  ChevronRight,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Input from '@/components/ui/Input.vue'
import Dialog from '@/components/ui/Dialog.vue'
import ProductThumbnail from '@/components/product/ProductThumbnail.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import DataLoading from '@/components/ui/DataLoading.vue'
import ProductCardSkeleton from '@/components/ui/ProductCardSkeleton.vue'

import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { uploadProductImage, removeProductImage } from '@/composables/useProductImage'

import ProductPagination from '@/components/product/ProductPagination.vue'
import CatalogProductCard from '@/components/product/CatalogProductCard.vue'
import ProductCard, { type UploadState } from './all-products/ProductCard.vue'
import BulkImportDialog from './all-products/BulkImportDialog.vue'

const { t, numberLocale } = useI18n()
const productsApi = useProducts()

type DirectoryRow = ProductWithColors & { color_codes?: string[] }
const items = ref<DirectoryRow[]>([])
const loading = ref(true)
// Only a complete snapshot can drive totals, filters or image changes.
const preview = shallowRef<ProductWithColors[]>([])
const awaitingCatalog = computed(() => loading.value && items.value.length === 0)
const error = ref<string | null>(null)
const search = ref(typeof libraryRoute.query.q === 'string' ? libraryRoute.query.q : '')
watch(
  () => libraryRoute.query.q,
  (value) => {
    if (typeof value === 'string') search.value = value
  },
)
const categoryFilter = ref<string>('all')
const onlyWithStock = ref(false)
const { appUser } = useAuth()
const editable = computed(() => appUser.value?.role === 'admin' && allows(appUser.value, 'images'))
const missingImage = ref(false)
const filtersOpen = ref(false)
const layout = ref<'list' | 'gallery'>('list')
const detailId = ref<string | null>(null)
const detail = computed(() =>
  (awaitingCatalog.value ? preview.value : items.value).find((product) => product.product_id === detailId.value),
)
const filterCount = computed(
  () =>
    Number(categoryFilter.value !== 'all') +
    Number(onlyWithStock.value) +
    Number(missingImage.value) +
    Number(incomplete.value),
)
const unfiltered = computed(() => !filterCount.value && !search.value.trim())
const showPreview = computed(() => unfiltered.value && preview.value.length > 0)
const showSkeleton = computed(() => awaitingCatalog.value && !showPreview.value)
const fileInput = ref<HTMLInputElement | null>(null)
const uploadTargetId = ref<string | null>(null)
const uploadErr = ref<string | null>(null)

// Upload state
const uploads = ref<Map<string, UploadState>>(new Map())
const statusFor = (id: string) => uploads.value.get(id)

const load = async (force = false) => {
  loading.value = true
  error.value = null
  let pending = true
  // A timed-out read may still finish after the next pull has started.
  const showFirstPage = (rows: ProductWithColors[]) => {
    if (pending) preview.value = rows
  }
  try {
    const rows = await productsApi.fetchCatalogSummary(
      force,
      awaitingCatalog.value && unfiltered.value ? showFirstPage : undefined,
    )
    // Keep page details and image edits out of the shared search snapshot.
    items.value = rows.map((row) => ({ ...row }))
  } catch (e: any) {
    if (preview.value.length) detailId.value = null
    error.value = e.message ?? String(e)
  } finally {
    pending = false
    preview.value = []
    loading.value = false
  }
}
onMounted(load)

// Recompute categories from items
const categories = computed(() => {
  const set = new Set<string>()
  for (const p of items.value) set.add(p.category)
  return Array.from(set).sort()
})

const categoryOptions = computed(() => [
  { value: 'all', label: t('admin.productsAll.allCategory') },
  ...categories.value.map((category) => ({ value: category, label: category })),
])

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  const cat = categoryFilter.value
  const stock = onlyWithStock.value
  const results = items.value.filter((p) => {
    if (cat !== 'all' && p.category !== cat) return false
    if (stock && p.total_boxes_level1 + p.total_boxes_level2 <= 0) return false
    if (incomplete.value && !missing(p)) return false
    if (missingImage.value && p.image_url) return false
    if (!q) return true
    return fits(p, q) || (p.remark?.toLowerCase().includes(q) ?? false) || p.category.toLowerCase().includes(q)
  })
  return q ? results.sort((a, b) => Number(b.model.toLowerCase() === q) - Number(a.model.toLowerCase() === q)) : results
})

const page = ref(1)
const pageSize = 48
const pagedProducts = computed(() =>
  showPreview.value ? preview.value : filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize),
)
watch(
  [search, incomplete, categoryFilter, onlyWithStock, missingImage],
  () => {
    page.value = 1
  },
  { flush: 'sync' },
)
watch(
  () => filtered.value.length,
  (total) => {
    page.value = Math.min(page.value, Math.max(1, Math.ceil(total / pageSize)))
  },
)

// The compact catalog has counts and cover images for every model. Only the
// displayed page needs the gallery slides, shade quantities and pallet details.
const detailAttempt = ref(0)
const detailFailed = ref(false)
const needsDetails = (row: DirectoryRow) => 'color_codes' in row
const visibleRows = computed<DirectoryRow[]>(() => {
  const rows: DirectoryRow[] = pagedProducts.value
  const open = detail.value
  return open && !rows.includes(open) ? [...rows, open] : rows
})
watch([visibleRows, detailAttempt], ([rows], _, cleanup) => {
  const pending = rows.filter(needsDetails)
  detailFailed.value = false
  if (!pending.length) return
  let current = true
  const fetchPage = async () => {
    try {
      const result = await productsApi.fetchCatalogDetails(pending.map((row) => row.product_id))
      if (!current) return
      const byId = new Map(result.map((row) => [row.product_id, row]))
      for (const row of pending) {
        const full = byId.get(row.product_id)
        if (!full) {
          detailFailed.value = true
          continue
        }
        // Do not undo an image upload or removal completed during this read.
        if (row.image_url === full.image_url && !row.image_urls) row.image_urls = full.image_urls
        row.colors = full.colors
        row.total_boxes_level1 = full.total_boxes_level1
        row.total_boxes_level2 = full.total_boxes_level2
        row.reserved_boxes = full.reserved_boxes
        delete row.color_codes
      }
    } catch {
      if (current) detailFailed.value = true
    }
  }
  const timer = setTimeout(fetchPage, search.value.trim() ? 200 : 0)
  cleanup(() => {
    current = false
    clearTimeout(timer)
  })
})

const performUpload = async (productId: string, file: File) => {
  uploadErr.value = null
  uploads.value.set(productId, { productId, file, percent: 0, status: 'uploading' })
  uploads.value = new Map(uploads.value)
  try {
    const url = await uploadProductImage(productId, file, {
      onProgress: (p) => {
        const cur = uploads.value.get(productId)
        if (!cur) return
        uploads.value.set(productId, { ...cur, percent: p })
        uploads.value = new Map(uploads.value)
      },
    })
    invalidatePages('inventory')
    const cur = uploads.value.get(productId)
    if (cur) {
      uploads.value.set(productId, { ...cur, percent: 100, status: 'done' })
      uploads.value = new Map(uploads.value)
    }
    const target = items.value.find((p) => p.product_id === productId)
    if (target) {
      target.image_url = url
      target.image_urls = [url]
    }
    setTimeout(() => {
      if (uploads.value.get(productId)?.status === 'done') {
        uploads.value.delete(productId)
        uploads.value = new Map(uploads.value)
      }
    }, 2000)
  } catch (e: any) {
    uploadErr.value = e.message ?? String(e)
    const cur = uploads.value.get(productId)
    if (cur) {
      uploads.value.set(productId, { ...cur, status: 'error', message: e.message })
      uploads.value = new Map(uploads.value)
    }
  }
}

const onFileSelected = async (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file || !uploadTargetId.value) return
  const productId = uploadTargetId.value
  uploadTargetId.value = null
  if (fileInput.value) fileInput.value.value = ''
  await performUpload(productId, file)
}

const onRetry = async (productId: string, file: File) => {
  await performUpload(productId, file)
}

const onRemove = async (productId: string) => {
  if (!(await confirmAction({ title: t('admin.productsAll.confirmDelImage'), destructive: true }))) return
  try {
    await removeProductImage(productId)
    invalidatePages('inventory')
    const target = items.value.find((p) => p.product_id === productId)
    if (target) {
      target.image_url = null
      target.image_urls = []
    }
    uploads.value.delete(productId)
    uploads.value = new Map(uploads.value)
  } catch (e: any) {
    uploadErr.value = e.message ?? String(e)
  }
}

const onClearUpload = (productId: string) => {
  uploads.value.delete(productId)
  uploads.value = new Map(uploads.value)
}

const onPickImage = (productId: string) => {
  uploadTargetId.value = productId
  fileInput.value?.click()
}

const goBack = usePageBack('/catalog')

// ===== 批量导入 =====
const bulkDialogOpen = ref(false)
const modelToProductId = computed(() => {
  const m = new Map<string, string>()
  for (const p of items.value) m.set(p.model, p.product_id)
  return m
})
const existingImageProductIds = computed(() => new Set(items.value.filter((p) => p.image_url).map((p) => p.product_id)))
const openBulkImport = () => {
  if (items.value.length === 0) {
    error.value = t('interfaceText.empty')
    return
  }
  bulkDialogOpen.value = true
}
const onBulkDone = async () => {
  // 批量上传完成后重新拉一次列表, 让新图即时显示
  await load(true)
}

const pullEnabled = onPageRefresh(
  async () => {
    await load(true)
    return !error.value
  },
  { busy: () => loading.value || [...uploads.value.values()].some((item) => item.status === 'uploading') },
)
</script>

<template>
  <div class="collection space-y-3">
    <CollectionCover :title="t('nav.allProducts')" />
    <header
      class="catalog-tools glass sticky top-[calc(3.25rem+env(safe-area-inset-top))] md:top-14 z-20 grid items-center gap-x-2 gap-y-1 rounded-[16px] border border-border/60 bg-card px-3 py-2 shadow-sm"
    >
      <div class="flex min-w-0 items-center gap-1 sm:gap-2">
        <Button size="icon" variant="ghost" :aria-label="t('catalogUi.back')" class="shrink-0" @click="goBack">
          <ArrowLeft class="h-4 w-4" />
        </Button>
        <div class="min-w-0 flex-1 sm:min-w-24">
          <p class="text-sm font-medium tabular-nums text-foreground" aria-live="polite">
            <span v-loading-surface v-if="showSkeleton" class="flex h-5 items-center">
              <Skeleton class="h-2.5 w-16 max-w-full" />
              <span class="sr-only">{{ t('common.loading') }}</span>
            </span>
            <span v-else-if="showPreview">{{ t('common.loading') }}</span>
            <template v-else-if="items.length || !error">
              {{ filtered.length.toLocaleString(numberLocale) }} / {{ items.length.toLocaleString(numberLocale) }}
            </template>
          </p>
        </div>
        <MobileActions>
          <Button
            size="sm"
            variant="outline"
            class="h-10 w-10 shrink-0 px-0 2xl:w-auto 2xl:px-3"
            :aria-label="t('catalogUi.bulkImport')"
            :title="t('catalogUi.bulkImport')"
            v-if="editable"
            :disabled="!items.length"
            @click="openBulkImport"
          >
            <Upload class="h-4 w-4" aria-hidden="true" />
            <span class="action-label hidden 2xl:inline">{{ t('catalogUi.bulkImport') }}</span>
          </Button>
          <div class="view-modes flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              size="sm"
              variant="ghost"
              :class="layout === 'list' ? 'h-9 px-2 sm:gap-1.5 bg-card shadow-sm' : 'h-9 px-2 sm:gap-1.5'"
              :aria-pressed="layout === 'list'"
              :title="t('catalogUi.list')"
              :aria-label="t('catalogUi.list')"
              @click="layout = 'list'"
            >
              <List class="h-4 w-4" />
              <span class="action-label hidden 2xl:inline">{{ t('catalogUi.list') }}</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              :class="layout === 'gallery' ? 'h-9 px-2 sm:gap-1.5 bg-card shadow-sm' : 'h-9 px-2 sm:gap-1.5'"
              :aria-pressed="layout === 'gallery'"
              :title="t('catalogUi.gallery')"
              :aria-label="t('catalogUi.gallery')"
              @click="layout = 'gallery'"
            >
              <LayoutGrid class="h-4 w-4" />
              <span class="action-label hidden 2xl:inline">{{ t('catalogUi.gallery') }}</span>
            </Button>
          </div>
        </MobileActions>
        <Button
          v-if="!pullEnabled"
          size="icon"
          variant="ghost"
          :aria-label="t('admin.productsAll.refresh')"
          :disabled="loading"
          @click="load(true)"
        >
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
        </Button>
      </div>
      <div class="flex min-w-0 items-center gap-2">
        <div class="relative min-w-0 flex-1">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            v-model="search"
            type="search"
            :aria-label="t('admin.productsAll.searchPh')"
            :placeholder="t('admin.productsAll.searchPh')"
            class="h-11 rounded-full pl-9 text-base sm:text-sm"
          />
        </div>
        <Button
          variant="outline"
          class="h-11 shrink-0 gap-1.5 max-md:bg-primary/10 max-md:text-primary max-md:border-transparent max-md:px-3 xl:px-3"
          :class="editable ? '' : 'xl:hidden'"
          :title="t('catalogUi.filters')"
          :aria-expanded="filtersOpen"
          @click="filtersOpen = true"
        >
          <SlidersHorizontal class="h-4 w-4" />
          <span class="xl:sr-only">{{ t('catalogUi.filters') }}</span>
          <span v-if="filterCount">{{ filterCount }}</span>
        </Button>
        <div class="hidden items-center gap-2 xl:flex">
          <Select
            v-model="categoryFilter"
            :aria-label="t('customer.catalog.classification')"
            class="h-11 max-w-48 rounded-full"
            :options="categoryOptions"
            :disabled="awaitingCatalog"
          />
          <Button
            size="sm"
            :variant="onlyWithStock ? 'secondary' : 'outline'"
            :aria-pressed="onlyWithStock"
            @click="onlyWithStock = !onlyWithStock"
          >
            {{ t('admin.productsAll.withStock') }}
          </Button>
          <Button
            size="sm"
            :variant="missingImage ? 'secondary' : 'outline'"
            :aria-pressed="missingImage"
            @click="missingImage = !missingImage"
          >
            {{ t('catalogUi.missingImage') }}
          </Button>
        </div>
      </div>
    </header>

    <Dialog v-model:open="filtersOpen" :title="t('catalogUi.filters')" class="self-end sm:self-auto">
      <div class="space-y-3">
        <label class="block space-y-1 text-sm font-medium">
          <span>{{ t('customer.catalog.classification') }}</span>
          <Select
            v-model="categoryFilter"
            :aria-label="t('customer.catalog.classification')"
            class="w-full"
            :options="categoryOptions"
            :disabled="awaitingCatalog"
          />
        </label>
        <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input v-model="onlyWithStock" type="checkbox" class="h-5 w-5 accent-primary" />
          {{ t('admin.productsAll.onlyWithStock') }}
        </label>
        <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input v-model="missingImage" type="checkbox" class="h-5 w-5 accent-primary" />
          {{ t('catalogUi.missingImage') }}
        </label>
        <label v-if="editable" class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input v-model="incomplete" type="checkbox" class="size-5 accent-primary" />
          {{ fw('quality') }} · {{ awaitingCatalog ? t('common.loading') : items.filter(missing).length }}
        </label>
      </div>
      <template #footer>
        <Button class="min-h-11 w-full" @click="filtersOpen = false">{{ t('catalogUi.done') }}</Button>
      </template>
    </Dialog>

    <!-- 错误条 -->
    <div
      v-if="error"
      role="alert"
      class="text-sm text-destructive bg-destructive/5 border border-destructive/30 rounded-md px-3 py-2"
    >
      {{ error }}
      <span v-if="pullEnabled" class="block mt-1 text-muted-foreground">{{ t('catalogUi.pullRefresh.pull') }}</span>
    </div>
    <div
      v-if="uploadErr"
      class="text-sm text-destructive bg-destructive/5 border border-destructive/30 rounded-md px-3 py-2"
    >
      {{ uploadErr }}
    </div>

    <!-- 上传 input（隐藏） -->
    <input
      ref="fileInput"
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif"
      class="hidden"
      @change="onFileSelected"
    />

    <!-- 加载中 -->
    <div
      v-if="layout === 'gallery' && (showSkeleton || pagedProducts.length > 0)"
      :aria-busy="showSkeleton"
      class="tile-grid grid grid-cols-2 gap-3 sm:grid-cols-3"
    >
      <template v-if="showSkeleton">
        <ProductCardSkeleton v-for="i in 8" :key="i" />
      </template>
      <template v-else>
        <CatalogProductCard
          v-for="p in pagedProducts"
          :key="p.product_id"
          :p="p"
          :available-boxes="p.total_boxes_level1 + p.total_boxes_level2"
          @open="detailId = p.product_id"
        />
      </template>
    </div>

    <div
      v-else-if="showSkeleton || pagedProducts.length > 0"
      :aria-busy="showSkeleton"
      class="overflow-hidden rounded-xl border bg-card"
    >
      <div aria-hidden="true" class="catalog-list-row border-b bg-muted/50 text-xs font-medium text-muted-foreground">
        <div class="catalog-list-cells px-2.5 py-2 lg:px-3">
          <span class="truncate">{{ t('nav.allProducts') }}</span>
          <span class="text-right leading-tight">{{ t('catalogUi.firstStock') }}</span>
          <span class="text-right leading-tight">{{ t('catalogUi.secondStock') }}</span>
          <span></span>
        </div>
        <span class="hidden self-center pr-3 text-right lg:block">{{ t('catalogUi.imageStatus') }}</span>
      </div>
      <ul v-loading-surface v-if="showSkeleton" class="divide-y" aria-hidden="true">
        <li v-for="i in 8" :key="i" class="catalog-list-row">
          <div class="catalog-list-cells px-2.5 py-2 lg:px-3">
            <div class="flex min-w-0 items-center gap-2 lg:gap-3">
              <Skeleton class="h-10 w-10 shrink-0 lg:h-11 lg:w-11" />
              <div class="min-w-0 flex-1 space-y-1.5">
                <Skeleton class="h-3 w-24 max-w-full" />
                <Skeleton class="h-2.5 w-10 max-w-full" />
              </div>
            </div>
            <Skeleton class="h-3 w-7 justify-self-end" />
            <Skeleton class="h-3 w-6 justify-self-end" />
            <Skeleton class="h-2.5 w-2 justify-self-center" />
          </div>
          <Skeleton class="mr-3 hidden h-3 w-12 self-center justify-self-end lg:block" />
        </li>
      </ul>
      <ul v-else class="divide-y">
        <li
          v-for="product in pagedProducts"
          :key="product.product_id"
          class="catalog-list-row transition-colors hover:bg-muted/30 focus-within:bg-muted/30"
        >
          <button
            type="button"
            class="catalog-list-cells w-full min-w-0 px-2.5 py-2 text-left focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary lg:px-3"
            @click="detailId = product.product_id"
          >
            <span class="flex min-w-0 items-center gap-2 lg:gap-3">
              <ProductThumbnail
                :url="product.image_url || product.image_urls?.[0] || null"
                class="size-10 lg:size-11"
              />
              <span class="min-w-0">
                <span class="block break-words font-mono text-sm font-semibold leading-tight">{{ product.model }}</span>
                <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ product.category }}</span>
              </span>
            </span>
            <span
              class="text-right text-xs tabular-nums lg:text-sm"
              :class="product.total_boxes_level1 ? 'font-semibold' : 'text-muted-foreground'"
            >
              <span class="sr-only">{{ t('catalogUi.firstStock') }}</span>
              {{ product.total_boxes_level1.toLocaleString(numberLocale) }}
            </span>
            <span
              class="text-right text-xs tabular-nums lg:text-sm"
              :class="product.total_boxes_level2 ? 'font-semibold' : 'text-muted-foreground'"
            >
              <span class="sr-only">{{ t('catalogUi.secondStock') }}</span>
              {{ product.total_boxes_level2.toLocaleString(numberLocale) }}
            </span>
            <ChevronRight aria-hidden="true" class="h-3.5 w-3.5 text-muted-foreground" />
          </button>
          <div class="hidden min-w-0 items-center justify-end pr-3 text-xs lg:flex">
            <span v-if="statusFor(product.product_id)?.status === 'uploading'">
              {{ t('admin.products.image.uploading') }}
            </span>
            <span v-else-if="statusFor(product.product_id)?.status === 'error'" class="text-destructive">
              {{ t('admin.products.image.fail') }}
            </span>
            <span v-else-if="product.image_url" class="text-muted-foreground">
              {{ t('admin.productsAll.withImage') }}
            </span>
            <Button
              v-else-if="editable && !awaitingCatalog"
              size="sm"
              variant="ghost"
              @click="onPickImage(product.product_id)"
            >
              {{ t('catalogUi.upload') }}
            </Button>
          </div>
        </li>
      </ul>
    </div>

    <!-- 空 -->
    <Card v-else-if="!error">
      <CardContent class="py-10 text-center text-sm text-muted-foreground">
        <Database class="h-8 w-8 mx-auto mb-2 opacity-40" />
        {{ t('interfaceText.noProducts') }}
      </CardContent>
    </Card>

    <Dialog
      :open="Boolean(detail)"
      :title="detail?.model"
      class="self-end sm:self-auto"
      @update:open="!$event && (detailId = null)"
    >
      <RouterLink
        v-if="detail && allows(appUser, 'catalog')"
        class="block text-primary text-sm py-2"
        :to="{ path: '/catalog', query: { product: detail.product_id } }"
      >
        {{ t('nav.catalog') }} · {{ detail.model }} ›
      </RouterLink>
      <template v-if="detail && needsDetails(detail)">
        <div v-if="detailFailed" role="alert" class="flex items-center justify-between gap-2 text-sm">
          {{ t('catalogUi.loadFailed') }}
          <Button variant="outline" @click="detailAttempt++">{{ t('productMedia.retry') }}</Button>
        </div>
        <DataLoading v-else />
      </template>
      <ProductCard
        v-else-if="detail"
        :editable="editable && !awaitingCatalog"
        :product="detail"
        :upload-state="statusFor(detail.product_id)"
        @pick="onPickImage(detail.product_id)"
        @retry="(file: File) => onRetry(detail!.product_id, file)"
        @clear-upload="onClearUpload(detail.product_id)"
        @remove="onRemove(detail.product_id)"
      />
    </Dialog>

    <ProductPagination v-model:page="page" :total="filtered.length" :page-size="pageSize" />

    <!-- 批量导入 dialog -->
    <BulkImportDialog
      v-if="editable"
      v-model:open="bulkDialogOpen"
      :model-to-product-id="modelToProductId"
      :existing-image-product-ids="existingImageProductIds"
      @done="onBulkDone"
    />
  </div>
</template>

<style scoped>
.collection {
  container-type: inline-size;
}
@container (min-width: 36rem) {
  .catalog-tools {
    grid-template-columns: auto minmax(0, 1fr);
  }
}

.catalog-list-cells {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(2, clamp(3rem, 15vw, 3.75rem)) 0.875rem;
  align-items: center;
  gap: 0.5rem;
}

@media (max-width: 767px) {
  .catalog-list-cells {
    /* Keep the stock column clear of the edge-mounted chat button. */
    padding-inline-end: 1.125rem;
  }
}
@media (min-width: 1024px) {
  .catalog-list-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 9rem;
  }

  .catalog-list-cells {
    grid-template-columns: minmax(0, 1fr) repeat(2, 7rem) 0.875rem;
    gap: 0.75rem;
  }
}
</style>

import { fits } from '@/components/finder/tools'
import { computed, ref, shallowRef, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { defaultStockFilter, matchesCatalogStock, type CatalogStockFilter } from '@/lib/catalogStockFilter'
import { supabase } from '@/lib/supabase'
import { loadTestProducts } from '@/lib/testCatalog'

// 旧角色还需按关联库存组筛选。正常客户与管理员由数据库视图控制可见范围。
async function allowedProductIds() {
  const { data, error } = await supabase.from('customer_group_mappings').select('customer_group').eq('is_active', true)
  if (error) throw error
  const groups: { customer_group: string }[] = data ?? []
  const names = groups.map((group) => group.customer_group)
  const ids = new Set<string>()
  if (!names.length) return ids
  let cursor = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const { data, error } = await supabase
      .from('products')
      .select('id')
      .in('stock_group', names)
      .gt('id', cursor)
      .order('id')
      .limit(500)
    if (error) throw error
    const page: { id: string }[] = data ?? []
    if (!page.length) return ids
    for (const product of page) ids.add(product.id)
    cursor = page[page.length - 1].id
  }
}

export function availableBoxes(product: ProductWithColors) {
  return product.total_boxes_level1 + product.total_boxes_level2
}

export type CatalogRow = ProductWithColors & { color_codes?: string[] }

function summarizeCategories(products: CatalogRow[]) {
  type Category = { cat: string; models: number; boxes: number; colors: number; cover: string | null }
  const categories = new Map<string, Category>()
  for (const product of products) {
    const cat = product.category
    let summary = categories.get(cat)
    if (!summary) {
      summary = { cat, models: 0, boxes: 0, colors: 0, cover: null }
      categories.set(cat, summary)
    }
    if (!summary.cover && product.image_url) summary.cover = product.image_url
    summary.models++
    summary.boxes += availableBoxes(product)
    summary.colors += product.color_codes?.length ?? product.colors?.length ?? 0
  }
  return [...categories.values()].sort((a, b) => a.cat.localeCompare(b.cat))
}

export function useCatalogInventory() {
  const { isAdmin, role } = useAuth()
  const { fetchAllWithColors, fetchCatalogSummary, fetchCatalogDetails, fetchFinderPage } = useProducts()
  const products = shallowRef<CatalogRow[]>([])
  const finderPage = shallowRef<ProductWithColors[]>([])
  const details = shallowRef(new Map<string, ProductWithColors>())
  const productsById = computed(
    () =>
      new Map<string, CatalogRow>(
        (finderPage.value.length ? finderPage.value : products.value).map((p) => [
          p.product_id,
          details.value.get(p.product_id) ?? p,
        ]),
      ),
  )
  const selectedCategory = ref<string>()
  const selectedProductId = ref<string>()
  const selectedModel = computed(() =>
    selectedProductId.value ? productsById.value.get(selectedProductId.value) : undefined,
  )
  const detailError = ref(false)
  const needsDetail = computed(() => !!selectedModel.value && 'color_codes' in selectedModel.value)
  let generation = 0
  async function loadDetails(ids: string[]) {
    const version = generation
    const missing = [...new Set(ids)].filter((id) => {
      const row = productsById.value.get(id)
      return row && 'color_codes' in row
    })
    if (!missing.length) return
    const rows = await fetchCatalogDetails(missing)
    if (version !== generation) return
    const next = new Map(details.value)
    for (const row of rows) next.set(row.product_id, row)
    details.value = next
    if (missing.some((id) => !next.has(id))) throw new Error('Product no longer available')
  }
  async function loadSelection() {
    detailError.value = false
    const id = selectedProductId.value
    const version = generation
    if (!id) return
    try {
      await loadDetails([id])
    } catch {
      if (version === generation && id === selectedProductId.value) detailError.value = true
    }
  }
  watch([selectedProductId, products], loadSelection)

  async function loadProducts() {
    let rows: CatalogRow[]
    if (role.value === 'test_customer') {
      rows = await loadTestProducts()
    } else if (isAdmin.value || role.value === 'guest' || role.value === 'customer' || role.value === 'fin_customer') {
      rows = await fetchCatalogSummary()
    } else {
      const allowed = await allowedProductIds()
      rows = allowed.size ? (await fetchAllWithColors()).filter((p) => allowed.has(p.product_id)) : []
    }
    if (products.value === rows) return
    // Replace an open model and its shades together. Showing a loading skeleton
    // between the two reads would unmount the quantity and pallet drafts.
    const next = new Map<string, ProductWithColors>()
    const id = selectedProductId.value
    const selected = id && rows.find((p) => p.product_id === id)
    if (id && selected && 'color_codes' in selected) {
      const opened = finderPage.value.find((row) => row.product_id === id)
      if (
        opened &&
        opened.total_boxes_level1 === selected.total_boxes_level1 &&
        opened.total_boxes_level2 === selected.total_boxes_level2
      )
        next.set(id, opened)
      else if (opened || details.value.has(id)) {
        const [model] = await fetchCatalogDetails([id])
        if (!model) throw new Error('Product no longer available')
        next.set(id, model)
      }
    }
    generation++
    details.value = next
    products.value = rows
  }

  const search = ref('')
  const query = computed(() => search.value.trim().toLowerCase())
  const stockFilter = ref(defaultStockFilter())
  const filtered = computed(() =>
    products.value.filter((p) => matchesCatalogStock(availableBoxes(p), stockFilter.value)),
  )
  const categoriesWithCount = computed(() => summarizeCategories(filtered.value))
  const mobileSelection = ref<string>()
  const mobileCategory = computed(
    () => categoriesWithCount.value.find(({ cat }) => cat === mobileSelection.value) ?? categoriesWithCount.value[0],
  )
  function matchesQuery(p: CatalogRow, q: string) {
    return (
      fits(p, q) ||
      (p.remark ?? '').toLowerCase().includes(q) ||
      p.color_codes?.some((code) => code.toLowerCase().includes(q)) ||
      p.colors?.some((color) => color.color_code.toLowerCase().includes(q))
    )
  }
  function previewCount(filter: CatalogStockFilter) {
    // The category overview counts every visible category, including on mobile.
    const q = query.value
    return products.value.filter(
      (p) =>
        matchesCatalogStock(availableBoxes(p), filter) &&
        (q ? matchesQuery(p, q) : !selectedCategory.value || p.category === selectedCategory.value),
    ).length
  }
  const matchingModels = computed(() => {
    const q = query.value
    return filtered.value
      .filter((p) => (q ? matchesQuery(p, q) : p.category === (selectedCategory.value ?? mobileCategory.value?.cat)))
      .sort(
        (a, b) =>
          Number(b.model.toLowerCase() === q) - Number(a.model.toLowerCase() === q) || a.model.localeCompare(b.model),
      )
  })
  const relatedModels = computed(() => {
    const current = selectedModel.value
    if (!current?.category) return []
    return filtered.value
      .filter(
        (p) =>
          p.category === current.category &&
          p.product_id !== current.product_id &&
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
    [selectedCategory, mobileSelection, query, stockFilter],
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

  return {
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
    categoriesWithCount,
    mobileSelection,
    mobileCategory,
    matchingModels,
    previewCount,
    relatedModels,
    modelPage,
    modelPageSize,
    pagedModels,
  }
}

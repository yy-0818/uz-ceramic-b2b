import { computed, ref, shallowRef, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { defaultStockFilter, matchesCatalogStock } from '@/lib/catalogStockFilter'
import { supabase } from '@/lib/supabase'
import { testProducts } from '@/lib/testCatalog'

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

function summarizeCategories(products: ProductWithColors[]) {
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
    summary.colors += product.colors?.length ?? 0
  }
  return [...categories.values()].sort((a, b) => a.cat.localeCompare(b.cat))
}

export function useCatalogInventory() {
  const { isAdmin, role } = useAuth()
  const { fetchAllWithColors } = useProducts()
  // 一次刷新替换整个快照，路由和购物车共享可见型号索引，不受搜索和库存筛选影响。
  const products = shallowRef<ProductWithColors[]>([])
  const productsById = computed(() => new Map(products.value.map((product) => [product.product_id, product])))
  const partial = ref(false)
  async function loadProducts() {
    if (role.value === 'test_customer') {
      products.value = testProducts
    } else if (isAdmin.value || role.value === 'customer' || role.value === 'fin_customer') {
      // Only preview the first visit. Retain complete snapshots on refresh.
      const preview = (rows: ProductWithColors[]) => {
        partial.value = true
        products.value = rows
      }
      try {
        products.value = await fetchAllWithColors(false, products.value.length ? undefined : preview)
      } catch (error) {
        if (partial.value) products.value = []
        throw error
      } finally {
        partial.value = false
      }
    } else {
      const allowed = await allowedProductIds()
      products.value = allowed.size ? (await fetchAllWithColors()).filter((p) => allowed.has(p.product_id)) : []
    }
  }

  const selectedCategory = ref<string>()
  const selectedProductId = ref<string>()
  const selectedModel = computed(() =>
    selectedProductId.value ? productsById.value.get(selectedProductId.value) : undefined,
  )
  const search = ref('')
  const query = computed(() => search.value.trim().toLowerCase())
  const stockFilter = ref(defaultStockFilter())
  const filtered = computed(() =>
    products.value.filter((p) => matchesCatalogStock(availableBoxes(p), stockFilter.value)),
  )
  const categoriesWithCount = computed(() => summarizeCategories(filtered.value))
  const matchingModels = computed(() => {
    const q = query.value
    return filtered.value
      .filter((p) =>
        q
          ? p.model.toLowerCase().includes(q) ||
            (p.remark ?? '').toLowerCase().includes(q) ||
            p.colors?.some((color) => color.color_code.toLowerCase().includes(q))
          : p.category === selectedCategory.value,
      )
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

  return {
    isAdmin,
    role,
    loadProducts,
    partial,
    products,
    productsById,
    selectedProductId,
    selectedModel,
    selectedCategory,
    search,
    query,
    stockFilter,
    categoriesWithCount,
    matchingModels,
    relatedModels,
    modelPage,
    modelPageSize,
    pagedModels,
  }
}

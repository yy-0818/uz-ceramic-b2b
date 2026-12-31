import { finderMark } from '@/lib/finderTiming'
import { pageRead, invalidatePages } from '@/lib/pageCache'
/**
 * useProducts —— products + stock_colors 联动管理
 *
 * 状态提升到模块单例：
 *   - 同一页面多次进入 / 页面间共享时，数据只从 Supabase 拉取一次，
 *     后续直接使用缓存，避免重复骨架屏闪烁。
 *   - fetched 标记记录"是否已从后端拉取过"；骨架屏只在 !fetched 时显示。
 */
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import type { Product, ProductWithColors } from '@/types/product'

export type { Product, ProductColor, ProductWithColors } from '@/types/product'

// Module-level singleton state — shared across all useProducts() calls
const items = ref<Product[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
/** True after first successful fetch; used to suppress skeleton on revisit */
const fetched = ref(false)
let requestRevision = 0

export type CategoryPreview = { cat: string; models: number; boxes: number; colors: number; cover: string | null }
let preview: { rows: CategoryPreview[]; until: number } | undefined
export function seedPreview(rows: CategoryPreview[]) {
  preview = { rows, until: Date.now() + 15000 }
}
export function takePreview() {
  const current = preview
  preview = undefined
  return current && current.until > Date.now() ? current.rows.sort((a, b) => a.cat.localeCompare(b.cat)) : []
}

/** 清除所有缓存（切换账号时调用） */
export function resetProducts() {
  invalidatePages('inventory', 'surfaces')
  preview = undefined
  requestRevision++
  items.value = []
  loading.value = false
  error.value = null
  fetched.value = false
}

function decodeCatalog(rows: unknown[][]) {
  return rows.map(
    ([
      product_id,
      model,
      category,
      image_url,
      remark,
      conversion_rate,
      conversion_rate_level2,
      display_order,
      total_boxes_level1,
      total_boxes_level2,
      codes,
      reserved_boxes = 0,
    ]) =>
      ({
        product_id,
        model,
        category,
        image_url,
        remark,
        conversion_rate,
        conversion_rate_level2,
        display_order,
        total_boxes_level1,
        total_boxes_level2,
        reserved_boxes,
        color_codes: Array.isArray(codes) ? codes : [],
        colors: [],
      }) as ProductWithColors & { color_codes: string[] },
  )
}

export function seedCatalog(rows: unknown[][]) {
  const models = decodeCatalog(rows)
  return pageRead('inventory:summary', 60000, async () => models, true)
}

export function useProducts() {
  const fetchAll = async () => {
    const revision = ++requestRevision
    loading.value = true
    error.value = null
    const { data, error: e } = await supabase
      .from('products')
      .select('*')
      .order('category', { ascending: true })
      .order('model', { ascending: true })
    if (revision !== requestRevision) return []
    if (e) {
      error.value = e.message
      loading.value = false
      return []
    }
    items.value = (data ?? []) as Product[]
    loading.value = false
    fetched.value = true
    return items.value
  }

  /** 按商品 ID 游标分页读取商品及其色号库存。 */
  const fetchAllWithColors = (
    force = false,
    preview?: (rows: ProductWithColors[]) => void,
  ): Promise<ProductWithColors[]> =>
    pageRead(
      'inventory:colors',
      60000,
      async () => {
        const products: ProductWithColors[] = []
        const revision = requestRevision
        let pageSize = preview ? 48 : 500
        let cursor = '00000000-0000-0000-0000-000000000000'
        while (true) {
          const { data, error: e } = await supabase
            .from('v_products_with_colors')
            .select('*')
            .gt('product_id', cursor)
            .order('product_id')
            .limit(pageSize)
          if (e) throw e
          if (revision !== requestRevision) throw new Error('Inventory session changed')
          const page = (data ?? []) as unknown as ProductWithColors[]
          if (!page.length) return products
          products.push(...page)
          if (page.length < pageSize) return products
          if (products.length === page.length) preview?.(page)
          pageSize = 500
          cursor = page[page.length - 1].product_id
        }
      },
      force,
    )

  // A short, independently cancellable read for the first screen only. Use
  // the same caller-scoped view as product details, never the shared cache.
  const fetchFinderPage = async (signal: AbortSignal) => {
    const revision = requestRevision
    const { data, error } = await supabase
      .from('v_products_with_colors')
      .select('*')
      .order('model')
      .order('product_id')
      .limit(24)
      .abortSignal(signal)
    if (signal.aborted || revision !== requestRevision || error || !data) return []
    finderMark('page.decoded')
    return data as unknown as ProductWithColors[]
  }

  const fetchCatalogSummary = (force = false, preview?: (rows: ProductWithColors[]) => void) =>
    pageRead(
      'inventory:summary',
      60000,
      async () => {
        const revision = requestRevision
        const compact = await (supabase as any).rpc('catalog_compact')
        if (revision !== requestRevision) throw new Error('Inventory session changed')
        if (Array.isArray(compact.data)) {
          finderMark('catalog_compact.decoded')
          return decodeCatalog(compact.data)
        }
        if (compact.error && compact.error.code !== 'PGRST202') throw compact.error
        const { data: result, error } = await supabase.rpc('catalog_summary')
        const data = result as { models: unknown[] } | null
        if (revision !== requestRevision) throw new Error('Inventory session changed')
        if (error && error.code !== 'PGRST202') throw error
        // Support a rolling release against installations without the new RPC.
        if (!Array.isArray(data?.models)) return fetchAllWithColors(force, preview)
        return (data.models as (Omit<ProductWithColors, 'colors'> & { color_codes: string[] | null })[]).map(
          (row) =>
            ({ ...row, color_codes: row.color_codes ?? [], colors: [] }) as ProductWithColors & {
              color_codes: string[]
            },
        )
      },
      force,
    )

  const fetchCatalogDetails = async (ids: string[], concurrency: 1 | 2 = 1) => {
    const revision = requestRevision
    const rows: ProductWithColors[] = []
    const read = (offset: number) =>
      supabase
        .from('v_products_with_colors')
        .select('*')
        .in('product_id', ids.slice(offset, offset + 80))
    for (let offset = 0; offset < ids.length; offset += 80 * concurrency) {
      // Only the workspace's manual bookmark refresh opts into two independent pages.
      const pages = [read(offset)]
      if (concurrency === 2 && offset + 80 < ids.length) pages.push(read(offset + 80))
      const results = await Promise.allSettled(pages)
      if (revision !== requestRevision) throw new Error('Inventory session changed')
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason
        if (result.value.error) throw result.value.error
        rows.push(...((result.value.data ?? []) as unknown as ProductWithColors[]))
      }
    }
    return rows
  }

  const fetchCheckoutProducts = async (productIds: string[]) => {
    const ids = [...new Set(productIds)]
    const products: Pick<ProductWithColors, 'product_id' | 'colors' | 'image_url'>[] = []
    for (let offset = 0; offset < ids.length; offset += 100) {
      const { data, error } = await supabase
        .from('v_products_with_colors')
        .select('product_id, colors, image_url')
        .in('product_id', ids.slice(offset, offset + 100))
      if (error) throw new Error(error.message)
      products.push(...((data ?? []) as typeof products))
    }
    return products
  }

  return {
    items,
    loading,
    error,
    fetched,
    fetchAll,
    fetchAllWithColors,
    fetchCatalogSummary,
    fetchFinderPage,
    fetchCatalogDetails,
    fetchCheckoutProducts,
    $reset: resetProducts,
  }
}

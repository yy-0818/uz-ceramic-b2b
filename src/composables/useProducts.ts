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

/** 清除所有缓存（切换账号时调用） */
export function resetProducts() {
  invalidatePages('inventory', 'surfaces')
  requestRevision++
  items.value = []
  loading.value = false
  error.value = null
  fetched.value = false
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
    fetchCheckoutProducts,
    $reset: resetProducts,
  }
}

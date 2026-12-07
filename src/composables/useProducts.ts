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

export interface Product {
  id: string
  model: string
  category: string
  conversion_rate: number
  remark: string | null
  image_urls?: string[]
  image_url: string | null
  display_order: number
  /** 流水账商品库存组 */
  stock_group: string | null
}

export interface ProductColor {
  id: string
  product_id: string
  color_code: string
  stock_level: 1 | 2
  boxes: number
}

/** 商品页用的扁平视图：product + 所有色号 */
export interface ProductWithColors {
  product_id: string
  model: string
  category: string
  conversion_rate: number
  remark: string | null
  image_urls?: string[]
  image_url: string | null
  display_order: number
  conversion_rate_level2?: number | null
  total_boxes_level1: number
  total_boxes_level2: number
  colors: Array<{ color_code: string; stock_level: number; boxes: number }>
}

// Module-level singleton state — shared across all useProducts() calls
const items = ref<Product[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
/** True after first successful fetch; used to suppress skeleton on revisit */
const fetched = ref(false)
let requestRevision = 0

/** 清除所有缓存（切换账号时调用） */
export function resetProducts() {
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

  /** 商品页用：拉取所有商品 + 色号（一次性 view 查询） */
  const fetchAllWithColors = async (): Promise<ProductWithColors[]> => {
    const products: ProductWithColors[] = []
    const pageSize = 500
    let cursor = '00000000-0000-0000-0000-000000000000'
    while (true) {
      const { data, error: e } = await supabase
        .from('v_products_with_colors')
        .select('*')
        .gt('product_id', cursor)
        .order('product_id')
        .limit(pageSize)
      if (e) throw e
      const page = (data ?? []) as unknown as ProductWithColors[]
      if (!page.length) return products
      products.push(...page)
      if (page.length < pageSize) return products
      cursor = page[page.length - 1].product_id
    }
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
    fetchCheckoutProducts,
    $reset: resetProducts,
  }
}

import type { Database } from './database'

type Tables = Database['public']['Tables']
type ProductRow = Tables['products']['Row']
type ColorRow = Tables['stock_colors']['Row']

export interface Product extends Omit<ProductRow, 'created_at' | 'updated_at'> {
  stock_group: string | null
}

export interface ProductColor extends Omit<ColorRow, 'created_at' | 'updated_at'> {
  stock_level: 1 | 2
}

/** v_products_with_colors 将商品 id 映射为 product_id，并内嵌色号库存。 */
export interface ProductWithColors extends Omit<Product, 'id' | 'stock_group'> {
  product_id: ProductRow['id']
  conversion_rate_level2?: number | null
  reserved_boxes?: number
  total_boxes_level1: number
  total_boxes_level2: number
  colors: (Pick<ColorRow, 'color_code' | 'stock_level' | 'boxes'> & {
    reserved_boxes?: number
    boxes_per_pallet?: number | null
  })[]
}

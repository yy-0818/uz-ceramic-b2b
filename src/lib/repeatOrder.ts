import type { CartItem } from '@/composables/useCart'
import type { OrderItemRow } from '@/composables/useOrders'
import type { ProductWithColors } from '@/types/product'

type Source = Pick<OrderItemRow, 'product_id' | 'color_code' | 'stock_level' | 'boxes' | 'product'>
type Stock = Pick<ProductWithColors, 'product_id' | 'model' | 'conversion_rate' | 'conversion_rate_level2' | 'colors'>

export function repeatPlan(items: Source[], products: Stock[], cart: CartItem[]) {
  const key = (item: Pick<Source, 'product_id' | 'color_code' | 'stock_level'>) =>
    JSON.stringify([item.product_id, item.stock_level, item.color_code ?? ''])
  const catalog = new Map(products.map((p) => [p.product_id, p]))
  const current = new Map(cart.map((item) => [key(item), item.boxes]))
  const grouped = new Map<string, Source>()
  for (const item of items) {
    const id = key(item)
    grouped.set(id, { ...item, boxes: Number(item.boxes) + (grouped.get(id)?.boxes ?? 0) })
  }
  return Array.from(grouped, ([id, item]) => {
    const product = catalog.get(item.product_id)
    const color = item.color_code ?? ''
    const level = item.stock_level
    const stock = product?.colors?.find((c) => c.stock_level === level && c.color_code === color)
    const rate = Number(
      level === 2 ? (product?.conversion_rate_level2 ?? product?.conversion_rate) : product?.conversion_rate,
    )
    const existing = current.get(id) ?? 0
    const available = Math.max(0, (stock?.boxes ?? 0) - existing)
    const line: CartItem | null =
      product &&
      stock &&
      (level === 1 || level === 2) &&
      Number.isFinite(rate) &&
      rate > 0 &&
      Number.isSafeInteger(item.boxes) &&
      item.boxes > 0 &&
      available >= item.boxes
        ? {
            product_id: item.product_id,
            model: product.model,
            stock_level: level,
            color_code: color,
            conversion_rate: rate,
            boxes: item.boxes,
          }
        : null
    return {
      id,
      model: product?.model ?? item.product?.model ?? '—',
      color,
      level,
      requested: item.boxes,
      available,
      existing,
      line,
    }
  })
}

import { computed, onMounted, ref, type Ref } from 'vue'
import type { CartItem, useCart } from '@/composables/useCart'
import { useProducts } from '@/composables/useProducts'
import { loadTestProducts } from '@/lib/testCatalog'

export function useCheckoutStock(cart: ReturnType<typeof useCart>, isTestOrder: Readonly<Ref<boolean>>) {
  const products = useProducts()
  const productImageMap = ref(new Map<string, string | null>())
  const checkingStock = ref(false)
  const stockCheckFailed = ref(false)
  const stockByLine = ref<Map<string, number>>()
  const stockIssues = computed(() => {
    const issues = new Map<string, number>()
    if (!stockByLine.value) return issues
    for (const item of cart.items.value) {
      const key = cart.keyOf(item)
      const available = stockByLine.value.get(key) ?? 0
      if (item.boxes > available) issues.set(key, available)
    }
    return issues
  })

  const checkStock = async () => {
    checkingStock.value = true
    stockCheckFailed.value = false
    try {
      const rows = isTestOrder.value
        ? await loadTestProducts()
        : await products.fetchCheckoutProducts(cart.items.value.map((item) => item.product_id))
      const latest = new Map<string, number>()
      for (const row of rows) {
        for (const color of row.colors ?? []) {
          if (color.stock_level !== 1 && color.stock_level !== 2) continue
          const key = cart.keyOf({
            product_id: row.product_id,
            color_code: color.color_code,
            stock_level: color.stock_level,
          })
          latest.set(key, Math.max(0, color.boxes))
        }
      }
      productImageMap.value = new Map(rows.map((row) => [row.product_id, row.image_url]))
      stockByLine.value = latest
      return stockIssues.value.size === 0
    } catch {
      stockCheckFailed.value = true
      return false
    } finally {
      checkingStock.value = false
    }
  }

  const acceptStock = (item: CartItem) => {
    const available = stockIssues.value.get(cart.keyOf(item))
    if (available === undefined) return
    if (available === 0) cart.remove(item.product_id, item.color_code, item.stock_level)
    else cart.setQty(item.product_id, item.model, item.conversion_rate, available, item.color_code, item.stock_level)
  }

  onMounted(() => {
    if (cart.items.value.length) void checkStock()
  })

  return { productImageMap, checkingStock, stockCheckFailed, stockIssues, checkStock, acceptStock }
}

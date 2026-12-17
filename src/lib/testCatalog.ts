import { accountRpc } from '@/lib/accountRpc'
import type { ProductWithColors } from '@/types/product'

export const TEST_PARENT_ID = 'test-customer'
export const TEST_SUB_ACCOUNT_IDS = ['test-pickup-main', 'test-pickup-branch'] as const

export const testProducts: ProductWithColors[] = [
  {
    product_id: 'test-tile-01',
    model: 'DEMO-1201',
    category: '60 × 120',
    conversion_rate: 1.44,
    remark: null,
    image_url: null,
    display_order: 1,
    total_boxes_level1: 40,
    total_boxes_level2: 12,
    colors: [
      { color_code: 'D1', stock_level: 1, boxes: 24 },
      { color_code: 'D2', stock_level: 1, boxes: 16 },
      { color_code: 'D1', stock_level: 2, boxes: 12 },
    ],
  },
  {
    product_id: 'test-tile-02',
    model: 'DEMO-0601',
    category: '60 × 60',
    conversion_rate: 1.44,
    remark: null,
    image_url: null,
    display_order: 2,
    total_boxes_level1: 32,
    total_boxes_level2: 0,
    colors: [{ color_code: 'A1', stock_level: 1, boxes: 32 }],
  },
]

export async function loadTestProducts() {
  const data = await accountRpc('test_stock_catalog', {})
  return data.demo ? testProducts : data.models
}

import { demoProducts } from '../../supabase/functions/tileport-ai-chat/demo'
import { accountRpc } from '@/lib/accountRpc'
import type { ProductWithColors } from '@/types/product'

export const TEST_PARENT_ID = 'test-customer'
export const TEST_SUB_ACCOUNT_IDS = ['test-pickup-main', 'test-pickup-branch'] as const

export const testProducts: ProductWithColors[] = demoProducts
export async function loadTestProducts() {
  const data = await accountRpc('test_stock_catalog', {})
  return data.demo ? testProducts : data.models
}

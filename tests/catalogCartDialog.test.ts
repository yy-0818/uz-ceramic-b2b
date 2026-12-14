import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { useCart } from '@/composables/useCart'
import type { ProductWithColors } from '@/composables/useProducts'
import CatalogCartDialog from '@/views/customer/catalog/CatalogCartDialog.vue'

it('applies pending edits on close and limits identical shades separately by grade', async () => {
  const cart = useCart()
  const product: ProductWithColors = {
    product_id: 'tile',
    model: 'A12P001',
    category: '12P',
    conversion_rate: 1.44,
    image_url: null,
    remark: null,
    display_order: 1,
    total_boxes_level1: 24,
    total_boxes_level2: 12,
    colors: [
      { color_code: 'D1', stock_level: 1, boxes: 24 },
      { color_code: 'D1', stock_level: 2, boxes: 12 },
    ],
  }
  cart.setQty(product.product_id, product.model, product.conversion_rate, 2, 'D1', 1)
  cart.setQty(product.product_id, product.model, product.conversion_rate, 3, 'D1', 2)
  const wrapper = mount(CatalogCartDialog, {
    props: { open: true, products: new Map([[product.product_id, product]]) },
    global: { stubs: { Dialog: { template: '<div><slot /></div>' }, ProductImage: true } },
  })
  const [first, second] = wrapper.findAll('input')
  await first.setValue('20')
  await second.setValue('20')
  await wrapper.setProps({ open: false })
  expect(cart.qtyOfColor(product.product_id, 'D1', 1)).toBe(20)
  expect(cart.qtyOfColor(product.product_id, 'D1', 2)).toBe(12)
  wrapper.unmount()
  cart.clear()
})

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { useCart } from '@/composables/useCart'
import type { ProductWithColors } from '@/composables/useProducts'
import CatalogCartDialog from '@/views/customer/catalog/CatalogCartDialog.vue'

it('keeps short quantities across closing, restores blank edits and adjusts only the confirmed grade', async () => {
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
    global: { stubs: { Dialog: { template: '<div><slot /><slot name="footer" /></div>' }, ProductImage: true } },
  })
  const [first, second] = wrapper.findAll('input')
  await first.setValue('20')
  await second.setValue('20')
  await wrapper.setProps({ open: false })
  expect(cart.qtyOfColor(product.product_id, 'D1', 1)).toBe(20)
  expect(cart.qtyOfColor(product.product_id, 'D1', 2)).toBe(20)
  await wrapper.setProps({ open: true })
  expect(second.attributes('aria-invalid')).toBe('true')
  expect(wrapper.findAll('[role=alert]')).toHaveLength(1)
  for (const input of ['', '0', '-2', '2.5']) {
    await first.setValue(input)
    await first.trigger('blur')
    expect(first.element.value).toBe('20')
    expect(cart.qtyOfColor(product.product_id, 'D1', 1)).toBe(20)
  }
  await wrapper.get('li:nth-child(2) [role=alert] + button').trigger('click')
  expect(cart.qtyOfColor(product.product_id, 'D1', 2)).toBe(12)
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  await wrapper.setProps({ products: new Map() })
  expect(wrapper.findAll('[role=alert]')).toHaveLength(2)
  expect(wrapper.find('[role=alert] + button').exists()).toBe(false)
  await wrapper.findAll('button').at(-1)?.trigger('click')
  expect(wrapper.emitted('checkout')).toBeUndefined()
  expect(cart.totalBoxes()).toBe(32)
  wrapper.unmount()
  cart.clear()
})

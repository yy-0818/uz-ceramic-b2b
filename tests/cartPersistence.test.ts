import { expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

it('persists cart edits after the first consumer unmounts and across resets', async () => {
  vi.resetModules()
  vi.stubGlobal('localStorage', {
    values: new Map<string, string>(),
    getItem(key: string) {
      return this.values.get(key) ?? null
    },
    setItem(key: string, value: string) {
      this.values.set(key, value)
    },
    removeItem(key: string) {
      this.values.delete(key)
    },
    clear() {
      this.values.clear()
    },
  })
  localStorage.clear()
  const { useCart, resetCart, selectCart, cartRevision } = await import('@/composables/useCart')
  const wrapper = mount(
    defineComponent({
      setup() {
        useCart()
        return () => h('div')
      },
    }),
  )
  wrapper.unmount()
  const cart = useCart()
  cart.setQty('product', 'model', 1.44, 5, 'D1', 1)
  expect(JSON.parse(localStorage.getItem('cart:current')!)[0].boxes).toBe(5)
  resetCart()
  expect(localStorage.getItem('cart:current')).toBeNull()
  const next = useCart()
  next.setQty('other', 'other', 1, 2)
  expect(JSON.parse(localStorage.getItem('cart:current')!)).toHaveLength(1)
  expect(JSON.parse(localStorage.getItem('cart:current')!)[0].product_id).toBe('other')

  selectCart('member-a')
  cart.setQty('tile-a', 'A', 1.44, 3)
  const a = cartRevision()
  selectCart('member-b')
  expect(cart.totalBoxes()).toBe(0)
  cart.setQty('tile-b', 'B', 1.44, 8)
  expect(cartRevision()).not.toBe(a)
  selectCart('member-a')
  expect(cart.totalBoxes()).toBe(3)
  expect(cartRevision()).toBe(a)
})

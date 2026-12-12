import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import RouteContent from '@/components/ui/RouteContent.vue'
import ProductBrowsePage from '@/views/customer/ProductBrowsePage.vue'

const products = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@/composables/useProducts', () => ({ useProducts: () => ({ fetchAllWithColors: products.fetch }) }))
vi.mock('@/composables/useAuth', async () => {
  const { ref } = await import('vue')
  return { useAuth: () => ({ isAdmin: ref(true), role: ref('admin') }) }
})
vi.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) => [key, ...Object.values(values ?? {})].join(' '),
  }),
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const product = (boxes: number) => ({
  product_id: 'product',
  model: 'A12P001',
  category: '12P',
  conversion_rate: 1.44,
  total_boxes_level1: boxes,
  total_boxes_level2: 0,
  remark: '',
  image_url: null,
  colors: [{ color_code: 'D1', stock_level: 1, boxes }],
})

describe('cached catalog inventory', () => {
  it('refreshes the selected model on return, and recovers when that model is removed', async () => {
    products.fetch
      .mockResolvedValueOnce([product(40)])
      .mockResolvedValueOnce([product(7)])
      .mockResolvedValueOnce([])
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/catalog', component: ProductBrowsePage },
        { path: '/other', component: { template: '<div>other</div>' } },
      ],
    })
    await router.push('/catalog')
    const wrapper = mount(RouteContent, { global: { plugins: [router] } })
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((button) => button.text().includes('12P'))!
      .trigger('click')
    await wrapper.get('input').setValue('A12P')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'A12P001')!
      .trigger('click')
    expect(wrapper.get('h1').text()).toBe('A12P001')
    expect(wrapper.get('[role="combobox"][aria-label="orderingUi.color"]').text()).toBe('D1')
    expect(wrapper.get('#catalog-specification').text()).toContain('orderingUi.available 40')
    await router.push('/other')
    await router.push('/catalog')
    await flushPromises()
    expect(products.fetch).toHaveBeenCalledTimes(2)
    expect(wrapper.get('h1').text()).toBe('A12P001')
    expect(wrapper.get('[role="combobox"][aria-label="orderingUi.color"]').text()).toBe('D1')
    expect(wrapper.get('#catalog-specification').text()).toContain('orderingUi.available 7')
    await router.push('/other')
    await router.push('/catalog')
    await flushPromises()
    expect(wrapper.get('h1').text()).not.toBe('A12P001')
    expect(wrapper.find('#catalog-specification').exists()).toBe(false)
    expect(wrapper.text()).toContain('customer.catalog.emptyNoProducts')
    wrapper.unmount()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import RouteContent from '@/components/ui/RouteContent.vue'
import ProductBrowsePage from '@/views/customer/ProductBrowsePage.vue'

const products = vi.hoisted(() => ({ fetch: vi.fn(), preview: vi.fn<() => unknown[]>(() => []), details: vi.fn() }))
vi.mock('@/composables/useProducts', () => ({
  takePreview: products.preview,
  useProducts: () => ({
    fetchAllWithColors: products.fetch,
    fetchCatalogSummary: products.fetch,
    fetchCatalogDetails: products.details,
  }),
}))
vi.mock('@/composables/useAuth', async () => {
  const { ref } = await import('vue')
  return {
    catalogPainted: vi.fn(),
    useAuth: () => ({ isAdmin: ref(true), role: ref('admin'), appUser: ref({ role: 'admin' }) }),
  }
})
vi.mock('@/lib/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      ...actual.useI18n(),
      t: (key: string, values?: Record<string, unknown>) => [key, ...Object.values(values ?? {})].join(' '),
    }),
  }
})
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

async function mountCatalog(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/catalog', component: ProductBrowsePage },
      { path: '/other', component: { template: '<div>other</div>' } },
    ],
  })
  await router.push(path)
  const wrapper = mount(RouteContent, { global: { plugins: [router] } })
  await flushPromises()
  return { router, wrapper }
}

describe('cached catalog inventory', () => {
  it('opens a preview category while the complete catalog is pending', async () => {
    products.preview.mockReturnValueOnce([{ cat: '12P', models: 1, colors: 1, boxes: 10, cover: null }])
    let finish!: (rows: unknown[]) => void
    products.fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { wrapper } = await mountCatalog('/catalog')
    await wrapper.get('button.group').trigger('click')
    finish([product(10)])
    await flushPromises()
    expect(wrapper.text()).toContain('A12P001')
    wrapper.unmount()
    products.fetch.mockClear()
  })

  it('searches by color code without stock details and fetches only the opened model', async () => {
    const row = { ...product(10), colors: [], color_codes: ['D1'] }
    products.fetch.mockResolvedValueOnce([row])
    products.details.mockResolvedValueOnce([product(10)])
    const { wrapper } = await mountCatalog('/catalog')
    await wrapper.get('input[type=search]').setValue('D1')
    expect(wrapper.text()).toContain('A12P001')
    expect(products.details).not.toHaveBeenCalled()
    await wrapper.get('.tile-card').trigger('click')
    await flushPromises()
    expect(products.details).toHaveBeenCalledWith(['product'])
    expect(wrapper.get('#catalog-quantity').attributes('max')).toBe('10')
    wrapper.unmount()
  })

  it('retains the last inventory and draft after a failed refresh and applies new limits on retry', async () => {
    products.fetch
      .mockReset()
      .mockResolvedValueOnce([product(10)])
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce([product(2)])
    const { router, wrapper } = await mountCatalog('/catalog?product=product')
    await wrapper.get('#catalog-quantity').setValue('5')
    await router.push('/other')
    await router.push('/catalog')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('Unavailable')
    expect(wrapper.get('#catalog-quantity').attributes('max')).toBe('10')
    expect(wrapper.get<HTMLInputElement>('#catalog-quantity').element.value).toBe('5')

    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('#catalog-quantity').attributes('max')).toBe('2')
    expect(wrapper.get<HTMLInputElement>('#catalog-quantity').element.value).toBe('5')
    expect(wrapper.get('#catalog-specification button[type="submit"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('refreshes the selected model on return, and recovers when that model is removed', async () => {
    products.fetch
      .mockReset()
      .mockResolvedValueOnce([product(40)])
      .mockResolvedValueOnce([product(7)])
      .mockResolvedValueOnce([])
    const { router, wrapper } = await mountCatalog('/catalog?source=test')
    await wrapper
      .findAll('button')
      .find((button) => button.text().includes('12P'))!
      .trigger('click')
    await wrapper.get('input').setValue('A12P')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'A12P001')!
      .trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ source: 'test', product: 'product' })
    await wrapper.get('#catalog-quantity').setValue('3')
    expect(wrapper.get('h1').text()).toBe('A12P001')
    const selectedShade = () => wrapper.get('[role="combobox"][aria-label="orderingUi.color"]')
    expect(selectedShade().get('span').text()).toBe('D1')
    expect(selectedShade().text()).toContain('40 customer.catalog.box')
    expect(wrapper.get('#catalog-specification').text()).toContain('orderingUi.modelStock 40')
    await router.push('/other')
    await router.push('/catalog')
    await flushPromises()
    expect(products.fetch).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.query.product).toBe('product')
    expect(wrapper.get<HTMLInputElement>('#catalog-quantity').element.value).toBe('3')
    expect(wrapper.get('h1').text()).toBe('A12P001')
    expect(selectedShade().get('span').text()).toBe('D1')
    expect(selectedShade().text()).toContain('7 customer.catalog.box')
    expect(wrapper.get('#catalog-specification').text()).toContain('orderingUi.modelStock 7')
    await router.push('/other')
    await router.push('/catalog?product=product')
    await flushPromises()
    expect(router.currentRoute.value.query.product).toBeUndefined()
    expect(wrapper.get('h1').text()).not.toBe('A12P001')
    expect(wrapper.find('#catalog-specification').exists()).toBe(false)
    expect(wrapper.text()).toContain('customer.catalog.emptyNoProducts')
    wrapper.unmount()
  })

  it('never shows the previous model for a different link while refreshing inventory', async () => {
    const next = { ...product(12), product_id: 'next', model: 'A12P002' }
    let finish!: (rows: (typeof next)[]) => void
    const pending = new Promise<(typeof next)[]>((resolve) => {
      finish = resolve
    })
    products.fetch
      .mockReset()
      .mockResolvedValueOnce([product(40)])
      .mockReturnValueOnce(pending)
    const { router, wrapper } = await mountCatalog('/catalog?product=product')
    await wrapper.get('#catalog-quantity').setValue('4')
    await router.push('/other')
    await router.push('/catalog?product=next')
    await flushPromises()
    expect(wrapper.find('#catalog-specification').exists()).toBe(false)
    expect(router.currentRoute.value.query.product).toBe('next')
    finish([next])
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('A12P002')
    expect(wrapper.get<HTMLInputElement>('#catalog-quantity').element.value).toBe('1')
    await router.push('/catalog?product=missing&source=test')
    await flushPromises()
    expect(wrapper.find('#catalog-specification').exists()).toBe(false)
    expect(router.currentRoute.value.query).toEqual({ source: 'test' })
    wrapper.unmount()
  })
})

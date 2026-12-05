import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { usePageBack } from '@/composables/usePageBack'
vi.mock('@/composables/useAuth', () => ({
  getAuthState: () => ({ appUser: { value: { role: 'finance' } } }),
}))

describe('page back navigation', () => {
  beforeEach(() => window.history.replaceState({}, ''))
  async function setup(fallback?: string) {
    const component = defineComponent({
      setup() {
        const back = usePageBack(fallback)
        return () => h('button', { onClick: back }, 'Back')
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/orders/:id', component, meta: { parent: '/orders' } },
        { path: '/orders', component },
        { path: '/finance', component },
        { path: '/login', component, meta: { public: true } },
        { path: '/admin/products', component, meta: { roles: ['admin'] } },
      ],
    })
    await router.push('/orders/one')
    const back = vi.spyOn(router, 'back')
    const wrapper = mount(component, { global: { plugins: [router] } })
    return { router, wrapper, back }
  }
  it('returns to a registered parent on a direct link', async () => {
    const { router, wrapper } = await setup()
    await wrapper.get('button').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/orders'))
    wrapper.unmount()
  })
  it.each(['/login', '/admin/products'])('does not go back to %s', async (previous) => {
    const { router, wrapper, back } = await setup('/finance')
    window.history.replaceState({ back: previous }, '')
    await wrapper.get('button').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/finance'))
    expect(back).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('uses app history when the previous page is accessible', async () => {
    const { wrapper, back } = await setup()
    window.history.replaceState({ back: '/finance' }, '')
    await wrapper.get('button').trigger('click')
    expect(back).toHaveBeenCalledOnce()
    wrapper.unmount()
  })
})

/* eslint-disable vue/one-component-per-file -- Tests exercise lifecycles across multiple consumers. */
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, onActivated, onMounted, onUnmounted, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import PageTransition from '@/components/ui/PageTransition.vue'
import RouteContent from '@/components/ui/RouteContent.vue'

describe('route component lifecycle', () => {
  it('preserves the layout and catalog state, refreshes on return, and remounts order IDs', async () => {
    const layoutMounted = vi.fn()
    const catalogActivated = vi.fn()
    const catalogUnmounted = vi.fn()
    const detailMounted = vi.fn()
    const chatMounted = vi.fn()
    const catalog = defineComponent({
      name: 'ProductBrowsePage',
      setup() {
        const search = ref('')
        onActivated(catalogActivated)
        onUnmounted(catalogUnmounted)
        return () =>
          h('input', {
            value: search.value,
            onInput: (event: Event) => {
              search.value = (event.target as HTMLInputElement).value
            },
          })
      },
    })
    const layout = defineComponent({
      setup() {
        onMounted(layoutMounted)
        return () => h(RouteContent)
      },
    })
    const detail = defineComponent({
      setup() {
        onMounted(detailMounted)
        return () => h('div', 'detail')
      },
    })
    const chat = defineComponent({
      setup() {
        onMounted(chatMounted)
        return () => h('div', 'chat')
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/',
          component: layout,
          children: [
            { path: 'catalog', component: catalog },
            { path: 'orders/:id', component: detail },
            { path: 'chat', component: chat },
          ],
        },
        { path: '/login', component: { template: '<div>login</div>' } },
      ],
    })
    await router.push('/catalog')
    await router.isReady()
    const wrapper = mount(PageTransition, { global: { plugins: [router] } })
    await wrapper.get('input').setValue('A12P')
    await router.push('/orders/first')
    await flushPromises()
    await router.push('/orders/second')
    await flushPromises()
    expect(detailMounted).toHaveBeenCalledTimes(2)
    await router.push('/catalog')
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('A12P')
    expect(catalogActivated).toHaveBeenCalledTimes(2)
    expect(catalogUnmounted).not.toHaveBeenCalled()
    expect(layoutMounted).toHaveBeenCalledOnce()
    await router.push('/chat?conversation=one')
    await flushPromises()
    await router.push('/chat?conversation=two')
    await flushPromises()
    expect(chatMounted).toHaveBeenCalledOnce()
    await router.push('/login')
    await flushPromises()
    expect(catalogUnmounted).toHaveBeenCalledOnce()
    wrapper.unmount()
  })
})

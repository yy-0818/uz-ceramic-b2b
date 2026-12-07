import { afterEach, expect, it, vi } from 'vitest'
import { defineComponent, ref, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useVisibleCarousel } from '@/composables/useVisibleCarousel'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
it('shares one observer and clock, pauses outside the viewport or hidden tabs, and cleans up', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  let intersect: IntersectionObserverCallback
  const observe = vi.fn(),
    unobserve = vi.fn(),
    disconnect = vi.fn()
  const Observer = vi.fn(function (callback: IntersectionObserverCallback) {
    intersect = callback
    return { observe, unobserve, disconnect }
  })
  vi.stubGlobal('IntersectionObserver', Observer)
  const advance = vi.fn()
  const component = defineComponent({
    setup() {
      const element = ref<HTMLElement | null>(null)
      const { loaded, paused } = useVisibleCarousel(element, ref(2), () => advance())
      return { element, loaded, paused }
    },
    template: '<div ref="element">{{ loaded }}</div>',
  })
  const first = mount(component),
    second = mount(component)
  expect(Observer).toHaveBeenCalledTimes(1)
  expect(advance).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  intersect!(
    [
      { target: first.element, isIntersecting: true },
      { target: second.element, isIntersecting: true },
    ] as IntersectionObserverEntry[],
    {} as IntersectionObserver,
  )
  await nextTick()
  expect(first.text()).toBe('true')
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(5000)
  expect(advance).toHaveBeenCalledTimes(2)
  first.vm.paused = true
  intersect!(
    [{ target: second.element, isIntersecting: false }] as IntersectionObserverEntry[],
    {} as IntersectionObserver,
  )
  await nextTick()
  expect(vi.getTimerCount()).toBe(0)
  first.vm.paused = false
  await nextTick()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  vi.advanceTimersByTime(5000)
  expect(advance).toHaveBeenCalledTimes(2)
  hidden.mockRestore()
  first.unmount()
  second.unmount()
  expect(unobserve).toHaveBeenCalledTimes(2)
  expect(disconnect).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

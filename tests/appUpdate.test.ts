import { afterEach, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useAppUpdate } from '@/composables/useAppUpdate'

function start(reload: () => void) {
  return mount(
    defineComponent({
      setup() {
        useAppUpdate('current', true, reload)
      },
      template: '<div />',
    }),
  )
}
afterEach(() => {
  sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
it('automatically reloads on deployment, prevents loops and cleans up', async () => {
  vi.useFakeTimers()
  let version = 'current'
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ version }) }))
  vi.stubGlobal('fetch', fetchMock)
  const reload = vi.fn()
  let wrapper = start(reload)
  await flushPromises()
  expect(reload).not.toHaveBeenCalled()
  version = 'next'
  await vi.advanceTimersByTimeAsync(60_000)
  expect(reload).toHaveBeenCalledTimes(1)
  wrapper.unmount()
  wrapper = start(reload)
  await flushPromises()
  expect(reload).toHaveBeenCalledTimes(1)
  version = 'newer'
  window.dispatchEvent(new Event('focus'))
  await flushPromises()
  expect(reload).toHaveBeenCalledTimes(2)
  wrapper.unmount()
  const count = fetchMock.mock.calls.length
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetchMock).toHaveBeenCalledTimes(count)
  expect(vi.getTimerCount()).toBe(0)
})
it('ignores failed and invalid responses, then updates on return', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ version: 'next' }) }),
  )
  const reload = vi.fn()
  const wrapper = start(reload)
  await flushPromises()
  expect(reload).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('online'))
  await flushPromises()
  expect(reload).not.toHaveBeenCalled()
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  expect(reload).toHaveBeenCalledTimes(1)
  wrapper.unmount()
})

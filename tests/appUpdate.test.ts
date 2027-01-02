import { afterEach, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useAppUpdate } from '@/composables/useAppUpdate'

function start(reload: () => void, beforeReload?: () => Promise<void>) {
  return mount(
    defineComponent({
      setup() {
        useAppUpdate({ currentVersion: 'current', enabled: true, reload, beforeReload })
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
it('waits for renewal and defers updates when it fails without consuming the reload budget', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ version: 'next' }) })),
  )
  const reload = vi.fn()
  let finish!: () => void
  const beforeReload = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
  const wrapper = start(reload, beforeReload)
  await flushPromises()
  expect(sessionStorage.getItem('app:auto-update-version')).toBeNull()
  window.dispatchEvent(new Event('online'))
  await flushPromises()
  expect(reload).not.toHaveBeenCalled()
  finish()
  await flushPromises()
  expect(reload).toHaveBeenCalledOnce()
  wrapper.unmount()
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

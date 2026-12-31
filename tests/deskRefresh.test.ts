import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { onDeskRefresh, provideDeskRefresh, type DeskRefreshBatch } from '@/composables/useDeskRefresh'

function workspace(first: (batch?: DeskRefreshBatch) => Promise<boolean>, second: () => Promise<boolean>) {
  const mounted = ref(true)
  const ready = ref(false)
  let desk!: ReturnType<typeof provideDeskRefresh>
  const First = {
    setup() {
      onDeskRefresh(first, { panel: 'recent', ready: () => ready.value })
      return () => null
    },
  }
  const Second = {
    setup() {
      onDeskRefresh(second, { panel: 'tasks' })
      return () => null
    },
  }
  const view = mount(
    defineComponent({
      setup() {
        desk = provideDeskRefresh(ref(false))
        return () => h('div', [mounted.value ? h(First) : null, h(Second)])
      },
    }),
  )
  return { desk, mounted, ready, view }
}

it('does not turn a recovered panel into an all-success result while another panel is pending', async () => {
  let finish!: (ok: boolean) => void
  const first = vi.fn(async (_batch?: DeskRefreshBatch) => false)
  const second = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
  const { desk, ready, view } = workspace(first, second)
  const reading = desk.refreshPanels()
  await nextTick()
  expect(second).toHaveBeenCalledOnce()
  expect(desk.hasPanelFailures.value).toBe(true)
  ready.value = true
  await nextTick()
  expect(desk.hasPanelFailures.value).toBe(false)
  finish(true)
  expect(await reading).toBe(false)
  first.mockResolvedValueOnce(true)
  second.mockResolvedValueOnce(true)
  expect(await desk.refreshPanels()).toBe(true)
  expect(first.mock.calls[0][0]).toBeInstanceOf(Map)
  expect(first.mock.calls[0][0]).not.toBe(first.mock.calls[1][0])
  view.unmount()
})

it('drops disposed reads, handles rejection and only resolves remaining failures on a successful read', async () => {
  let finish!: (ok: boolean) => void
  const first = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
  const second = vi.fn(async () => true).mockRejectedValueOnce(Error('offline'))
  const { desk, mounted, view } = workspace(first, second)
  const reading = desk.refreshPanels()
  mounted.value = false
  await nextTick()
  finish(false)
  expect(await reading).toBe(false)
  expect(desk.hasPanelFailures.value).toBe(true)
  expect(await desk.refreshPanels()).toBe(true)
  expect(desk.hasPanelFailures.value).toBe(false)
  expect(first).toHaveBeenCalledOnce()
  expect(second).toHaveBeenCalledTimes(2)
  view.unmount()
})

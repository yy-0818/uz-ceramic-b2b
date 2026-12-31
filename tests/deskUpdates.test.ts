import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useDeskUpdates } from '@/composables/useDeskUpdates'

const pulling = ref(false)
const editing = ref(false)
let scope: ReturnType<typeof effectScope>
const setup = () => scope.run(() => useDeskUpdates(pulling, editing))!
const online = () => window.dispatchEvent(new Event('online'))

beforeEach(() => {
  vi.useFakeTimers()
  pulling.value = editing.value = false
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

it('combines reconnect, foreground and a scheduled read, and lets an immediate manual gesture take precedence', () => {
  const { tick } = setup()
  vi.advanceTimersByTime(60000)
  online()
  document.dispatchEvent(new Event('visibilitychange'))
  vi.advanceTimersByTime(500)
  expect(tick.value).toBe(1)
  online()
  pulling.value = true
  online()
  pulling.value = false
  vi.advanceTimersByTime(500)
  expect(tick.value).toBe(1)
})

it('does not lose a realtime order change during a slow pull or replay events preceding that pull', () => {
  const { tick, orderChanged } = setup()
  orderChanged()
  pulling.value = true
  vi.advanceTimersByTime(600)
  pulling.value = false
  vi.advanceTimersByTime(600)
  expect(tick.value).toBe(0)
  pulling.value = true
  orderChanged()
  orderChanged()
  vi.advanceTimersByTime(1000)
  expect(tick.value).toBe(0)
  pulling.value = false
  online()
  vi.advanceTimersByTime(399)
  expect(tick.value).toBe(0)
  vi.advanceTimersByTime(1)
  expect(tick.value).toBe(1)
})

it('discards pending work when the view or user changes, in edit mode and on disposal', () => {
  const { tick, orderChanged, cancel } = setup()
  pulling.value = true
  orderChanged()
  cancel()
  pulling.value = false
  vi.advanceTimersByTime(500)
  online()
  editing.value = true
  orderChanged()
  editing.value = false
  vi.advanceTimersByTime(500)
  orderChanged()
  scope.stop()
  online()
  vi.advanceTimersByTime(61000)
  expect(tick.value).toBe(0)
})

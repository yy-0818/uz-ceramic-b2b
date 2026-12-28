import { afterEach, expect, it, vi } from 'vitest'
import { withAssistantDeadline } from '../src/lib/assistantDeadline'

afterEach(() => {
  vi.useRealTimers()
})

it.each([
  ['connect', 15000],
  ['answer', 34000],
  ['stream', 12000],
] as const)('releases a hung %s phase even if the SDK ignores abort', async (phase, ms) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const task = withAssistantDeadline(controller, async (progress) => {
    progress(phase)
    return new Promise(() => {})
  })
  const check = expect(task).rejects.toMatchObject({ phase })
  await vi.advanceTimersByTimeAsync(ms - 1)
  expect(controller.signal.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await check
  expect(controller.signal.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('renews the idle deadline while tokens arrive and clears all timers when done', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const task = withAssistantDeadline(controller, async (progress) => {
    for (let i = 0; i < 3; i++) {
      progress('stream')
      await new Promise((r) => setTimeout(r, 9000))
    }
    return 'complete'
  })
  await vi.advanceTimersByTimeAsync(27000)
  expect(await task).toBe('complete')
  expect(controller.signal.aborted).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})

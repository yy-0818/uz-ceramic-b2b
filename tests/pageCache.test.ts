import { afterEach, it, expect, vi } from 'vitest'
import { invalidatePages, pageRead } from '@/lib/pageCache'
afterEach(() => {
  invalidatePages()
  vi.useRealTimers()
})
it('coalesces reads within a session, separates filter keys and expires after success', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn(async () => 42)
  const first = pageRead('orders:pending', 30000, fetch)
  expect(pageRead('orders:pending', 30000, fetch)).toBe(first)
  await first
  await pageRead('orders:pending', 30000, fetch)
  expect(fetch).toHaveBeenCalledTimes(1)
  await pageRead('orders:shipped', 30000, fetch)
  vi.advanceTimersByTime(30001)
  await pageRead('orders:pending', 30000, fetch)
  expect(fetch).toHaveBeenCalledTimes(3)
})
it('never reuses a rejected read or lets a late result replace a forced refresh', async () => {
  const read = (fn: () => Promise<string>, force = false) => pageRead('prices:a', 60000, fn, force)
  await expect(
    read(async () => {
      throw Error('offline')
    }),
  ).rejects.toThrow('offline')
  let resolve!: (value: string) => void
  const late = read(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  await read(async () => 'fresh', true)
  resolve('old')
  await late
  expect(await read(async () => 'unexpected')).toBe('fresh')
  invalidatePages('prices')
  expect(await read(async () => 'new')).toBe('new')
})
it('discards in-flight references at sign-out', async () => {
  let done!: (value: string) => void
  const old = pageRead(
    'inventory:colors',
    60000,
    () =>
      new Promise<string>((resolve) => {
        done = resolve
      }),
  )
  invalidatePages()
  done('previous')
  await old
  expect(await pageRead('inventory:colors', 60000, async () => 'next')).toBe('next')
})
it('releases a stalled shared read and ignores its late result after retry', async () => {
  vi.useFakeTimers()
  let finish!: (value: string) => void
  const read = () => new Promise<string>((resolve) => (finish = resolve))
  const stalled = pageRead('inventory:summary', 60000, read)
  expect(pageRead('inventory:summary', 60000, read)).toBe(stalled)
  const failed = expect(stalled).rejects.toMatchObject({ name: 'TimeoutError' })
  await vi.advanceTimersByTimeAsync(30001)
  expect(vi.getTimerCount()).toBe(0)
  await failed
  expect(await pageRead('inventory:summary', 60000, async () => 'new')).toBe('new')
  finish('old')
  await Promise.resolve()
  expect(await pageRead('inventory:summary', 60000, read)).toBe('new')
  expect(vi.getTimerCount()).toBe(0)
}, 1500)

import { expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

const mocks = vi.hoisted(() => ({
  callbacks: [] as ((payload: any) => void)[],
  query: vi.fn(),
  removeChannel: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => {
      const channel = {
        on: (_event: string, _filter: unknown, callback: any) => {
          mocks.callbacks.push(callback)
          return channel
        },
        subscribe: () => channel,
      }
      return channel
    },
    removeChannel: mocks.removeChannel,
    from: () => ({ select: () => ({ in: mocks.query }) }),
  },
}))
import { resetOrderStatusCache, useOrderStatusCache } from '@/composables/useOrderStatusCache'

it('deduplicates hydration across consumers and rejects results from a removed subscription', async () => {
  let finish!: (value: any) => void
  mocks.query.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const first = useOrderStatusCache()
  const other = useOrderStatusCache()
  const scope = effectScope()
  scope.run(() => first.subscribe('order', vi.fn()))
  const pending = first.hydrate(['order'])
  await other.hydrate(['order'])
  expect(mocks.query).toHaveBeenCalledOnce()
  resetOrderStatusCache()
  expect(mocks.removeChannel).toHaveBeenCalledOnce()
  finish({ data: [{ id: 'order', status: 'shipped', total_amount: 99 }], error: null })
  await pending
  mocks.callbacks[0]({ new: { id: 'order', status: 'shipped' } })
  expect(first.getStatus('order', 'pending')).toBe('pending')
  expect(first.getTotal('order')).toBe(0)
  scope.stop()
})

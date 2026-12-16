import { beforeEach, expect, it, vi } from 'vitest'
import { resetProducts, useProducts } from '@/composables/useProducts'

const limit = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    gt: () => query,
    order: () => query,
    limit,
  }
  return { supabase: { from: () => query } }
})

const first = Array.from({ length: 48 }, (_, id) => ({ product_id: String(id) }))
beforeEach(() => {
  resetProducts()
  limit.mockReset()
})

it('previews the small first page while only caching the complete inventory', async () => {
  const preview = vi.fn()
  limit.mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ data: [{ product_id: '48' }] })
  const { fetchAllWithColors } = useProducts()
  const rows = await fetchAllWithColors(false, preview)
  expect(limit.mock.calls).toEqual([[48], [500]])
  expect(preview).toHaveBeenCalledWith(first)
  expect(preview.mock.invocationCallOrder[0]).toBeLessThan(limit.mock.invocationCallOrder[1])
  expect(rows).toHaveLength(49)
  expect(await fetchAllWithColors()).toBe(rows)
})

it('rejects a failed continuation and retries from the first page', async () => {
  limit.mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ error: new Error('offline') })
  const { fetchAllWithColors } = useProducts()
  await expect(fetchAllWithColors(false, vi.fn())).rejects.toThrow('offline')
  limit.mockResolvedValueOnce({ data: [] })
  expect(await fetchAllWithColors()).toEqual([])
})

it('discards a delayed page after a change of identity', async () => {
  limit.mockResolvedValueOnce({ data: first })
  const preview = vi.fn()
  const pending = useProducts().fetchAllWithColors(false, preview)
  resetProducts()
  await expect(pending).rejects.toThrow('session changed')
  expect(preview).not.toHaveBeenCalled()
  expect(limit).toHaveBeenCalledTimes(1)
})

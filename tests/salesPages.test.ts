import { expect, it, vi } from 'vitest'
import { postedPages, salesPages } from '../src/lib/salesPages'
it('merges interleaved sales and returns across 25-document boundaries in both directions', async () => {
  const records = Array.from({ length: 103 }, (_, i) => ({
    day: '2026-12-01',
    doc: String(500 - i),
    customer: 42,
    name: 'demo',
    currency: 'USD',
    kind: i % 3 ? 'sale' : 'return',
  }))
  const read = salesPages(async (q) => {
    expect(q.search).toBe('demo')
    const stream = records.filter((r) => r.kind === (q.mode === 'sales' ? 'sale' : 'return'))
    return { accounts: [], rows: stream.slice((q.page - 1) * 25, q.page * 25), more: q.page * 25 < stream.length }
  })
  for (const page of [1, 2, 3, 4, 5, 4, 3, 2, 1]) {
    const result = await read({ mode: 'posted', page, search: 'demo' }, () => true)
    expect(result.rows).toEqual(records.slice((page - 1) * 25, page * 25))
    expect(result.more).toBe(page < 5)
  }
})

it('fetches exactly one combined page per navigation and never retries denied access using legacy streams', async () => {
  const legacy = vi.fn(async () => ({ rows: [], more: false, accounts: [] }))
  const grid = vi.fn(async () => ({ rows: [], more: false, accounts: [] }))
  const read = postedPages(grid, legacy)
  const query = { mode: 'posted', page: 1, search: 'A60' }
  for (const page of [1, 2, 3, 2]) await read({ ...query, page }, () => true)
  expect(grid).toHaveBeenCalledTimes(4)
  grid.mockRejectedValueOnce(Error('Forbidden'))
  await expect(read(query, () => true)).rejects.toThrow('Forbidden')
  expect(legacy).not.toHaveBeenCalled()
})

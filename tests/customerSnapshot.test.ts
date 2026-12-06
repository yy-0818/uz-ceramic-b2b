// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { readCustomerSnapshot } from '../supabase/functions/_shared/customer-snapshot'

const customer = (n: number) => ({
  id: `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  category: 'Group',
  customer_name: `Buyer ${n}`,
  tax_number: null,
  account_level: 1,
  is_active: true,
})
const page = (rows: unknown[], count?: number) =>
  new Response(JSON.stringify(rows), {
    headers: count === undefined ? {} : { 'content-range': `0-${Math.max(0, rows.length - 1)}/${count}` },
  })
describe('complete external customer snapshots', () => {
  it('counts the remaining cursor-filtered rows across more than two pages', async () => {
    const rows = Array.from({ length: 1001 }, (_, n) => customer(n + 1))
    const request = vi
      .fn()
      .mockResolvedValueOnce(page(rows.slice(0, 500), 1001))
      .mockResolvedValueOnce(page(rows.slice(500, 1000), 501))
      .mockResolvedValueOnce(page(rows.slice(1000), 1))
    expect(await readCustomerSnapshot('https://erp.example', 'key', request)).toEqual(rows)
    expect(new URL(request.mock.calls[1]![0]).searchParams.get('id')).toBe(`gt.${customer(500).id}`)
    expect(request).toHaveBeenCalledTimes(3)
  })
  it('continues when the source enforces a smaller page size', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(page([customer(1)], 2))
      .mockResolvedValueOnce(page([customer(2)], 1))
    expect(await readCustomerSnapshot('https://erp.example', 'key', request)).toHaveLength(2)
  })
  it('rejects missing counts, changing totals, failed pages and repeated cursors', async () => {
    for (const responses of [
      [page([customer(1)])],
      [page([customer(1)], 3), page([customer(2)], 1)],
      [page([customer(1)], 2), new Response('unavailable', { status: 503 })],
      [page([customer(1)], 2), page([customer(1)], 1)],
      [page([customer(1)], 2), page([], 1)],
    ]) {
      const request = vi.fn()
      for (const response of responses) request.mockResolvedValueOnce(response)
      await expect(readCustomerSnapshot('https://erp.example', 'key', request)).rejects.toThrow()
    }
  })
  it('represents an explicitly empty directory without pretending an error was empty', async () => {
    expect(await readCustomerSnapshot('https://erp.example', 'key', vi.fn().mockResolvedValue(page([], 0)))).toEqual([])
  })
})

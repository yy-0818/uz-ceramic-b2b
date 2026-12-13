import { test, expect } from 'vitest'
import { rankCategories } from '../src/lib/categoryActivity'
const entry = (name: string, sale_days: number, sales_usd: number, receipts_usd: number, last = '2026-12-13') => ({
  name,
  last,
  count: 1,
  activity: { as_of: '2026-12-13', sale_days, sales_usd, receipts_usd, last_sale: sale_days ? last : null },
})
test('ranks by selling days, net amounts and recency, ignoring group size', () => {
  const rows = rankCategories([
    entry('B', 1, 200, 100, '2026-10-29'),
    entry('A', 2, 100, 100),
    { ...entry('C', 0, -10, -1), count: 162 },
  ])
  expect(rows.map((r) => [r.name, r.score])).toEqual([
    ['A', 85],
    ['B', 77.5],
    ['C', 0],
  ])
})
test('receipts alone earn only receipt points, ties are stable', () => {
  expect(rankCategories([entry('B', 0, 0, 5), entry('A', 0, 0, 5)]).map((r) => [r.name, r.score])).toEqual([
    ['A', 25],
    ['B', 25],
  ])
})
test('no metrics gives recent shipments without synthetic scores', () => {
  const rows = rankCategories([
    { name: 'A', count: 3, last: '' },
    { name: 'B', count: 1, last: '2026-12-01' },
  ])
  expect(rows[0]).toMatchObject({ name: 'B', score: null })
})

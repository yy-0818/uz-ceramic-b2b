import { it, expect } from 'vitest'
import { boxDifferences, lane, csvCell, orderDay } from '../src/lib/orderCenter'
import type { OrderRow } from '../src/composables/useOrders'
const row = { status: 'pending' } as OrderRow
const p = { status: 'pending', revision: 1 } as const
it('distinguishes approval, receipt, document and shipment', () => {
  expect(lane({ ...row, parent_review: 'pending' })).toBe('review')
  expect(lane({ ...row, ledger_progress: { ...p, number: 'XSDD' } })).toBe('follow')
  expect(lane({ ...row, ledger_progress: { ...p, doc: 'XSCK', invoice: 'signed' } })).toBe('ship')
  expect(lane({ ...row, ledger_progress: { ...p, shipped_at: '2026-12-01' } })).toBe('done')
  expect(lane({ ...row, ledger_progress: { ...p, cancelled_by: 'staff', doc: 'XSCK' } })).toBe('closed')
  expect(lane({ ...row, status: 'accounted' })).toBe('ship')
})
it('uses local dates and quotes spreadsheet formulas', () => {
  expect(orderDay(new Date(2026, 0, 3, 23).toISOString())).toBe('2026-01-03')
  expect(csvCell(' =2')).toBe('"\' =2"')
  expect(csvCell('a"b')).toBe('"a""b"')
})

it('keeps offsetting shade differences separate', () => {
  const order = { items: [{ product: { model: 'A' }, color_code: 'D1', boxes: 10, stock_level: 1 }] } as OrderRow
  expect(
    boxDifferences(order, [
      { model: 'A', grade: '1级', color: 'D1', boxes: 7 },
      { model: 'A', grade: '1级', color: 'D2', boxes: 3 },
    ]).map((x) => x.delta),
  ).toEqual([-3, 3])
})

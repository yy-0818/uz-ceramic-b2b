import { expect, it } from 'vitest'
import type { OrderRow } from '../src/composables/useOrders'
import { purchaseSummary, workspaceTasks } from '../src/lib/workspaceInsights'
const order = (fields: Partial<OrderRow>) =>
  ({ status: 'pending', account_id: 'parent', created_at: '2026-11-30T20:00:00Z', ...fields }) as OrderRow
const signed = order({ ledger_progress: { revision: 1, status: 'accounted', invoice: 'signed' } })
const shipped = order({
  ...signed,
  shipped_at: '2026-12-02',
  items: [
    { boxes: 2, m2_per_box: 1.2, product: { model: 'ABC' } },
    { boxes: 3, m2_total: 4.32, product: { model: 'ABC' } },
  ] as OrderRow['items'],
})
it('counts shipment independently of signature, combines shades, uses Tashkent order month', () => {
  const data = purchaseSummary([
    signed,
    shipped,
    order({ ...shipped, status: 'cancelled' }),
    order({ ...shipped, parent_review: 'rejected' }),
  ])
  expect(data).toMatchObject({
    count: 1,
    boxes: 5,
    models: [{ model: 'ABC', boxes: 5, orders: 1 }],
    months: [['2026-12', 5]],
    incomplete: false,
  })
  expect(data.area).toBeCloseTo(6.72)
  expect(purchaseSummary([order({ status: 'shipped' })]).incomplete).toBe(true)
})
it('separates review by account and checks warehouse access', () => {
  const review = order({ parent_review: 'pending' })
  const pending = order({})
  const rows = [
    signed,
    shipped,
    review,
    order({ ...review, account_id: 'other' }),
    pending,
    order({ status: 'cancelled' }),
  ]
  expect(workspaceTasks(rows, { admin: false, parent: 'parent', warehouse: false })).toEqual({
    review: [review],
    ship: [],
    follow: [],
  })
  expect(workspaceTasks(rows, { admin: true, warehouse: true })).toEqual({
    review: [],
    ship: [signed],
    follow: [pending],
  })
  expect(workspaceTasks(rows, { admin: true, warehouse: false }).ship).toEqual([])
})

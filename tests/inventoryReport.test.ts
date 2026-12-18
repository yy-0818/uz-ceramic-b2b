import { expect, it } from 'vitest'
import { buildShare } from '../supabase/functions/_shared/stock-share'
import { warehouseRows, ownReservations } from '../supabase/functions/_shared/inventory-report'
const base = { model: 'A', grade: '1级', now_boxes: 11273, resv_boxes: 5689, pend_boxes: 0, grps: ['G'] }
it('reconciles physical, committed and reserved quantities once per model', () => {
  const rows = warehouseRows(
    {
      rows: [
        base,
        { ...base, grade: '2级', now_boxes: 1203, resv_boxes: 0 },
        { ...base, model: 'A降级', now_boxes: 9, resv_boxes: 1, pend_boxes: 2 },
        { ...base, model: 'A处理', now_boxes: 2, resv_boxes: 0 },
      ],
      colors: [{ model: 'A', color: 'D1', b: 5584 }],
    },
    new Set(['A处理']),
  )
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatchObject({
    model: 'A',
    first: 5584,
    second: 1203,
    physical: 12485,
    heldByGrade: { first: 5689, down: 1 },
    held: 5690,
    pending: 2,
    down: 6,
    available: 6793,
    shades: [{ code: 'D1', boxes: 5584 }],
  })
  expect(rows[1]).toMatchObject({ model: 'A处理', clearance: 2 })
})
it('does not disclose other customers on the same stock sheet, hidden grades or private fields', () => {
  const share = buildShare(
    [base],
    [{ no: 1, name: 'S', grps: [{ g: 'G' }], resv_cats: ['West', 'East'] }],
    [
      { category: 'A1', recon_category: 'West', use_status: '在用' },
      { category: 'B1', recon_category: 'East', use_status: '在用' },
    ],
  )
  const hold = {
    customer: 'West',
    model: 'A',
    grade: '1级',
    boxes: 15,
    color: 'D1',
    doc_date: '2026-12-18',
    doc_no: 'YL-20261218-06',
  }
  const records = [hold, { ...hold, customer: 'East' }, { ...hold, grade: '2级' }, { ...hold, model: 'B' }]
  expect(ownReservations(records, share, { category: 'A1', levels: { A: 1, B: 3 } })).toEqual([
    { model: 'A', no: 'YL-20261218-06', grade: '1级', color: 'D1', boxes: 15, date: '2026-12-18' },
  ])
  expect(ownReservations(records, share, { category: 'unmapped', levels: { A: 3 } })).toEqual([])
})

it('hides reservations when two parent categories use the same reconciliation name', () => {
  const share = buildShare(
    [base],
    [{ no: 1, name: 'S', grps: [{ g: 'G' }], resv_cats: ['West'] }],
    ['A1', 'A2'].map((category) => ({ category, recon_category: 'West', use_status: '在用' })),
  )
  expect(share.owners.size).toBe(0)
})

it.each([
  ['贾汉', '工地SAM'],
  ['W客户', '出口 W客户'],
])('shows shared reconciliation holds only to the named primary %s', (customer, alias) => {
  const share = buildShare(
    [base],
    [{ no: 1, name: 'S', grps: [{ g: 'G' }], resv_cats: [customer] }],
    [alias, customer].map((category) => ({ category, recon_category: customer, use_status: '在用' })),
  )
  const holds = [490, 84].map((boxes) => ({
    model: 'A',
    grade: '1级',
    customer,
    color: 'D6',
    boxes,
    doc_no: 'YL-20261218-06',
    doc_date: '2026-12-18',
  }))
  const primary = ownReservations(holds, share, { category: customer, levels: { A: 1 } })
  expect(primary.map((r) => r.boxes)).toEqual([490, 84])
  expect(ownReservations(holds, share, { category: alias, levels: { A: 3 } })).toEqual([])
  expect(ownReservations(holds, share, { category: customer, levels: { A: 2 } })).toEqual([])
})

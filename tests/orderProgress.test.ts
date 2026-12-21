import { expect, it } from 'vitest'
import { historyStatus, orderProgress } from '../src/lib/orderProgress'
const row = { status: 'pending', created_at: '2026-12-21', accounted_at: null, shipped_at: null } as const
it('uses the ledger sales document independently of shipping, accounting and Didox', () => {
  const issued = orderProgress({ ...row, ledger_progress: { status: 'pending', revision: 1, doc: ' S-007 ' } })
  expect(issued.map((s) => s.key)).toEqual([
    'orders.submitted',
    'trade.issued',
    'orders.status.shipped',
    'orders.status.accounted',
  ])
  expect(issued.map((s) => s.done)).toEqual([true, true, false, false])
  expect(issued[1]?.doc).toBe('S-007')
  expect(
    orderProgress({
      ...row,
      status: 'accounted',
      ledger_progress: { status: 'accounted', revision: 1, doc: ' ', invoice: 'signed' },
    }).map((s) => s.done),
  ).toEqual([true, false, false, true])
  expect(
    orderProgress({ ...row, status: 'shipped', ledger_progress: { status: 'shipped', revision: 1 } }).map(
      (s) => s.done,
    ),
  ).toEqual([true, false, true, false])
  expect(orderProgress({ ...row, status: 'cancelled' })).toEqual([])
})
it('uses Didox for ledger accounting and never displays conversion time as signature time', () => {
  const converted = {
    ...row,
    status: 'accounted',
    accounted_at: '2026-12-21',
    ledger_progress: { status: 'accounted', revision: 1, doc: 'S-9', invoice: 'signing' },
  } as const
  expect(historyStatus(converted)).toBe('issued')
  expect(orderProgress(converted)[3]).toMatchObject({ done: false, date: null })
  const signed = {
    ...converted,
    status: 'shipped',
    shipped_at: '2026-12-22',
    ledger_progress: { ...converted.ledger_progress, status: 'shipped', invoice: 'signed' },
  } as const
  expect(historyStatus(signed)).toBe('accounted')
  expect(orderProgress(signed).map((s) => s.done)).toEqual([true, true, true, true])
  expect(orderProgress(signed)[3]?.date).toBeNull()
  expect(historyStatus({ ...signed, status: 'cancelled' })).toBe('cancelled')
})

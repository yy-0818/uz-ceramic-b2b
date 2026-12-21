import { expect, it } from 'vitest'
import { statementSales, statementPayments, type Payment, type Statement } from '../src/lib/statement'
const base: Statement = {
  from: null,
  date: null,
  opening: 1,
  received: 2,
  confirmed: 100,
  system: 0.3,
  rebate: null,
  difference: null,
}
const row = (system: number | null, amount: number | null = null) => ({ day: null, doc: 'A', system, amount })
it('sums system values in cents independently of confirmed totals and preserves zero', () => {
  expect(statementSales({ ...base, docs: [row(0.1), row(0.2), row(0, 12)] })).toMatchObject({
    total: 0.3,
    mismatch: false,
  })
  expect(statementSales({ ...base, docs: [row(null, 1), row(-0.5)] })).toMatchObject({ total: 0.5, mismatch: true })
})
it('does not present missing or incomplete sales as zero', () => {
  expect(statementSales(base)).toEqual({ total: null, rows: [], mismatch: false })
  expect(statementSales({ ...base, docs: [row(null), row(2)] })).toMatchObject({ total: null, mismatch: true })
})

const receipt: Payment = { customer: 1, doc: '#1', day: '2026-09-01', amount: 2.1, currency: 'USD', kind: 'receipt' }
const period = { ...base, from: '2026-09-01' }
it('collects all pages, orders payments by day and deducts refunds in cents', async () => {
  const result = await statementPayments(period, '2026-09-30', 1, 'USD', async (page, start, end) => {
    expect([start, end]).toEqual([period.from, '2026-09-30'])
    return page === 1
      ? { more: true, rows: [{ ...receipt, doc: '#2', day: end, kind: 'refund', amount: -0.1 }] }
      : { more: false, rows: [receipt] }
  })
  expect(result).toMatchObject({ total: 2, mismatch: false, rows: [{ doc: '#1' }, { doc: '#2' }] })
})
it('distinguishes an unknown period from a mismatch or a partial response', async () => {
  const empty = async () => ({ more: false, rows: [] })
  expect(await statementPayments(base, '2026-09-30', 1, 'USD', empty)).toBeNull()
  expect(await statementPayments(period, '2026-09-30', 1, 'USD', empty)).toMatchObject({ mismatch: true })
  for (const rows of [
    [receipt, receipt],
    [{ ...receipt, customer: 2 }],
    [{ ...receipt, day: '2026-10-01' }],
    [{ ...receipt, currency: 'UZS' }],
    [],
  ]) {
    await expect(
      statementPayments(period, '2026-09-30', 1, 'USD', async () => ({ more: true, rows })),
    ).rejects.toThrow()
  }
})

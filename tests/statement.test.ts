import { expect, it } from 'vitest'
import { statementSales, type Statement } from '../src/lib/statement'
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

// @vitest-environment node
import { expect, it } from 'vitest'
import { accountPricing } from '../supabase/functions/uzi-erp-customers/directory-pricing'
import type { LedgerPricingData } from '../supabase/functions/_shared/ledger-pricing'

const buyer = { name: 'Buyer', account: '开票公账', check_mode: '核价' }
const assignment = { grade: '1级', country: '', table_id: 2, valid_from: '2026-01-01' }
const catalog: LedgerPricingData = {
  customers: [
    { ...buyer, id: 9, category: 'A' },
    { ...buyer, id: 3, category: 'B' },
  ],
  assignments: [
    { ...assignment, id: 5, customer_id: 3 },
    { ...assignment, id: 10, customer_id: 9 },
    { ...assignment, id: 1, customer_id: 3 },
  ],
  codes: [],
  tables: [],
  prices: [],
}
const customer = { customer_name: 'Buyer', category: 'B', account_level: 1, tax_number: null, is_active: true }
const account = (id: string) => ({ id, parent_id: 'parent', uzi_erp_customer_id: id })

it('keeps assignment order and distinguishes matching names, legacy rows and stale Ledger IDs', () => {
  const { customers } = accountPricing(
    catalog,
    [
      { ...customer, id: 'known', ledger_customer_id: 3, customer_name: 'Renamed' },
      { ...customer, id: 'legacy', category: 'A' },
      { ...customer, id: 'moved', ledger_customer_id: 9 },
      { ...customer, id: 'missing', ledger_customer_id: 99 },
      { ...customer, id: 'inactive', ledger_customer_id: 3, is_active: false },
    ],
    ['known', 'legacy', 'moved', 'missing', 'inactive'].map(account),
  )
  expect(customers.map((row) => [row.account_id, row.ledger_customer_id, row.assignments.map((a) => a.id)])).toEqual([
    ['known', 3, [5, 1]],
    ['legacy', 9, [10]],
    ['moved', null, []],
    ['missing', null, []],
  ])
})

// @vitest-environment node
import { expect, it } from 'vitest'
import { accountPricing, scopedPriceList } from '../supabase/functions/uzi-erp-customers/directory-pricing'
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

it('isolates linked categories and rolls over only the effective sheets at Tashkent midnight', () => {
  const base = { status: 'active', account_name: 'Buyer', company_name: '', inn: '', account_type: '1_public' }
  const links = [
    { ...base, id: 'parent', parent_id: null, uzi_erp_category_key: 'B' },
    { ...base, id: 'other', parent_id: null, uzi_erp_category_key: 'A' },
    { ...base, ...account('known') },
    { ...base, ...account('moved') },
    { ...base, ...account('different'), parent_id: 'other' },
  ]
  const customers = [
    { ...customer, id: 'known', ledger_customer_id: 3 },
    { ...customer, id: 'moved', category: 'A', ledger_customer_id: 9 },
    { ...customer, id: 'different', category: 'A', ledger_customer_id: 9 },
  ]
  const data = {
    ...catalog,
    assignments: [
      { ...assignment, id: 1, customer_id: 9, table_id: 1 },
      { ...assignment, id: 2, customer_id: 3, table_id: 2 },
      { ...assignment, id: 3, customer_id: 3, table_id: 3, valid_from: '2026-12-15' },
    ],
    tables: [1, 2, 3].map((id) => ({ id, no: 'N' + id })),
    prices: [1, 2, 3].map((table_id) => ({ table_id, product: '12P', kind: '标准', value: table_id })),
  }
  const get = (id: string, at = '2026-12-14T19:00:00Z') =>
    scopedPriceList(data, customers, links, { role: 'fin_customer', account_id: id }, new Date(at))
  expect(get('parent')?.accounts.map((a) => a.id)).toEqual(['known'])
  expect(get('parent')?.prices.map((p) => p.value)).toEqual([3])
  expect(get('known', '2026-12-14T18:59:59Z')?.prices.map((p) => p.value)).toEqual([2])
  expect(get('known', '2026-12-14T18:59:59Z')?.accounts[0]?.sheets[0]?.trends).toEqual([
    { code: '12P', points: [{ from: '2026-01-01', no: 'N2', value: 2 }] },
  ])
  expect(get('known')?.accounts[0]?.sheets[0]?.trends).toEqual([
    {
      code: '12P',
      points: [
        { from: '2026-01-01', no: 'N2', value: 2 },
        { from: '2026-12-15', no: 'N3', value: 3 },
      ],
    },
  ])
  const result = scopedPriceList(
    data,
    customers,
    links,
    { role: 'customer', account_id: 'known' },
    new Date('2026-12-16'),
    [
      {
        valid_from: '2026-05-01',
        overwrites: [
          { table_id: 2, old: { '标准|12P': 1, '原价|12P': 1.5, '标准|hidden': 99 }, new: { '标准|12P': 2 } },
        ],
      },
      { valid_from: '2026-12-16', overwrites: [{ table_id: 2, old: { '标准|12P': 2 }, new: { '标准|12P': 66 } }] },
    ],
  )
  expect(result?.accounts[0]?.sheets[0]?.trends).toEqual([
    {
      code: '12P',
      points: [
        { from: '2026-01-01', no: 'N2', value: 1.5, invoice: 1, cash: 0.5 },
        { from: '2026-05-01', no: 'N2', value: 2 },
        { from: '2026-12-15', no: 'N3', value: 3 },
      ],
    },
  ])
  const sameDay = scopedPriceList(
    { ...data, assignments: data.assignments.map((a) => ({ ...a, order_id: a.id === 3 ? 3 : null })) },
    customers,
    links,
    { role: 'customer', account_id: 'known' },
    new Date('2026-12-16'),
    [
      {
        id: 2,
        no: 'prior',
        valid_from: '2026-12-15',
        overwrites: [{ table_id: 3, old: { '标准|12P': 999 }, new: { '标准|12P': 1 } }],
      },
      { id: 3, no: 'bind', valid_from: '2026-12-15' },
      {
        id: 4,
        no: 'edit',
        valid_from: '2026-12-15',
        overwrites: [{ table_id: 3, old: { '标准|12P': 1 }, new: { '标准|12P': 3 } }],
      },
    ],
  )
  expect(sameDay?.accounts[0]?.sheets[0]?.trends[0]?.points.map((p) => [p.order, p.value])).toEqual([
    [undefined, 2],
    ['bind', 1],
    ['edit', 3],
  ])
  expect(get('moved')).toBeNull()
  expect(get('different')?.prices.map((p) => p.value)).toEqual([1])
  links[0].status = 'inactive'
  expect(get('known')).toBeNull()
})

// @vitest-environment node
import { it, expect, vi } from 'vitest'
import {
  ledgerDirectory,
  balanceRows,
  attachLedger,
  creditFor,
  platformPending,
} from '../supabase/functions/_shared/ledger-directory'
import { findLedgerCustomer } from '../supabase/functions/_shared/ledger-pricing'
import { normalizeInventory, readStock } from '../supabase/functions/_shared/ledger-inventory.mjs'
const uuid = 'a1111111-1111-4111-8111-111111111111'
const row = { id: 8, category: 'Group', name: 'A', account: '现金美金', use_status: '在用' }
const directory = ledgerDirectory(JSON.stringify({ 8: uuid }))
const customer = directory.convert([row])[0]!
it('retains approved identities and never uses a name to override a Ledger id', () => {
  expect(customer.id).toBe(uuid)
  const [other] = directory.convert([{ ...row, id: 9, use_status: '停用' }])
  expect(other?.id).not.toBe(uuid)
  expect(other?.is_active).toBe(false)
  expect(findLedgerCustomer(customer, [{ ...row, id: 9, check_mode: '' }])).toBeNull()
  expect(findLedgerCustomer(customer, [{ ...row, name: 'B', check_mode: '' }])?.id).toBe(8)
  expect(() => ledgerDirectory(JSON.stringify({ 8: uuid, 9: uuid }))).toThrow()
  expect(() => directory.convert([row, row])).toThrow()
})
it('only exposes scoped balances, uses signed shared credit and deducts open local orders once', async () => {
  const lines = [{ account_id: 'p', currency: 'USD', order_items: [{ unit_price: 2, line_total: 20 }] }]
  const q: any = { select: () => q, in: () => q, order: () => q, range: () => ({ data: lines, count: 1 }) }
  const pending = await platformPending({ from: () => q }, ['p'])
  const credits = [{ category: 'Group', customer_ids: [8, 9], available_usd: -2, credit_usd: -15 }]
  expect(creditFor(customer, credits, pending.get('p')!)).toMatchObject({ remaining_usd: -22, credit_usd: -15 })
  const accounts: any[] = [{ parent_id: 'p', uzi_erp_customer_id: uuid }]
  attachLedger(
    accounts,
    [customer],
    {
      credits,
      balances: [
        { customer_id: 8, balance: -5, currency: 'USD' },
        { customer_id: 9, balance: 320, currency: 'UZS' },
      ],
    },
    pending,
  )
  expect(accounts[0].balance).toBe(-5)
  expect(accounts[0].category_credit).not.toHaveProperty('customer_ids')
})
it('re-authenticates once on 401 but never retries a permission denial', async () => {
  const login = vi.fn(async () => ({ error: null }))
  const rpc = vi.fn().mockResolvedValueOnce({ error: {}, status: 401 }).mockResolvedValueOnce({ data: 'ok' })
  const client = { auth: { signInWithPassword: login }, rpc }
  expect(await readStock(client, {})).toBe('ok')
  expect(login).toHaveBeenCalledTimes(2)
  rpc.mockResolvedValueOnce({ status: 401, error: { code: '42501' } })
  await expect(readStock(client, {})).rejects.toThrow('42501')
  expect(rpc).toHaveBeenCalledTimes(3)
})
it('subtracts holds and orders once and refuses incomplete stock snapshots', () => {
  const item = { grade: '1级', model: 'A', now_boxes: 20, resv_boxes: 5, pend_boxes: 4 }
  const snapshot = { cutoff: '2026-12-10', rows: [item], colors: [{ model: 'A', color: 'red', b: 10, r: 5, p: 4 }] }
  expect(normalizeInventory(snapshot)[0].colors.map((x: any) => x.boxes)).toEqual([10, 1])
  expect(
    normalizeInventory({
      ...snapshot,
      colors: [
        { model: 'A', color: 'red', b: -3 },
        { model: 'A', color: 'blue', b: 14 },
      ],
    })[0].colors,
  ).toEqual([{ color_code: 'BLUE', stock_level: 1, boxes: 14 }])
  expect(() => normalizeInventory({ ...snapshot, rows: [{ ...item, pend_boxes: null }] })).toThrow()
})

it('keeps a fully reserved grade unavailable when the other grade has stock', () => {
  const item = { model: 'A', grade: '1级', now_boxes: 100, resv_boxes: 80, pend_boxes: 20 }
  const rows = [item, { ...item, grade: '2级', now_boxes: 462, resv_boxes: 0, pend_boxes: 0 }]
  const [product] = normalizeInventory({ rows, cutoff: '2026-12-10', colors: [{ model: 'A', color: 'D1', b: 0 }] })
  expect(product.colors).toEqual([{ color_code: '无色号', stock_level: 2, boxes: 462 }])
})

it('merges downgrade stock once, retaining the original second-grade conversion', () => {
  const item = { model: 'A', grade: '2级', spec: '600*600*3', now_boxes: 10, resv_boxes: 2, pend_boxes: 1 }
  const rows = [item, { ...item, model: 'A降级', grade: '1级', spec: '600*600*4' }]
  const result = normalizeInventory(
    { rows, cutoff: '2026-12-14', colors: [{ model: 'A降级', color: 'D1', b: 10 }] },
    new Map([['A降级', 'A']]),
  )
  expect(result).toMatchObject([{ model: 'A', conversion_rate_level2: 1.08, colors: [{ stock_level: 2, boxes: 14 }] }])
})
it('returns contract fields for public and export accounts and strips cash contracts at ingestion', () => {
  const extra = { company: 'Factory', cur_contract_no: 'N-21', cur_contract_on: '2026-10-01' }
  for (const account of ['开票公账', '出口美金']) {
    expect(directory.convert([{ ...row, ...extra, account }])[0]).toMatchObject({
      contract_company: 'Factory',
      contract_no: 'N-21',
      contract_date: '2026-10-01',
    })
  }
  const cash = directory.convert([{ ...row, ...extra }])[0]
  expect(cash).not.toHaveProperty('contract_company')
  expect(cash).not.toHaveProperty('contract_no')
})
it('scopes funds by the authenticated root, excludes unrelated or moved accounts and preserves missing values', () => {
  const customers = directory.convert([
    row,
    { ...row, id: 9, account: '开票公账', company: 'Factory' },
    { ...row, id: 10, category: 'Moved' },
    { ...row, id: 11 },
  ])
  const links: any[] = [
    { id: 'p', status: 'active', uzi_erp_category_key: 'Group' },
    ...customers.map((c) => ({
      parent_id: c.ledger_customer_id === 11 ? 'other' : 'p',
      id: 'sub' + c.ledger_customer_id,
      status: 'active',
      uzi_erp_customer_id: c.id,
    })),
  ]
  const balances = [
    { customer_id: 8, balance: -42, currency: 'USD' },
    { customer_id: 9, balance: 55, currency: 'USD' },
    { customer_id: 11, balance: 900, currency: 'USD' },
  ]
  for (const [role, account_id] of [
    ['customer', 'p'],
    ['fin_customer', 'sub8'],
    ['customer', 'sub8'],
  ] as const) {
    const visible = balanceRows(customers, balances, links, { role, account_id })
    expect(visible.map((x) => x.company)).toEqual(account_id === 'p' ? [null, 'Factory'] : [null])
    expect(visible.map((x) => x.id)).toEqual(account_id === 'p' ? [8, 9] : [8])
    expect(visible.map((x) => x.balance)).toEqual(account_id === 'p' ? [-42, null] : [-42])
  }
  expect(balanceRows(customers, balances, links, { role: 'admin', account_id: 'root' })).toHaveLength(4)
  links[0].uzi_erp_archived = true
  expect(() => balanceRows(customers, balances, links, { role: 'customer', account_id: 'p' })).toThrow()
})

it('matches funds to directory companies by identity even for same-name accounts', () => {
  const customers = directory.convert([
    { ...row, company: 'Hidden' },
    { ...row, id: 9, account: '开票公账', company: 'Factory A', tax_no: ' 001234567 ' },
    { ...row, id: 10, account: '出口美金', company: 'Factory B', tax_no: '0' },
  ])
  const accounts = customers.map((c) => ({ parent_id: 'p', uzi_erp_customer_id: c.id })).reverse() as Parameters<
    typeof attachLedger
  >[0]
  attachLedger(accounts, customers, null, new Map())
  const funds = balanceRows(customers, [], accounts, { role: 'admin', account_id: 'root' })
  expect(funds.map((r) => r.tax_number)).toEqual([null, '001234567', null])
  expect(funds.map((r) => r.company)).toEqual([null, 'Factory A', 'Factory B'])
  for (const account of accounts) {
    expect(account).toMatchObject({ contract_company: funds.find((r) => r.id === account.ledger_customer_id)?.company })
  }
})

it('projects only the authorization fields and keeps reading when the server caps the page size', async () => {
  const select = vi.fn(() => query)
  const query: any = {
    select,
    is: () => query,
    neq: () => query,
    order: () => query,
    range: vi.fn(async (from: number) => ({ data: [{ ...row, id: 8 + from }], count: 2 })),
  }
  const customers = await directory.read({ from: () => query }, undefined, true)
  expect(customers).toHaveLength(2)
  expect(select).toHaveBeenCalledWith('id,name,account,category,tax_no,use_status', { count: 'exact' })
  expect(query.range.mock.calls).toEqual([
    [0, 999],
    [1, 1000],
  ])
})

it('restricts only grid directory reads and keeps the existing inactive-state rules', async () => {
  const chain = {
    select: () => chain,
    is: () => chain,
    order: () => chain,
    neq: vi.fn().mockReturnThis(),
    range: async () => ({ data: [{ ...row, use_status: '未启用' }], count: 1 }),
  }
  const db = { from: () => chain }
  await directory.read(db)
  expect(chain.neq).not.toHaveBeenCalled()
  const scoped = await directory.read(db, undefined, true)
  expect(chain.neq).toHaveBeenCalledWith('use_status', '停用')
  expect(scoped[0]?.is_active).toBe(true)
})

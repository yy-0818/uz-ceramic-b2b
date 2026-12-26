import { expect, it } from 'vitest'
import type { Entry } from '../src/lib/financeHistory'
import { groupSales, historyInvoice } from '../src/lib/salesGrid'

it('sorts numeric lines across pages before grouping and matches filters on the same line', () => {
  const rows = Array.from({ length: 35 }, (_, i) => ({
    doc: 'S' + i,
    kind: 'sale',
    lines: [
      { model: 'A', boxes: 35 - i },
      { model: 'B', boxes: 100 },
    ],
  })) as Entry[]
  const sorted = groupSales(rows, { filters: { model: 'a' }, sort: 'boxes', desc: false }, () => undefined, 'en')
  expect(sorted.map((g) => g.r.doc)).toEqual(rows.map((r) => r.doc).reverse())
  const filtered = groupSales(rows, { filters: { boxes: '10.00', model: 'A' }, desc: false }, () => undefined, 'ru')
  expect(filtered.map((g) => g.r.doc)).toEqual(['S25'])
  expect(groupSales(rows, { filters: { boxes: '10', model: 'B' }, desc: false }, () => undefined, 'uz')).toEqual([])
})
it('keeps partial signatures distinct from signed and excludes returns', () => {
  const rows = [{ kind: 'sale' }, { kind: 'return' }] as Entry[]
  const result = groupSales(
    rows,
    { filters: { invoice: 'signing' }, desc: false },
    () => ({ status: 'signing', active: 2, signed: 1 }),
    'zh',
  )
  expect(result.map((g) => g.r.kind)).toEqual(['sale'])
})
it('separates adjustments, cash and exports from pending public sales', () => {
  const rows = ['S-差价', 'C', 'E', 'P', 'A', 'M'].map((doc, i) => ({
    doc,
    kind: 'sale',
    didoxApplicable: i !== 1 && i !== 2,
    lines: i === 4 ? [{ spec: '差价' }] : i === 5 ? [{ spec: '差价' }, { spec: '600' }] : [],
  })) as Entry[]
  const docs = (invoice: string) =>
    groupSales(rows, { filters: { invoice }, desc: false }, () => undefined, 'zh').map((x) => x.r.doc)
  expect(docs('—')).toEqual(['S-差价', 'C', 'E', 'A'])
  expect(docs('unknown')).toEqual(['P', 'M'])
})

it('only falls back for missing summaries and never treats partial signatures as complete', () => {
  const row = { kind: 'sale', doc: 'S' } as Entry
  expect(historyInvoice(row)).toBeUndefined()
  for (const didox of [
    null,
    {},
    { status: 'signed', active: 0, signed: 0 },
    { status: 'signed', active: 2, signed: 1 },
    { status: 'other', active: 1, signed: 0 },
  ]) {
    expect(historyInvoice({ ...row, didox })?.status).toBe('unknown')
  }
  const didox = { status: 'signing', active: 2, signed: 1 }
  expect(historyInvoice({ ...row, didox })).toEqual(didox)
  expect(historyInvoice({ ...row, doc: 'S-差价', didox })).toBeUndefined()
})

import { gridArgs } from '../supabase/functions/uzi-erp-customers/salesGrid'
it('maps Ledger P1 without accepting scope or hidden prices from clients', () => {
  const q = {
    filters: { invoice: '—', grade: 'L1', boxes: '>=10' },
    sort: 'model',
    desc: true,
    p_ids: [42],
    p_prices: true,
  }
  expect(gridArgs(q, false)).toEqual({
    p_filters: { invoice: 'not_applicable', grade: 'L1', boxes: '>=10' },
    p_mode: 'both',
    p_sort: 'model',
    p_desc: true,
  })
  expect(gridArgs({ ...q, sort: 'price' }, false)).toBeNull()
  expect(gridArgs({ ...q, filters: { usd: '10' } }, false)).toBeNull()
  expect(historyInvoice({ kind: 'sale', didoxApplicable: true } as Entry)?.status).toBe('unknown')
})

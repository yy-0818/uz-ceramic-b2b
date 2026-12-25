import { expect, it } from 'vitest'
import type { Entry } from '../src/lib/financeHistory'
import { groupSales } from '../src/lib/salesGrid'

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

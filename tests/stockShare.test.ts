import { it, expect } from 'vitest'
import {
  reservedColors,
  MissingShareRules,
  notifyReceipts,
  buildShare,
  shareGrants,
  report,
  validDay,
} from '../supabase/functions/_shared/stock-share'
const rows = ['A', 'A降级', 'B', 'C'].map((model) => ({
  model,
  grps: model === 'A' ? ['X', 'Y'] : [model],
  grade: '1级',
  now_boxes: 100,
  resv_boxes: 20,
  pend_boxes: 5,
}))
const rule = { no: 1, name: 'W', resv_cats: ['W客户'], grps: [{ g: 'Y', lv: '2级' }, { g: 'X' }, { g: 'B' }] }
const customer = { category: 'W1', recon_category: ' w 客户', use_status: '在用' }
const share = buildShare(
  rows,
  [rule, { ...rule, no: 2, name: 'private', resv_cats: [], grps: [{ g: 'C' }] }],
  [customer],
)
const moves = rows.map((row) => ({ ...row, color: ' d1 ', in_boxes: 21, out_boxes: 1 }))
const day = '2026-12-14'
const held = {
  model: 'B',
  grade: '优等品',
  color: 'D1',
  created_at: '2026-12-13T19:00:00Z',
  parent_id: null,
  customer: 'Other',
  boxes: 6,
}
const reservations = [
  held,
  { ...held, customer: 'W客户' },
  { ...held, parent_id: 9 },
  { ...held, color: 'D2' },
  { ...held, created_at: '2026-12-14T19:00:00Z' },
]
it('uses first group and reconciliation category, never display name or ambiguous categories', () => {
  expect(shareGrants(share)).toMatchObject([{ parents: ['W1'], models: { A: 2, B: 3 } }, { parents: [] }])
  expect(buildShare(rows, [rule], [customer, { ...customer, recon_category: 'different' }]).sheets[0].parents).toEqual(
    [],
  )
  expect(validDay(day)).toBe(true)
  expect(validDay('2026-02-29')).toBe(false)
})
it('folds downgraded SKUs and nets only new third party holds in the Tashkent day', () => {
  expect(report(share, rows, moves, reservations, day)[0]).toMatchObject({
    first: 75,
    second: 75,
    held: 6,
    count: 2,
    items: [
      { model: 'A', level: 2, boxes: 20, color: '' },
      { model: 'B', level: 1, color: 'D1', boxes: 14 },
    ],
  })
})
it('limits customer output to live matches intersected with database scope plus explicit extras', () => {
  const scope = { category: 'W1', levels: { A: 3, B: 0, C: 3 }, manual: {} }
  expect(report(share, rows, moves, reservations, day, scope)).toEqual([
    { items: [{ model: 'A', level: 2, color: '', boxes: 20 }] },
  ])
  expect(report(share, rows, moves, reservations, day, { ...scope, category: 'other' })).toEqual([{ items: [] }])
  expect(report(share, rows, moves, reservations, day, { ...scope, category: 'other', manual: { C: 3 } })).toEqual([
    { items: [{ model: 'C', level: 1, color: 'D1', boxes: 20 }] },
  ])
})

it('does not interpret a third grade receipt as the combined first and second grade mask', () => {
  const third = [moves[2], moves[1]].map((m) => ({ ...m, grade: '3级' }))
  const admin = report(share, rows, [...third, { ...third[0], in_boxes: 0, out_boxes: 5 }], [], day)
  expect(admin.slice(0, 2).every((s) => !s.items.length)).toBe(true)
  expect(admin[2]).toMatchObject({
    receiptOnly: true,
    items: [
      { model: 'B', color: 'D1', level: 3, boxes: 15 },
      { model: 'A降级', color: 'D1', level: 3, boxes: 20 },
    ],
  })
  const scope = { category: 'W1', levels: { A: 3, B: 3 }, manual: {} }
  expect(report(share, rows, third, [], day, scope)).toEqual([{ items: [] }])
})

it('distinguishes invisible rules from a valid allocation', () => {
  expect(() => buildShare(rows, [], [customer])).toThrow(MissingShareRules)
})

it('checks both sides of midnight and only dispatches visible movements after reservations', async () => {
  const source = {
    from(table: string) {
      const data =
        table === 'v_stock_moves'
          ? [...moves, { ...moves[2], grade: '3级', color: 'D3' }].map((m, id) => ({ ...m, src: 'in', id }))
          : [{ ...held, boxes: 30 }]
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        in() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        range() {
          return { data, count: data.length }
        },
      }
    },
  }
  const calls: any[] = []
  const scope = { category: 'W1', levels: { A: 2, B: 3, C: 0 }, manual: {} }
  const target = {
    rpc(name: string, args: any) {
      if (name === 'receipt_scopes') return { data: { west: scope, east: { ...scope, category: 'other' } } }
      calls.push(args)
      return { data: 1 }
    },
  }
  expect(await notifyReceipts(source, target, share, '2026-12-14T19:02:00Z')).toBe(2)
  expect(calls.map((c) => c.p_day)).toEqual(['2026-12-15', day])
  expect(calls[1].p_batches).toMatchObject([
    { parent: 'west', items: [{ model: 'A', level: 2, movement: '["in",1]' }] },
  ])
})

it('shows sellable stock separately and caps holds by shade and grade across overlapping sheets', () => {
  const stock = [
    { ...rows[2], now_boxes: 100, resv_boxes: 130, pend_boxes: 0 },
    { ...rows[2], grade: '2级', now_boxes: 50, resv_boxes: 60, pend_boxes: 0 },
  ]
  const rules = buildShare(stock, [rule, { ...rule, no: 20, resv_cats: [] }], [customer])
  const result = report(
    rules,
    stock,
    [],
    [
      { ...held, customer: 'W客户', boxes: 100 },
      { ...held, customer: 'W客户', grade: '2级', boxes: 60 },
    ],
    day,
    undefined,
    [
      { model: 'B', color: 'D1', b: -40 },
      { model: 'B', color: 'D2', b: 10 },
    ],
  )
  expect(result[0]).toMatchObject({ first: 10, second: 0, held: 110, count: 1 })
  expect(result[1]).toMatchObject({ first: 10, second: 0, held: 0, count: 1, parents: [] })
})

it('keeps only the assigned owner, grade and model and counts overlapping sheets once', () => {
  const rules = buildShare(rows, [rule, rule], [customer])
  const own = { ...held, customer: ' W 客户 ', color: ' d1 ' }
  const result = reservedColors(rules, [
    held,
    own,
    { ...own, model: 'A' },
    { ...own, model: 'C' },
    { ...own, model: 'A', grade: '2级' },
  ])
  expect([...result]).toEqual([
    ['B', [{ category: 'W1', owner: 'W客户', stock_level: 1, color_code: 'D1', boxes: 6 }]],
    ['A', [{ category: 'W1', owner: 'W客户', stock_level: 2, color_code: '无色号', boxes: 6 }]],
  ])
})

it('rejects missing reservation snapshots before replacement but accepts a confirmed empty list', () => {
  const rules = buildShare(rows, [rule], [customer])
  for (const invalid of [undefined, null, {}]) {
    expect(() => reservedColors(rules, invalid as never)).toThrow('Missing Ledger reservations array')
  }
  expect(reservedColors(rules, []).size).toBe(0)
})

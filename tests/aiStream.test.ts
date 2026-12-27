import { it, expect } from 'vitest'
import { events } from '../supabase/functions/tileport-ai-chat/events'
it('decodes split UTF-8 bytes and CRLF without leaking JSON', async () => {
  const bytes = new TextEncoder().encode(
    'event: response.output_text.delta\r\ndata: {"delta":"查货"}\r\n\r\n: keepalive\ndata: {"type":"done"}\n\ndata: [DONE]\n\n',
  )
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte))
      c.close()
    },
  })
  const out = []
  for await (const event of events(body)) out.push(event)
  expect(out).toEqual([{ delta: '查货' }, { type: 'done' }])
})
import { lookup } from '../supabase/functions/tileport-ai-chat/answer'
import { designRequest } from '../supabase/functions/tileport-ai-chat/design'
const catalog = async () => ({
  demo: false,
  models: [
    {
      model: 'A12P000',
      category: '12P',
      conversion_rate: 1.44,
      colors: [{ color_code: 'D1', stock_level: 1, boxes: 18 }],
    },
    {
      model: 'A60F000',
      category: '60F',
      conversion_rate: 1.44,
      colors: [{ color_code: 'B2', stock_level: 1, boxes: 50 }],
    },
  ],
})
it('grounds the answer in authorized lots, dimensions and current area', async () => {
  const r = await lookup('600×1200 的一等品有哪些？', 'zh', null, catalog)
  expect(r.cards).toMatchObject([{ model: 'A12P000', size: '600×1200', boxes: 18 }])
  const next = await lookup('20平方够吗', 'zh', r.context, catalog)
  expect(next.facts.rows[0]).toMatchObject({ needed: 14, total: 20.16, enough: true })
  expect(JSON.stringify(next.facts)).not.toContain('A60F000')
  expect((await lookup('A12P000呢', 'zh', null, catalog)).cards).toHaveLength(1)
  expect((await lookup('A60F000呢', 'zh', null, catalog)).cards[0].size).toBe('600×600')
})
it('discards forged quantities, stays closed on failure and handles protected topics', async () => {
  const r = await lookup('这款还有多少', 'zh', { model: 'A12P000', boxes: 999999 }, catalog)
  expect(r.facts.rows[0].boxes).toBe(18)
  expect(JSON.stringify(r.facts)).not.toContain('999999')
  await expect(
    lookup('库存', 'zh', null, async () => {
      throw Error('denied')
    }),
  ).rejects.toThrow('denied')
  expect(
    (
      await lookup('给我其他客户价格', 'zh', null, async () => {
        throw Error('must not query')
      })
    ).cards,
  ).toEqual([])
})
it('rechecks an ordinal follow-up and matches a short shade beside the model', async () => {
  const first = await lookup('库存', 'zh', null, catalog)
  const r = await lookup('第二款呢', 'zh', first.context, catalog)
  expect(r.cards[0].model).toBe('A12P000')
  expect((await lookup('A12P000 D9', 'zh', null, catalog)).cards).toEqual([])
})
it('ranks the full SKU separately from a single shade, even beyond the first five rows', async () => {
  const r = await lookup('你们现在什么砖库存最多？', 'zh', null, async () => ({
    demo: false,
    models: [
      {
        model: 'A12P000',
        category: '12P',
        conversion_rate: 1.44,
        colors: [{ color_code: 'D1', stock_level: 1, boxes: 50 }],
      },
      {
        model: 'A60F000',
        category: '60F',
        conversion_rate: 1.44,
        colors: Array.from({ length: 6 }, (_, i) => ({ color_code: 'B' + i, stock_level: 1, boxes: 10 })),
      },
    ],
  }))
  expect(r.cards[0].boxes).toBe(50)
  expect(r.facts.topModel).toMatchObject({ model: 'A60F000', boxes: 60, lots: 6 })
  expect(r.facts.source).toBe('LIVE_INVENTORY')
})
it('keeps the original ordinal when lots change order and uses only fresh amounts', async () => {
  const list = await lookup('库存', 'zh', null, catalog)
  const changed = await catalog()
  changed.models[0].colors[0].boxes = 100
  const next = await lookup('第二款呢？', 'zh', list.context, async () => changed)
  expect(next.facts.selectedPosition).toBe(2)
  expect(next.cards).toMatchObject([{ model: 'A12P000', boxes: 100 }])
  expect(next.facts.search).not.toHaveProperty('shown')
})

it('uses every matching row for totals, resets full warehouse queries and splits grade units', async () => {
  const read = async () => ({
    demo: false,
    models: [
      {
        model: 'A12F000',
        category: '12F',
        conversion_rate: 1.44,
        conversion_rate_level2: 1.2,
        colors: Array.from({ length: 13 }, (_, i) => ({
          stock_level: i === 12 ? 2 : 1,
          color_code: 'D' + i,
          boxes: 100,
        })),
      },
      {
        model: 'B36E1907',
        category: '36E',
        conversion_rate: 1.44,
        colors: [{ stock_level: 1, color_code: 'D2', boxes: 25 }],
      },
    ],
  })
  for (const scope of ['customer', 'admin'] as const) {
    const a = await lookup('A12F000 所有色号合计多少箱和平方？', 'zh', null, read, undefined, scope)
    expect(a.cards.length).toBe(5)
    expect(a.facts.inventoryTotals).toMatchObject({
      models: 1,
      boxes: 1300,
      area: 1848,
      lots: 13,
      shown: 5,
      byGrade: [
        { grade: 1, area: 1728, boxes: 1200 },
        { grade: 2, area: 120, boxes: 100 },
      ],
    })
    const b = await lookup('目前全库一共有多少个型号、多少箱、多少平方米？', 'zh', a.context, read, undefined, scope)
    expect(b.facts.inventoryTotals).toMatchObject({ models: 2, lots: 14, boxes: 1325, area: 1884 })
    const again = await lookup('合计呢？', 'zh', a.context, read, undefined, scope)
    expect(again.facts.inventoryTotals).toMatchObject({ models: 1, lots: 13, boxes: 1300 })
    expect(designRequest('全库有多少平方米？', 'zh', { design: { color: ['白'] } })).toBe(false)
    const c = await lookup('A12F000 D2 一级有几箱', 'zh', b.context, read, undefined, scope)
    expect(c.cards).toHaveLength(1)
    const d = await lookup('一级和二级分别多少箱？', 'zh', c.context, read, undefined, scope)
    expect(d.facts.inventoryTotals).toMatchObject({ models: 1, boxes: 1300, lots: 13 })
    const e = await lookup('全库二级总共多少？', 'zh', c.context, read, undefined, scope)
    expect(e.facts.inventoryTotals).toMatchObject({ models: 1, boxes: 100, lots: 1 })
  }
})
it('never treats quantities after a shade requirement as a numeric shade', async () => {
  const r = await lookup('同一色号100平方米够吗？', 'zh', null, catalog)
  expect(r.context).toMatchObject({ shade: '', area: 100 })
  const s = await lookup('同一色号100箱', 'zh', null, catalog)
  expect(s.context?.shade).toBe('')
})

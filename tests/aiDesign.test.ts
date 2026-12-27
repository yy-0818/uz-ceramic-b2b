import { it, expect } from 'vitest'
import { designRequest, preferences, recommend } from '../supabase/functions/tileport-ai-chat/design'
import { lookup } from '../supabase/functions/tileport-ai-chat/answer'
import { classify } from '../src/lib/aiPilot'

const visual = {
  color: '浅灰',
  texture: '水泥纹',
  detail: '细腻雾纹',
  style: '现代简约',
  room: '卧室、客厅',
  hex: '#bbbbbb',
}
const models = ['I12J958', 'W12P511', 'A12P001', 'A12P002'].map((model, i) => ({
  model,
  category: '12J',
  conversion_rate: 1.44,
  visual: i === 3 ? null : i === 2 ? { ...visual, color: '米白' } : visual,
  colors: [
    { stock_level: 1, color_code: 'D1', boxes: 100 - i },
    { stock_level: 1, color_code: 'D2', boxes: 80 },
  ],
}))
const read = async () => ({ demo: false, models })
it('limits ranked suggestions to visible, visually matched single lots with sufficient stock', () => {
  const p = preferences({ color: ['浅灰', 'invented'], room: ['客厅'] })
  expect(p.color).toEqual(['浅灰'])
  expect(recommend(models, classify('35平', 'zh'), p).map((x) => x.model)).toEqual(['I12J958', 'W12P511'])
  expect(recommend(models, classify('150平', 'zh'), p)).toHaveLength(0)
  expect(recommend(models, classify('35平', 'zh'), { ...p, exclude: ['水泥'] })).toHaveLength(0)
  expect(recommend(models, classify('35平', 'zh'), p, 100)).toHaveLength(1)
})
it('re-reads a selection before suggesting a draft, never prepares in demo or for an excessive quantity', async () => {
  const a = await lookup('客厅35平', 'zh', null, read, { color: ['浅灰'] }, 'test')
  const b = await lookup('第二款要10箱，帮我下单', 'zh', a.context, read, undefined, 'test')
  expect(b.prepare).toBe(true)
  expect(b.cards).toMatchObject([{ model: 'W12P511', quantity: 10, orderable: true, shade: 'D1' }])
  for (const q of ['第二款要110箱下单', '第二款不下单', '第二款要10箱']) {
    expect((await lookup(q, 'zh', a.context, read, undefined, 'test')).prepare).toBe(false)
  }
  expect((await lookup('第二款要10箱下单', 'zh', a.context, read)).prepare).toBe(false)
  expect(
    (await lookup('第二款要10箱下单', 'zh', a.context, async () => ({ demo: true }), undefined, 'test')).prepare,
  ).toBe(false)
})
it('separates design questions from explicit stock, price and support requests', () => {
  for (const q of ['卧室想要暖一点', 'Подбери плитку для ванной', 'modern living room', 'kulrang plitka tavsiya'])
    expect(designRequest(q, 'zh', null)).toBe(true)
  for (const q of ['A12P001是什么颜色', '灰色砖价格', '客厅转人工']) expect(designRequest(q, 'zh', null)).toBe(false)
})
it('keeps customer checkout in the regular cart and product IDs outside model input', async () => {
  const r = await lookup(
    'I12J958 D1 要10箱下单',
    'zh',
    null,
    async () => ({ demo: false, models: [{ ...models[0], product_id: 'private-id' }] }),
    undefined,
    'customer',
  )
  expect(r.cards[0]).toMatchObject({ productId: 'private-id', rate: 1.44, quantity: 10 })
  expect(r.prepare).toBe(false)
  expect(JSON.stringify(r.facts)).not.toContain('private-id')
})
it('uses current staff inventory for read-only recommendations, even with order language', async () => {
  const readStaff = async () => ({ demo: false, models: models.map((p) => ({ ...p, product_id: 'hidden-id' })) })
  const a = await lookup('客厅35平', 'zh', null, readStaff, { color: ['浅灰'] }, 'admin')
  expect(a.cards).toHaveLength(2)
  expect(a.facts.rows[0].visual?.color).toBe('浅灰')
  const b = await lookup('第二款要10箱，帮我下单', 'zh', a.context, readStaff, undefined, 'admin')
  expect(b.cards).toMatchObject([{ model: 'W12P511', orderable: false, shade: 'D1' }])
  expect(b.prepare).toBe(false)
  expect(b.facts.checkout).toBeUndefined()
  expect(JSON.stringify(b)).not.toContain('hidden-id')
})

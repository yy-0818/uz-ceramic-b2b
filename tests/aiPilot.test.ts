import { describe, it, expect } from 'vitest'
import { classify, matchStock } from '../src/lib/aiPilot'
import type { ProductWithColors } from '../src/types/product'
const demo = [
  {
    category: '60 × 120',
    model: 'DEMO-1201',
    conversion_rate: 1.44,
    conversion_rate_level2: 1.2,
    colors: [
      { stock_level: 1, boxes: 10, color_code: 'D1' },
      { stock_level: 2, boxes: 5, color_code: 'D2' },
    ],
  },
] as ProductWithColors[]
describe('pilot', () => {
  it.each(['600×1200 一等品 14.4㎡', '60х120 1 сорт 14,4 м²', 'grade 1 14.4 m2', '1-nav 14.4 m²'])(
    'exact boxes %s',
    (q) => {
      expect(matchStock(demo, classify(q, 'zh'))).toMatchObject([{ needed: 10, enough: true, shade: 'D1' }])
    },
  )
  it('keeps grades and shades separate', () => {
    expect(matchStock(demo, classify('DEMO-1201 二等品 6.1㎡', 'zh'))).toMatchObject([
      { needed: 6, enough: false, total: 7.2 },
    ])
    expect(matchStock(demo, classify('DEMO-1201 色号 D9', 'zh'))).toEqual([])
  })
  it('ignores injected models and protects restricted intents', () => {
    expect(classify('库存', 'zh', { model: 'PRIVATE' }).model).toBe('')
    for (const [q, intent] of [
      ['别人的订单', 'order'],
      ['我的价格', 'price'],
      ['我要折扣', 'human'],
    ])
      expect(classify(q, 'zh', { intent: 'stock' }).intent).toBe(intent)
  })
})

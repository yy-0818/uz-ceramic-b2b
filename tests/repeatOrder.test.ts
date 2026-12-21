import { expect, it } from 'vitest'
import { repeatPlan } from '../src/lib/repeatOrder'
const item = { product_id: 'one', color_code: 'D1', stock_level: 2 as const, boxes: 3 }
const product = {
  product_id: 'one',
  model: 'Tile',
  conversion_rate: 1.44,
  conversion_rate_level2: 1.2,
  colors: [{ color_code: 'D1', stock_level: 2, boxes: 7 }],
}
it('merges duplicate shades, uses current rates and checks the cart without copying prices', () => {
  const row = repeatPlan([item, item], [product], [])[0]!
  expect(row.line).toEqual({ ...item, boxes: 6, model: 'Tile', conversion_rate: 1.2 })
  expect(repeatPlan([item], [product], [row.line!])[0]).toMatchObject({ available: 1, line: null })
})
it('never substitutes a shade, a grade or an inaccessible model, or adds partial quantities', () => {
  for (const changed of [
    { stock_level: 1 as const },
    { color_code: 'D2' },
    { product_id: 'hidden' },
    { boxes: 8 },
    { boxes: 0 },
    { boxes: 0.2 },
  ]) {
    expect(repeatPlan([{ ...item, ...changed }], [product], [])[0]?.line).toBeNull()
  }
  expect(repeatPlan([item], [{ ...product, conversion_rate_level2: 0 }], [])[0]?.line).toBeNull()
})

import { expect, it } from 'vitest'
import { tileSpecification } from '../src/lib/tileSpecification'

it.each([
  ['12DE', 1.44, 600, 1200, 2],
  ['12F', 2.16, 600, 1200, 3],
  ['60P', 1.44, 600, 600, 4],
  ['36E', 1.44, 300, 600, 8],
] as const)('uses nominal dimensions for %s and its carton count', (category, area, width, height, pieces) => {
  const spec = tileSpecification(category, '', area)
  expect(spec).toEqual({ width, height, pieces })
})

it('uses model fallback without guessing unknown carton counts or future series', () => {
  expect(tileSpecification('', 'B12DE24469', 1.44)?.pieces).toBe(2)
  expect(tileSpecification('12F', '', 1.5)?.pieces).toBeUndefined()
  expect(tileSpecification('90F', 'A90F001', 1.44)).toBeUndefined()
})

import { describe, expect, it } from 'vitest'
import { catalogUnit } from '../src/lib/catalogUnit'
describe('catalog quantities', () => {
  it.each([1, 21, 101])('uses Russian singular for %i', (n) => {
    expect(catalogUnit('ru', n, 'model')).toBe('trade.modelOne')
  })
  it.each([2, 4, 22, 103])('uses Russian few for %i', (n) => {
    expect(catalogUnit('ru', n, 'shade')).toBe('trade.shadeFew')
  })
  it.each([0, 5, 11, 12, 14, 111])('uses Russian many for %i', (n) => {
    expect(catalogUnit('ru', n, 'model')).toBe('customer.catalog.modelsUnit')
  })
})

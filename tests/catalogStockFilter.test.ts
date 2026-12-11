import { describe, expect, it } from 'vitest'
import { defaultStockFilter, matchesCatalogStock, parseStockRange, type StockPreset } from '@/lib/catalogStockFilter'

describe('catalog stock filters', () => {
  const boxes = [0, 1, 49, 50, 51, 99, 100, 101]
  it.each<[StockPreset, number[]]>([
    ['inStock', [1, 49, 50, 51, 99, 100, 101]],
    ['all', boxes],
    ['upTo50', [1, 49, 50]],
    ['from50', [50, 51, 99, 100, 101]],
    ['from100', [100, 101]],
  ])('%s includes the correct boundary values', (preset, expected) => {
    expect(boxes.filter((value) => matchesCatalogStock(value, { ...defaultStockFilter(), preset }))).toEqual(expected)
  })

  it('supports inclusive custom ranges, one-sided bounds, and zero stock', () => {
    const match = (min: number | null, max: number | null) =>
      boxes.filter((value) => matchesCatalogStock(value, { preset: 'custom', min, max }))
    expect(match(50, 100)).toEqual([50, 51, 99, 100])
    expect(match(0, 0)).toEqual([0])
    expect(match(null, 50)).toEqual([0, 1, 49, 50])
    expect(match(100, null)).toEqual([100, 101])
  })

  it('rejects invalid input and keeps open-ended limits', () => {
    expect(parseStockRange('50', '100')).toEqual({ min: 50, max: 100 })
    expect(parseStockRange('', '0')).toEqual({ min: null, max: 0 })
    expect(parseStockRange('100', '')).toEqual({ min: 100, max: null })
    for (const [min, max] of [
      ['', ''],
      ['51', '50'],
      ['-1', '50'],
      ['1.5', '50'],
      ['abc', ''],
      ['Infinity', ''],
      ['9007199254740992', ''],
    ]) {
      expect(parseStockRange(min, max)).toBeNull()
    }
  })
})

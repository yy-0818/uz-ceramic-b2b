export type StockPreset = 'inStock' | 'all' | 'upTo50' | 'from50' | 'from100' | 'custom'

export interface CatalogStockFilter {
  preset: StockPreset
  min: number | null
  max: number | null
}

export function defaultStockFilter(): CatalogStockFilter {
  return { preset: 'inStock', min: null, max: null }
}

export function matchesCatalogStock(boxes: number, filter: CatalogStockFilter): boolean {
  if (!Number.isFinite(boxes)) return false
  switch (filter.preset) {
    case 'all':
      return true
    case 'inStock':
      return boxes > 0
    case 'upTo50':
      return boxes > 0 && boxes <= 50
    case 'from50':
      return boxes >= 50
    case 'from100':
      return boxes >= 100
    case 'custom':
      return boxes >= (filter.min ?? 0) && (filter.max === null || boxes <= filter.max)
  }
}

/** Blank bounds are open-ended; malformed or reversed ranges are rejected. */
export function parseStockRange(minText: string, maxText: string): Pick<CatalogStockFilter, 'min' | 'max'> | null {
  const parse = (text: string) => {
    if (!text.trim()) return null
    if (!/^\d+$/.test(text.trim())) return NaN
    const value = Number(text)
    return Number.isSafeInteger(value) ? value : NaN
  }
  const min = parse(minText)
  const max = parse(maxText)
  if ((min === null && max === null) || Number.isNaN(min) || Number.isNaN(max)) return null
  if (min !== null && max !== null && min > max) return null
  return { min, max }
}

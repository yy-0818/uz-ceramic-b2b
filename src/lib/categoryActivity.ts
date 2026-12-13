export interface Activity {
  as_of: string
  sale_days: number
  sales_usd: number
  receipts_usd: number
  last_sale: string | null
}
export function rankCategories(items: { name: string; count: number; activity?: Activity; last: string }[]) {
  const sample = items.flatMap((i) => (i.activity ? [i.activity] : []))
  const complete = sample.length > 0 && sample.every((a) => a.as_of === sample[0]!.as_of)
  // Empirical percentile among positive values; ties get the same share.
  function points(key: 'sale_days' | 'sales_usd' | 'receipts_usd', weight: number) {
    const values = sample.map((a) => a[key]).filter((x) => x > 0)
    return (v: number) => (v > 0 ? (weight * values.filter((x) => x <= v).length) / values.length : 0)
  }
  const frequency = points('sale_days', 30),
    sales = points('sales_usd', 30),
    receipts = points('receipts_usd', 25)
  return items
    .map((i) => {
      const a = complete ? i.activity : undefined
      if (!a) return { ...i, score: null }
      const days = a.last_sale ? (Date.parse(a.as_of) - Date.parse(a.last_sale)) / 86400000 : 90
      const score =
        frequency(a.sale_days) + sales(a.sales_usd) + receipts(a.receipts_usd) + 15 * Math.max(0, 1 - days / 90)
      return { ...i, score: Math.round(score * 10) / 10 }
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
}

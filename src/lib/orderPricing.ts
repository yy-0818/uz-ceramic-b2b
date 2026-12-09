import type { PriceSnapshot } from '../../supabase/functions/_shared/ledger-pricing'
export type { PriceSnapshot }

export interface PricedLine {
  product_id: string
  stock_level: number
  boxes: number
  m2_per_box: number
  unit_price: number | null
  line_total: number | null
  price_snapshot: PriceSnapshot
}
export interface PricingQuote {
  currency: 'USD'
  price_basis: 'm2'
  items: PricedLine[]
}

export function quotedTotal(items: { unit_price: number | null; line_total: number | null }[] = []): number | null {
  return items.length && items.every((i) => i.unit_price !== null && i.line_total !== null)
    ? Math.round(items.reduce((sum, i) => sum + Number(i.line_total), 0) * 100) / 100
    : null
}

export function orderMoney(value: number | null | undefined, currency = 'UZS', decimals = 2): string {
  if (value == null) return '—'
  return `${new Intl.NumberFormat('ru-RU', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value)} ${currency}`
}

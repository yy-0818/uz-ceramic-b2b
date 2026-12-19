import { useI18n } from './i18n'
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
  site_available?: boolean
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
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: Math.min(2, decimals),
    maximumFractionDigits: decimals,
  }).format(value)
  const amount = useI18n().locale.value === 'zh' ? formatted.replaceAll(',', '\u00a0') : formatted
  return `${amount} ${currency}`
}

// Stored prices and rounded line totals are USD. Convert each line before summing.
export type SalesRate = NonNullable<PriceSnapshot['sales_rate']>
export function displayValue(n: number, rate?: SalesRate, unit = false) {
  if (!rate) return n
  const scale = unit ? 10000 : 100
  const divisor = BigInt(scale) * 10000n
  const scaled = BigInt(Math.round(n * scale)) * BigInt(Math.round(rate.per_usd * 10000)) * 100n
  return Number((scaled + divisor / 2n) / divisor) / 100
}
export function displayTotal(
  lines: { unit_price: number | null; line_total: number | null }[] | undefined,
  rate?: SalesRate,
) {
  if (!rate) return quotedTotal(lines)
  return quotedTotal(
    lines?.map((i) => ({ ...i, line_total: i.line_total == null ? null : displayValue(i.line_total, rate) })),
  )
}
export function displayMoney(value: number | null, rate?: SalesRate, unit = false) {
  if (value == null) return '—'
  return orderMoney(displayValue(value, rate, unit), rate ? 'UZS' : 'USD', unit && !rate ? 4 : 2)
}

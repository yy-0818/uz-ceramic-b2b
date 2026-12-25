import type { Entry } from './financeHistory'
import { gradeLabel } from './shadeLabel'
import type { currentInvoice } from './fulfillment'
export type InvoiceSummary = {
  status: ReturnType<typeof currentInvoice>
  active: number
  signed: number
  unavailable?: boolean
}
export type SaleLine = Extract<Entry['lines'], unknown[]>[number]
export const columns = [
  'doc',
  'invoice',
  'day',
  'name',
  'model',
  'grade',
  'color',
  'spec',
  'boxes',
  'sqm',
  'price',
  'usd',
  'rate',
  'plate',
] as const
export type Column = (typeof columns)[number]
export type GridRule = { filters: Partial<Record<Column, string>>; sort?: Column; desc: boolean }
export function isAdjustment(r: Entry) {
  return (
    r.kind === 'sale' &&
    (r.doc?.trim().endsWith('-差价') ||
      (Array.isArray(r.lines) && r.lines.length > 0 && r.lines.every((l) => l.spec?.trim() === '差价')))
  )
}
export function needsDidox(r: Entry) {
  return r.kind === 'sale' && r.didoxApplicable !== false && !isAdjustment(r)
}
export function value(r: Entry, l: SaleLine | null, k: Column, invoice?: InvoiceSummary) {
  switch (k) {
    case 'invoice':
      if (!needsDidox(r)) return '—'
      if (invoice?.unavailable) return null
      return invoice?.status ?? 'unknown'
    case 'doc':
    case 'day':
    case 'name':
    case 'plate':
      return r[k]
    case 'grade':
      return gradeLabel(l?.grade)
    case 'usd':
    case 'boxes':
    case 'sqm':
      return l ? l[k] : r[k]
    default:
      return l?.[k]
  }
}
export function groupSales(
  rows: Entry[],
  rule: GridRule,
  status: (r: Entry) => InvoiceSummary | undefined,
  locale: string,
) {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const keys = Object.keys(rule.filters) as Column[]
  const { sort, desc } = rule
  const matches = rows.flatMap((r) => {
    const lines = Array.isArray(r.lines) && r.lines.length ? r.lines : [null]
    return lines
      .filter((l) =>
        keys.every((k) => {
          const raw = value(r, l, k, status(r))
          const filter = rule.filters[k]!
          if (typeof raw === 'number') return raw === Number(filter)
          return k === 'invoice' || k === 'day'
            ? String(raw) === filter
            : String(raw ?? '—')
                .toLowerCase()
                .includes(filter.toLowerCase())
        }),
      )
      .map((l) => ({ r, l, key: sort ? value(r, l, sort, status(r)) : null }))
  })
  if (sort)
    matches.sort((a, b) => {
      if (a.key == null || b.key == null) return Number(a.key == null) - Number(b.key == null)
      return (
        (desc ? -1 : 1) *
        (typeof a.key === 'number' && typeof b.key === 'number'
          ? a.key - b.key
          : collator.compare(String(a.key), String(b.key)))
      )
    })
  const groups: { r: Entry; lines: (SaleLine | null)[] }[] = []
  for (const { r, l } of matches) {
    const last = groups.at(-1)
    if (last?.r === r) last.lines.push(l)
    else groups.push({ r, lines: [l] })
  }
  return groups
}

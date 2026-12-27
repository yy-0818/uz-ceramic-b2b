import type { OrderRow } from '@/composables/useOrders'
import type { Entry, Result } from './financeHistory'
import { line } from '@/views/trade/model'
export function draftLines(row: Entry) {
  if (row.kind !== 'sale' || !Array.isArray(row.lines) || !row.lines.length) return []
  const result = []
  for (const l of row.lines) {
    if (l.spec === '差价') continue
    const grade = String(l.grade ?? '')
      .trim()
      .match(/^(?:L([12])|([12])级)$/i)
    if (!grade || !l.model?.trim() || !l.color?.trim() || !Number.isSafeInteger(l.boxes) || l.boxes <= 0) return []
    result.push(line(l.model.trim(), l.boxes, (grade[1] ?? grade[2]) === '2' ? 2 : 1, l.color.trim()))
  }
  return result
}
let transfer:
  { token: string; scope: string; title: string; lines: ReturnType<typeof draftLines>; until: number } | undefined
export function stage(scope: string, row: Entry) {
  return stageLines(scope, row.doc, draftLines(row))
}
export function stagePlatform(scope: string, order: Pick<OrderRow, 'order_no' | 'items'>) {
  const lines = []
  for (const item of order.items ?? []) {
    const model = item.product?.model?.trim()
    const level = item.stock_level
    if (!model || (level !== 1 && level !== 2) || !Number.isSafeInteger(item.boxes) || item.boxes <= 0) return
    lines.push(line(model, item.boxes, level, item.color_code?.trim()))
  }
  return stageLines(scope, order.order_no, lines)
}
function stageLines(scope: string, title: string, lines: ReturnType<typeof draftLines>) {
  if (!lines.length) return
  transfer = { token: crypto.randomUUID(), scope, title, lines, until: Date.now() + 60000 }
  return transfer.token
}
export function take(scope: string, token: unknown) {
  const x = transfer
  transfer = undefined
  if (x && x.scope === scope && token === x.token && Date.now() < x.until) return { title: x.title, lines: x.lines }
}
export function archiveStats(rows: Entry[]) {
  const seen = new Set<string>()
  const totals = { sales: 0, returns: 0, boxes: 0, returned: 0, area: 0, partial: false }
  for (const r of rows) {
    if (!['sale', 'return'].includes(r.kind)) continue
    const key = JSON.stringify([r.customer, r.kind, r.day, r.doc])
    if (seen.has(key)) {
      totals.partial = true
      continue
    }
    seen.add(key)
    const back = r.kind === 'return'
    if (back) totals.returns++
    else totals.sales++
    if (!Number.isFinite(r.boxes)) totals.partial = true
    else if (back) totals.returned += Math.abs(r.boxes!)
    else totals.boxes += Math.abs(r.boxes!)
    if (!back && Number.isFinite(r.sqm)) totals.area += Math.abs(r.sqm!)
    else if (!back) totals.partial = true
  }
  return totals
}
export function exactHistory(result: Result, model?: string) {
  if (!model) return result.rows
  return result.rows.flatMap((r) => {
    if (!Array.isArray(r.lines)) return []
    const lines = r.lines.filter(
      (l) => l.model?.trim().toUpperCase() === model.trim().toUpperCase() && l.spec !== '差价',
    )
    if (!lines.length) return []
    return [
      {
        ...r,
        lines,
        boxes: lines.every((l) => Number.isFinite(l.boxes)) ? lines.reduce((s, l) => s + l.boxes, 0) : undefined,
        sqm: lines.every((l) => Number.isFinite(l.sqm)) ? lines.reduce((s, l) => s + l.sqm, 0) : undefined,
      },
    ]
  })
}

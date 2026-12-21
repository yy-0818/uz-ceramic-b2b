import type { OrderRow } from '@/composables/useOrders'
import { historyStatus, salesDocument } from './orderProgress'

function active(o: OrderRow) {
  return historyStatus(o) !== 'cancelled' && o.parent_review !== 'rejected' && o.parent_review !== 'cancelled'
}
// A Didox signature alone doesn't confirm a shipment.
function shipped(o: OrderRow) {
  return o.status === 'shipped' || !!o.shipped_at || !!o.ledger_progress?.shipped_at
}
export function workspaceTasks(rows: OrderRow[], access: { admin: boolean; warehouse: boolean; parent?: string }) {
  const tasks: { review: OrderRow[]; ship: OrderRow[]; follow: OrderRow[] } = { review: [], ship: [], follow: [] }
  for (const row of rows) {
    if (!active(row) || shipped(row)) continue
    if (row.parent_review === 'pending' || row.ledger_progress?.review === 'pending') {
      if (access.parent && row.account_id === access.parent) tasks.review.push(row)
      continue
    }
    if (!access.admin) continue
    if (!row.ledger_progress && row.status === 'accounted') {
      if (access.warehouse) tasks.ship.push(row)
    } else if (salesDocument(row) || historyStatus(row) === 'accounted') {
      if (access.warehouse) tasks.ship.push(row)
    } else tasks.follow.push(row)
  }
  return tasks
}

export function purchaseSummary(rows: OrderRow[]) {
  const models = new Map<string, { model: string; boxes: number; orders: number; productId?: string }>()
  const months = new Map<string, number>()
  let boxes = 0,
    area = 0,
    count = 0,
    incomplete = false
  const monthFormat = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', timeZone: 'Asia/Tashkent' })
  for (const row of rows) {
    if (!active(row) || !shipped(row)) continue
    count++
    const seen = new Set<string>()
    if (!row.items?.length) incomplete = true
    for (const line of row.items ?? []) {
      const qty = Number(line.boxes)
      if (!(qty > 0 && Number.isFinite(qty))) {
        incomplete = true
        continue
      }
      boxes += qty
      const m2 = Number(line.m2_total) > 0 ? Number(line.m2_total) : qty * Number(line.m2_per_box)
      if (m2 > 0 && Number.isFinite(m2)) area += m2
      else incomplete = true
      const date = Date.parse(row.created_at)
      if (Number.isFinite(date)) {
        const month = monthFormat.format(date)
        months.set(month, (months.get(month) ?? 0) + qty)
      }
      const model = line.product?.model?.trim()
      if (!model) continue
      const item = models.get(model) ?? { model, boxes: 0, orders: 0, productId: line.product_id }
      // Never offer a shortcut if one model refers to multiple product records.
      if (item.productId !== line.product_id) item.productId = undefined
      item.boxes += qty
      if (!seen.has(model)) item.orders++
      seen.add(model)
      models.set(model, item)
    }
  }
  return {
    count,
    boxes,
    area,
    incomplete,
    models: [...models.values()].sort((a, b) => b.orders - a.orders || b.boxes - a.boxes).slice(0, 5),
    months: [...months].sort(([a], [b]) => b.localeCompare(a)).slice(0, 6),
  }
}

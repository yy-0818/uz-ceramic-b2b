import type { OrderRow } from '@/composables/useOrders'

type ProgressOrder = Pick<
  OrderRow,
  'status' | 'ledger_progress' | 'created_at' | 'accounted_at' | 'shipped_at' | 'parent_review'
>

export function salesDocument(row: ProgressOrder) {
  if (row.status === 'cancelled' || row.ledger_progress?.cancelled_by) return ''
  return row.ledger_progress?.doc?.trim() || ''
}

// The bridge maps converted_at to accounted_at. It is not a Didox signature time.
export function historyStatus(row: ProgressOrder) {
  const ledger = row.ledger_progress
  if (!ledger || row.status === 'cancelled') return row.status
  if (ledger.cancelled_by) return 'cancelled'
  if (ledger.invoice === 'signed') return 'accounted'
  if (row.status === 'shipped' || row.shipped_at) return 'shipped'
  return salesDocument(row) ? 'issued' : 'pending'
}

export function historyLabel(row: ProgressOrder) {
  const status = historyStatus(row)
  return status === 'issued' ? 'trade.issued' : 'orders.status.' + status
}

// Filter before pagination. Warehouse actions still use the original workflow status.
export function historyFilter(status: string) {
  const native = `and(ledger_progress.is.null,status.in.(${status}))`
  const open = 'ledger_progress->>status.neq.cancelled'
  const unsigned = 'or(ledger_progress->>invoice.is.null,ledger_progress->>invoice.neq.signed)'
  const unshipped = 'ledger_progress->>status.neq.shipped,ledger_progress->>shipped_at.is.null'
  if (status === 'accounted') return `${native},and(${open},ledger_progress->>invoice.eq.signed)`
  if (status === 'shipped')
    return `${native},and(${open},${unsigned},or(ledger_progress->>status.eq.shipped,ledger_progress->>shipped_at.not.is.null))`
  if (status === 'issued')
    return `and(${open},${unsigned},${unshipped},ledger_progress->>doc.not.is.null,ledger_progress->>doc.neq."")`
  if (status === 'pending,audited')
    return `${native},and(${open},${unsigned},${unshipped},or(ledger_progress->>doc.is.null,ledger_progress->>doc.eq.""))`
  return `${native},ledger_progress->>status.in.(${status})`
}

export function orderProgress(row: ProgressOrder) {
  if (
    row.status === 'cancelled' ||
    row.ledger_progress?.cancelled_by ||
    row.parent_review === 'rejected' ||
    row.parent_review === 'cancelled'
  )
    return []
  const doc = salesDocument(row)
  return [
    { key: 'orders.submitted', date: row.created_at, done: true },
    { key: 'trade.issued', doc, done: !!doc },
    { key: 'orders.status.shipped', date: row.shipped_at, done: row.status === 'shipped' || !!row.shipped_at },
    {
      key: 'orders.status.accounted',
      date: row.ledger_progress ? null : row.accounted_at,
      done: row.ledger_progress
        ? row.ledger_progress.invoice === 'signed'
        : row.status === 'accounted' || !!row.accounted_at || row.status === 'shipped',
    },
  ]
}

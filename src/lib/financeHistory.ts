import { invokeCustomerService } from '@/lib/customerDirectory'
type Line = {
  model: string
  grade: string
  color: string
  spec: string
  boxes: number
  sqm: number
  price?: number
  usd?: number
  rate?: number
}
import type { Statement } from '@/lib/statement'

export type Entry = {
  customer: number
  name: string
  currency: string
  doc: string
  origin?: string
  day: string
  kind: string
  didoxApplicable?: boolean
  didox?: unknown
  plate?: string
  boxes?: number
  sqm?: number
  amount?: number
  usd?: number
  running?: number
  matched?: boolean
  unsettled?: boolean
  lines?: Line[] | Statement
}
export type Result = {
  rows: Entry[]
  more: boolean
  accounts: { id: number; name: string }[]
  summary?: { balance: number; asOf: string; cutoff: string; opening: number; sales: number; received: number }
}

export type Query = { mode: string; customer?: number; start?: string; end?: string; search: string; page: number }
export function ledgerQuery(customer: number): Query {
  return { mode: 'ledger', customer, search: '', page: 1 }
}
// Owned by one balances view. Clear on identity, permissions or balance refresh.
export function createStatementReader() {
  type Cached = { until: number; request: Promise<Result>; value?: Result }
  const cache = new Map<string, Cached>()
  function cached(query: Query) {
    const hit = cache.get(JSON.stringify(query))
    return hit && hit.until > Date.now() ? hit : undefined
  }
  // b2b_history_v1 filters before paging. Only derive tabs from a complete set.
  function peek(query: Query): Result | undefined {
    if (!['posted', 'receipts', 'open'].includes(query.mode)) return cached(query)?.value
    const ledger = { ...query, mode: 'ledger', page: 1 }
    const first = cached(ledger)?.value
    if (!first) return cached(query)?.value
    const entries = [...first.rows]
    let part = first
    while (part.more) {
      ledger.page++
      const next = cached(ledger)?.value
      if (!next) return cached(query)?.value
      entries.push(...next.rows)
      part = next
    }
    const rows = entries.filter((r) =>
      query.mode === 'open'
        ? r.unsettled
        : query.mode === 'posted'
          ? ['sale', 'return'].includes(r.kind)
          : ['receipt', 'refund'].includes(r.kind),
    )
    const end = query.page * 25
    const slice = rows.slice(end - 25, end)
    return {
      ...first,
      more: rows.length > end,
      rows: query.mode === 'open' ? slice : slice.map((row) => ({ ...row, running: undefined, matched: undefined })),
    }
  }
  function read(query: Query) {
    const key = JSON.stringify(query)
    const ready = peek(query)
    if (ready) return Promise.resolve(ready)
    const hit = cached(query)
    if (hit) return hit.request
    const request = invokeCustomerService<Result>({ action: 'statement', ...query }).then((data) => {
      if (!Array.isArray(data.rows) || data.rows.some((row) => row.customer !== query.customer))
        throw Error('Invalid statement')
      const entry = cache.get(key)
      if (entry?.request === request) {
        entry.value = data
        entry.until = Date.now() + 20000
      }
      return data
    })
    if (cache.size >= 12) cache.delete(cache.keys().next().value!)
    cache.set(key, { until: Infinity, request })
    request.catch(() => {
      if (cache.get(key)?.request === request) cache.delete(key)
    })
    return request
  }
  return { read, peek, clear: () => cache.clear() }
}

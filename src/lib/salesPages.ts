import type { Query, Result } from './financeHistory'
import type { GridRule } from './salesGrid'

type ReadGrid = (q: Query, rule: GridRule) => Promise<Result | undefined>

// Prefer a single scoped query. Never mix offsets from the two pagination protocols.
export function postedPages(grid: ReadGrid, legacy: ReturnType<typeof salesPages>) {
  let useLegacy = false
  return async (q: Query, valid: () => boolean) => {
    if (q.page === 1 || !useLegacy) {
      const result = await grid(q, { filters: {}, desc: false })
      if (!valid()) throw Error('Expired request')
      if (result) {
        useLegacy = false
        return result
      }
      if (q.page !== 1) throw Error('Grid changed during paging')
      useLegacy = true
    }
    return legacy(q, valid)
  }
}

// Each Ledger stream is independently paged. Retain only offsets, never customer data.
export function salesPages(fetchPage: (q: Query) => Promise<Result>) {
  const offsets = new Map<number, number>()
  return async (q: Query, valid: () => boolean) => {
    const size = 25
    const sold = q.page === 1 ? 0 : offsets.get(q.page)
    if (sold == null) throw Error('Missing cursor')
    async function stream(mode: string, offset: number) {
      const page = Math.floor(offset / size) + 1,
        skip = offset % size
      const first = await fetchPage({ ...q, page, mode })
      const rows = first.rows.slice(skip)
      if (skip && first.more && valid()) {
        const next = await fetchPage({ ...q, page: page + 1, mode })
        return { rows: rows.concat(next.rows), more: next.more }
      }
      return { rows, more: first.more }
    }
    const [sales, returns] = await Promise.all([stream('sales', sold), stream('returns', (q.page - 1) * size - sold)])
    if (!valid()) throw Error('Expired request')
    const all = sales.rows
      .concat(returns.rows)
      .sort((a, b) => b.day.localeCompare(a.day) || b.doc.localeCompare(a.doc) || a.customer - b.customer)
    const rows = all.slice(0, size)
    if (q.page === 1) offsets.clear()
    offsets.set(q.page + 1, sold + rows.filter((r) => r.kind === 'sale').length)
    return { rows, more: all.length > size || sales.more || returns.more, accounts: [] }
  }
}

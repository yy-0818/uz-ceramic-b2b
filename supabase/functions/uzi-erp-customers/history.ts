import type { ErpCustomer, LocalAccount } from '../_shared/live-customers.ts'
import { validDay } from '../_shared/stock-share.ts'

export interface HistoryQuery {
  mode?: string
  customer?: number
  start?: string
  end?: string
  search?: string
  page?: number
}
export function historyParams(
  q: HistoryQuery,
  customers: ErpCustomer[],
  links: LocalAccount[],
  profile: { role: string; account_id: string },
  finance: boolean,
) {
  const mode = q.mode ?? (finance ? 'ledger' : 'orders')
  const modes = finance
    ? ['ledger', 'receipts', 'open', 'statements', 'posted']
    : ['orders', 'pending', 'void', 'sales', 'returns']
  if (
    !modes.includes(mode) ||
    !Number.isSafeInteger(q.page ?? 1) ||
    (q.page ?? 1) < 1 ||
    (q.page ?? 1) > 100000 ||
    (q.search != null && (typeof q.search !== 'string' || q.search.length > 80)) ||
    [q.start, q.end].some((v) => v != null && (typeof v !== 'string' || !validDay(v))) ||
    (q.start && q.end && q.start > q.end)
  )
    return null
  if (!['admin', 'customer', 'fin_customer'].includes(profile.role)) return null
  const admin = profile.role === 'admin'
  const active = links.filter((a) => a.status === 'active' && !a.legacy_retired_at && !a.uzi_erp_archived)
  const own = active.find((a) => a.id === profile.account_id)
  if (!admin && !own) return null
  const child = !admin && !!own?.parent_id
  const prices = !child || own?.can_view_prices === true
  if (finance && (!Number.isSafeInteger(q.customer) || (child && (!prices || own?.can_view_balance !== true))))
    return null
  const parents = new Map(active.filter((a) => !a.parent_id).map((a) => [a.id, a.uzi_erp_category_key]))
  const erp = new Map(
    customers
      .filter((c) => c.is_active && c.category && Number.isSafeInteger(c.ledger_customer_id))
      .map((c) => [c.id, c]),
  )
  const scoped = active.flatMap((a) => {
    if (!a.parent_id || (!admin && (child ? a.id !== own?.id : a.parent_id !== own?.id))) return []
    const c = erp.get(a.uzi_erp_customer_id ?? '')
    return c && parents.get(a.parent_id) === c.category ? [{ id: c.ledger_customer_id!, name: c.customer_name }] : []
  })
  const ids = [...new Set(scoped.filter((c) => q.customer == null || q.customer === c.id).map((c) => c.id))]
  if (!ids.length) return null
  return {
    accounts: scoped,
    args: {
      p_ids: ids,
      p_mode: mode,
      p_start: q.start ?? null,
      p_end: q.end ?? null,
      p_query: q.search?.trim() ?? '',
      p_page: q.page ?? 1,
      p_prices: prices,
    },
  }
}

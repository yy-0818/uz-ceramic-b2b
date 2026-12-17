import { findLedgerCustomer, pricingDate, type LedgerPricingData } from '../_shared/ledger-pricing.ts'
import type { ErpCustomer, LocalAccount } from '../_shared/live-customers.ts'

// Preserve source order, including duplicate rows, for the existing customer matcher.
function groupByCustomer<T>(rows: T[], customerId: (row: T) => number) {
  const groups = new Map<number, T[]>()
  for (const row of rows) {
    const id = customerId(row)
    const group = groups.get(id)
    if (group) group.push(row)
    else groups.set(id, [row])
  }
  return groups
}

/** Project one catalog snapshot onto the directory or the price configuration response. */
export function accountPricing(
  catalog: LedgerPricingData,
  customers: ErpCustomer[],
  accounts: Pick<LocalAccount, 'id' | 'parent_id' | 'uzi_erp_customer_id' | 'uzi_erp_archived'>[],
) {
  const customersById = new Map(customers.map((customer) => [customer.id, customer]))
  const ledgerById = groupByCustomer(catalog.customers, (row) => row.id)
  const assignmentsByCustomer = groupByCustomer(catalog.assignments, (row) => row.customer_id)
  return {
    codes: catalog.codes,
    tables: catalog.tables,
    prices: catalog.prices,
    customers: accounts.flatMap((account) => {
      if (!account.parent_id || account.uzi_erp_archived || !account.uzi_erp_customer_id) return []
      const live = customersById.get(account.uzi_erp_customer_id)
      if (!live?.is_active) return []
      // Legacy records lack a numeric id and still need the full name/category match.
      const candidates =
        live.ledger_customer_id == null ? catalog.customers : (ledgerById.get(live.ledger_customer_id) ?? [])
      const customer = findLedgerCustomer(live, candidates)
      return [
        {
          account_id: account.id,
          parent_id: account.parent_id,
          erp_customer_id: live.id,
          name: live.customer_name,
          category: live.category,
          account_level: live.account_level,
          ledger_customer_id: customer?.id ?? null,
          check_mode: customer?.check_mode ?? null,
          assignments: customer ? (assignmentsByCustomer.get(customer.id) ?? []) : [],
        },
      ]
    }),
  }
}

// Expose only comparable totals for currently visible series, never raw previous sheets.
function indexTotals(prices: LedgerPricingData['prices']) {
  const totals = new Map<number, Map<string, number>>()
  for (const p of prices) {
    if (!['标准', '原价'].includes(p.kind) || !(Number(p.value) > 0)) continue
    const table = totals.get(p.table_id) ?? new Map<string, number>()
    if (p.kind === '原价' || !table.has(p.product)) table.set(p.product, Number(p.value))
    totals.set(p.table_id, table)
  }
  return totals
}

export function scopedPriceList(
  catalog: LedgerPricingData,
  customers: ErpCustomer[],
  links: LocalAccount[],
  profile: { role: string; account_id: string },
  now = new Date(),
) {
  if (!['customer', 'fin_customer', 'admin'].includes(profile.role)) return null
  const date = pricingDate(now)
  const active = links.filter((a) => a.status === 'active' && !a.uzi_erp_archived && !a.legacy_retired_at)
  const own = active.find((a) => a.id === profile.account_id)
  const root = own?.parent_id ?? own?.id
  const parents = new Map(
    active
      .filter((a) => !a.parent_id && a.uzi_erp_category_key && (profile.role === 'admin' || a.id === root))
      .map((a) => [a.id, a.uzi_erp_category_key]),
  )
  const live = new Map(customers.filter((c) => c.is_active && c.ledger_customer_id != null).map((c) => [c.id, c]))
  const children = active.filter(
    (a) =>
      a.parent_id &&
      (profile.role === 'admin' || !own?.parent_id || a.id === own.id) &&
      parents.has(a.parent_id) &&
      live.get(a.uzi_erp_customer_id ?? '')?.category === parents.get(a.parent_id),
  )
  if (profile.role !== 'admin' && (!own || !parents.size || (own.parent_id && !children.includes(own)))) return null
  const assigned = accountPricing(catalog, customers, children).customers
  const totals = indexTotals(catalog.prices)
  const allowed = new Set<number>()
  const accounts = assigned.flatMap((a) => {
    if (a.check_mode !== '核价' || !a.ledger_customer_id) return []
    const current = new Map<string, (typeof a.assignments)[number]>()
    for (const row of a.assignments) {
      if (!row.valid_from || row.valid_from > date || !['1级', '2级'].includes(row.grade)) continue
      const key = row.grade + '|' + row.country
      const before = current.get(key)
      if (!before || before.valid_from < row.valid_from) current.set(key, row)
    }
    const sheets = [...current.values()].flatMap((row) => {
      const table = catalog.tables.find((t) => t.id === row.table_id)
      if (!table) return []
      allowed.add(table.id)
      const prior = a.assignments
        .filter(
          (r) => r.grade === row.grade && r.country === row.country && r.valid_from && r.valid_from < row.valid_from,
        )
        .sort((a, b) => a.valid_from.localeCompare(b.valid_from))
      const trends = []
      for (const [code, value] of totals.get(table.id) ?? []) {
        const points = []
        for (const r of prior) {
          const previous = totals.get(r.table_id)?.get(code)
          if (previous != null) points.push({ from: r.valid_from, value: previous })
        }
        if (points.length) trends.push({ code, points: [...points, { from: row.valid_from, value }] })
      }
      return [
        { trends, id: table.id, no: table.no, grade: Number(row.grade[0]), country: row.country, from: row.valid_from },
      ]
    })
    return sheets.length
      ? [{ id: a.account_id, category: a.category, name: a.name, level: a.account_level, sheets }]
      : []
  })
  const prices = catalog.prices
    .filter((p) => allowed.has(p.table_id) && ['标准', '原价', '处理', '特价'].includes(p.kind) && Number(p.value) > 0)
    .map((p) => ({ table: p.table_id, code: p.product, kind: p.kind, value: Number(p.value) }))
  return { date, accounts, prices }
}

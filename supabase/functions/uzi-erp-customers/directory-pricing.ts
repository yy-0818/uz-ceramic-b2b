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

type Snapshot = Record<string, number>
type Adjustment = {
  id?: number
  no?: string
  valid_from: string
  overwrites?: { table_id: number; old: Snapshot; new: Snapshot }[] | null
}
function parts(snapshot: Snapshot, code: string) {
  const base = Number(snapshot['标准|' + code])
  const total = Number(snapshot['原价|' + code])
  if (total > 0 && base > 0) return { value: total, invoice: base, cash: Math.round((total - base) * 10000) / 10000 }
  return total > 0 ? { value: total } : base > 0 ? { value: base } : null
}

export function scopedPriceList(
  catalog: LedgerPricingData,
  customers: ErpCustomer[],
  links: LocalAccount[],
  profile: { role: string; account_id: string },
  now = new Date(),
  changes: Adjustment[] = [],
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
  const snapshots = new Map<number, Snapshot>()
  const names = new Map(catalog.tables.map((t) => [t.id, t.no]))
  for (const p of catalog.prices) {
    if (!['标准', '原价'].includes(p.kind) || !(Number(p.value) > 0)) continue
    const snapshot = snapshots.get(p.table_id) ?? {}
    snapshot[p.kind + '|' + p.product] = Number(p.value)
    snapshots.set(p.table_id, snapshot)
  }
  const orderNos = new Map(changes.filter((c) => c.id != null).map((c) => [c.id, c.no]))
  const edits = changes
    .flatMap((c) => (c.overwrites ?? []).map((o) => ({ ...o, from: c.valid_from, order: c.no, id: c.id })))
    .filter((o) => o.from <= date && o.old && o.new)
    .sort((a, b) => a.from.localeCompare(b.from) || (a.id ?? 0) - (b.id ?? 0))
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
      // Split each binding at in-place adjustments. Never send complete historical sheets.
      const bindings = [...prior, row]
      const versions = bindings.flatMap((binding, i) => {
        const start = binding.valid_from,
          end = bindings[i + 1]?.valid_from
        const no = names.get(binding.table_id)
        if (!no || (end && end <= start)) return []
        // Only expose a same-day pre-edit price if this binding already existed at that event.
        const events = edits.filter(
          (e) =>
            e.table_id === binding.table_id &&
            (e.from > start ||
              (e.from === start && binding.order_id != null && e.id != null && e.id > binding.order_id)),
        )
        const initial = events[0]?.old ?? snapshots.get(binding.table_id)
        if (!initial) return []
        return [
          { from: start, no, snapshot: initial, order: orderNos.get(binding.order_id ?? undefined) },
          ...events
            .filter((e) => !end || e.from < end)
            .map((e) => ({ from: e.from, no, snapshot: e.new, order: e.order })),
        ]
      })
      const trends = []
      const currentSnapshot = snapshots.get(row.table_id) ?? {}
      for (const code of new Set(Object.keys(currentSnapshot).map((key) => key.slice(key.indexOf('|') + 1)))) {
        const points = versions.flatMap(({ from, no, snapshot, order }, i) => {
          const price = parts(i === versions.length - 1 ? currentSnapshot : snapshot, code)
          return price ? [{ from, no, order, ...price }] : []
        })
        // A fill or edit of a different series does not change this series.
        const distinct = points.filter((point, i) => {
          const prev = points[i - 1]
          return (
            !prev ||
            prev.no !== point.no ||
            prev.value !== point.value ||
            ('invoice' in prev ? prev.invoice : null) !== ('invoice' in point ? point.invoice : null)
          )
        })
        if (distinct.length) trends.push({ code, points: distinct })
      }
      return [
        { trends, id: table.id, no: table.no, grade: Number(row.grade[0]), country: row.country, from: row.valid_from },
      ]
    })
    const identity = live.get(a.erp_customer_id)
    const tax = identity?.tax_number?.trim()
    const inn = tax && !['-', '0', '无'].includes(tax) ? tax : null
    const company = a.account_level === 2 ? null : identity?.contract_company?.trim() || null
    return sheets.length
      ? [{ id: a.account_id, category: a.category, name: a.name, level: a.account_level, inn, company, sheets }]
      : []
  })
  const prices = catalog.prices
    .filter((p) => allowed.has(p.table_id) && ['标准', '原价', '处理', '特价'].includes(p.kind) && Number(p.value) > 0)
    .map((p) => ({ table: p.table_id, code: p.product, kind: p.kind, value: Number(p.value) }))
  return { date, accounts, prices }
}

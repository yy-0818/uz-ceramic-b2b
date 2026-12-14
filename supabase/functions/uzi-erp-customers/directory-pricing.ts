import { findLedgerCustomer, type LedgerPricingData } from '../_shared/ledger-pricing.ts'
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

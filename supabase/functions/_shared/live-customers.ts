export interface ErpCustomer {
  id: string
  category: string
  customer_name: string
  tax_number: string | null
  account_level: number
  is_active: boolean
}
export interface LocalAccount {
  id: string
  parent_id: string | null
  uzi_erp_customer_id?: string | null
  uzi_erp_category_key?: string | null
  account_name: string
  company_name: string
  account_type: string
  inn: string
  status: string
  [key: string]: unknown
}
const types = ['1_public', '2_cash', '3_export']

export function validateCustomers(rows: unknown[]): ErpCustomer[] {
  const ids = new Set<string>()
  return rows.map((value) => {
    const row = value as ErpCustomer
    if (
      !row ||
      !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(row.id) ||
      typeof row.category !== 'string' ||
      !row.category.trim() ||
      row.category.trim().length > 128 ||
      typeof row.customer_name !== 'string' ||
      !row.customer_name.trim() ||
      row.customer_name.trim().length > 128 ||
      (row.tax_number != null && (typeof row.tax_number !== 'string' || row.tax_number.trim().length > 32)) ||
      !Number.isInteger(row.account_level) ||
      ![1, 2, 3].includes(row.account_level) ||
      typeof row.is_active !== 'boolean' ||
      ids.has(row.id.toLowerCase())
    ) {
      throw new Error('UziERP 客户数据无效或 ID 重复，请检查来源数据')
    }
    ids.add(row.id.toLowerCase())
    return { ...row, id: row.id.toLowerCase(), category: row.category.trim(), customer_name: row.customer_name.trim() }
  })
}

/** Live ERP attributes override local identity rows; unavailable sources are
 * never silently replaced by stale local customer information. */
export function projectCustomers(customers: ErpCustomer[], identities: LocalAccount[]): LocalAccount[] {
  const byId = new Map(customers.map((row) => [row.id, row]))
  const byCategory = new Map<string, ErpCustomer[]>()
  for (const row of customers) {
    const group = byCategory.get(row.category) ?? []
    group.push(row)
    byCategory.set(row.category, group)
  }
  return identities.map((identity) => {
    const row = identity.parent_id ? byId.get(identity.uzi_erp_customer_id ?? '') : undefined
    const category = identity.uzi_erp_category_key ?? ''
    const group = identity.parent_id ? undefined : byCategory.get(category)
    if (!row && !group) return { ...identity, status: 'inactive', uzi_erp_archived: true, source: 'unavailable' }
    const inn = String(row?.tax_number ?? '').trim()
    return {
      ...identity,
      account_name: row?.customer_name ?? category,
      company_name: row?.customer_name ?? category,
      inn: ['', '-', '0', '无'].includes(inn) ? '-' : inn,
      account_type: row ? types[row.account_level - 1]! : '1_public',
      status: (row ? row.is_active : group!.some((customer) => customer.is_active)) ? 'active' : 'inactive',
      uzi_erp_archived: false,
      source: 'uzi_erp',
    }
  })
}

export function scopeCustomers(accounts: LocalAccount[], role: string, ownAccountId: string, includeArchived = false) {
  const staff = ['admin', 'checker', 'finance', 'warehouse'].includes(role)
  if (!staff && !['customer', 'fin_customer'].includes(role)) throw new Error('无客户资料访问权限')
  const own = accounts.find((account) => account.id === ownAccountId)
  const root = own?.parent_id ?? ownAccountId
  return accounts
    .filter((account) => {
      if (account.uzi_erp_archived && !(includeArchived && role === 'admin')) return false
      return staff || account.id === root || account.parent_id === root
    })
    .map((account) => {
      // Staff outside account administration only need display and identity data.
      // Do not expose other customers' login bindings or local financial details.
      if (role === 'admin') return account
      return {
        id: account.id,
        parent_id: account.parent_id,
        account_name: account.account_name,
        company_name: account.company_name,
        account_type: account.account_type,
        inn: account.inn,
        status: account.status,
        is_main: account.is_main,
        uzi_erp_customer_id: account.uzi_erp_customer_id,
        source: account.source,
        uzi_erp_archived: account.uzi_erp_archived,
      } as LocalAccount
    })
}

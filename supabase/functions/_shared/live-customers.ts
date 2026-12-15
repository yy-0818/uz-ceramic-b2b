export interface ErpCustomer {
  ledger_customer_id?: number
  use_status?: string
  contract_no?: string | null
  contract_company?: string | null
  contract_date?: string | null
  price_code?: string | null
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
  uzi_erp_archived?: boolean
  uzi_erp_category_key?: string | null
  account_name: string
  company_name: string
  account_type: string
  inn: string
  status: string
  login_email?: string | null
  user_id?: string | null
  legacy_retired_at?: string | null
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
      throw new Error('外部客户数据无效或 ID 重复，请检查来源数据')
    }
    ids.add(row.id.toLowerCase())
    return { ...row, id: row.id.toLowerCase(), category: row.category.trim(), customer_name: row.customer_name.trim() }
  })
}

/** Live Ledger attributes override local identity rows; unavailable sources are
 * never silently replaced by stale local customer information. */
export function projectCustomers(customers: ErpCustomer[], identities: LocalAccount[]): LocalAccount[] {
  identities = identities.filter((account) => !account.legacy_retired_at)
  const byId = new Map(customers.map((row) => [row.id, row]))
  const archivedParents = new Set(
    identities.filter((account) => !account.parent_id && account.uzi_erp_archived).map((account) => account.id),
  )
  const childByErpId = new Map(
    identities
      .filter(
        (account) =>
          account.parent_id &&
          account.uzi_erp_customer_id &&
          !account.uzi_erp_archived &&
          !archivedParents.has(account.parent_id),
      )
      .map((account) => [account.uzi_erp_customer_id!, account]),
  )
  const customersByParent = new Map<string, ErpCustomer[]>()
  for (const row of customers) {
    const parentId = childByErpId.get(row.id)?.parent_id
    if (!parentId) continue
    const group = customersByParent.get(parentId) ?? []
    group.push(row)
    customersByParent.set(parentId, group)
  }
  return identities.map((identity) => {
    if (identity.uzi_erp_archived || (identity.parent_id && archivedParents.has(identity.parent_id))) {
      return { ...identity, status: 'inactive', uzi_erp_archived: true, source: 'unavailable' }
    }
    const row = identity.parent_id ? byId.get(identity.uzi_erp_customer_id ?? '') : undefined
    const group = identity.parent_id ? undefined : customersByParent.get(identity.id)
    if (!row && !group) return { ...identity, status: 'inactive', uzi_erp_archived: true, source: 'unavailable' }
    const inn = String(row?.tax_number ?? '').trim()
    const currentCategories = [...new Set(group?.map((customer) => customer.category) ?? [])]
    const parentName =
      currentCategories.length === 1 ? currentCategories[0]! : (identity.uzi_erp_category_key ?? identity.account_name)
    return {
      ...identity,
      account_name: row?.customer_name ?? parentName,
      company_name: row?.customer_name ?? parentName,
      inn: ['', '-', '0', '无'].includes(inn) ? '-' : inn,
      account_type: row ? types[row.account_level - 1]! : '1_public',
      status: (row ? row.is_active : group!.some((customer) => customer.is_active)) ? 'active' : 'inactive',
      uzi_erp_archived: false,
      source: (row ?? group?.[0])?.ledger_customer_id ? 'ledger' : 'uzi_erp',
    }
  })
}

/**
 * Category labels are mutable Ledger attributes, while a B2B parent account may
 * own a login. Refuse changes that would split, merge, or silently remove a
 * login-bound customer's scope; an administrator must resolve those moves.
 */
export function validateIdentityTransitions(customers: ErpCustomer[], identities: LocalAccount[]): void {
  if (!customers.length) throw new Error('流水账返回空客户列表；为避免误归档，已停止身份同步')
  identities = identities.filter((account) => !account.legacy_retired_at)
  const identityByErpId = new Map(
    identities
      .filter((account) => account.parent_id && account.uzi_erp_customer_id)
      .map((account) => [account.uzi_erp_customer_id!, account]),
  )
  const incomingByParent = new Map<string, ErpCustomer[]>()
  const parentsByCategory = new Map<string, Set<string>>()
  const boundParents = new Map(
    identities
      .filter((account) => !account.parent_id && (account.user_id || account.login_email?.trim()))
      .map((account) => [account.id, account.account_name]),
  )

  for (const customer of customers) {
    const identity = identityByErpId.get(customer.id)
    if (!identity?.parent_id) continue
    const parentRows = incomingByParent.get(identity.parent_id) ?? []
    parentRows.push(customer)
    incomingByParent.set(identity.parent_id, parentRows)
    const categoryParents = parentsByCategory.get(customer.category) ?? new Set<string>()
    categoryParents.add(identity.parent_id)
    parentsByCategory.set(customer.category, categoryParents)
  }

  for (const [parentId, label] of boundParents) {
    const currentMembers = identities.filter(
      (account) => account.parent_id === parentId && account.uzi_erp_customer_id && !account.uzi_erp_archived,
    )
    const incomingMembers = incomingByParent.get(parentId) ?? []
    if (currentMembers.length && !incomingMembers.length) {
      throw new Error(`登录客户组“${label}”已不在流水账快照中；请管理员确认后再归档`)
    }
    const targetCategories = new Set(incomingMembers.map((customer) => customer.category))
    if (targetCategories.size > 1) {
      throw new Error(`登录客户组“${label}”被拆分到多个流水账类别；请管理员先确认登录范围`)
    }
    const incomingIds = new Set(incomingMembers.map((customer) => customer.id))
    const removedMember = currentMembers.find((account) => !incomingIds.has(account.uzi_erp_customer_id!))
    if (removedMember) {
      throw new Error(`登录客户组“${label}”中的流水账客户已移除；请管理员先确认登录范围`)
    }
  }

  for (const [category, parentIds] of parentsByCategory) {
    if (parentIds.size < 2) continue
    const bound = [...parentIds].find((parentId) => boundParents.has(parentId))
    if (bound) {
      throw new Error(`ERP 类别“${category}”合并了多个 B2B 客户组；请管理员先确认登录范围`)
    }
  }
}

export function scopeCustomers(accounts: LocalAccount[], role: string, ownAccountId: string, includeArchived = false) {
  const staff = ['admin', 'checker', 'finance', 'warehouse'].includes(role)
  if (!staff && !['customer', 'fin_customer'].includes(role)) throw new Error('无客户资料访问权限')
  const own = accounts.find((account) => account.id === ownAccountId)
  const root = own?.parent_id ?? ownAccountId
  return accounts
    .filter((account) => {
      if (account.legacy_retired_at) return false
      if (account.uzi_erp_archived && !(includeArchived && role === 'admin')) return false
      return staff || account.id === root || (own?.parent_id ? account.id === own.id : account.parent_id === root)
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

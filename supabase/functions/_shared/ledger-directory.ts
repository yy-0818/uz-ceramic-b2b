import { validateCustomers, type ErpCustomer, type LocalAccount } from './live-customers.ts'
import { readAll } from './ledger-price-service.ts'

const levels = ['开票公账', '现金美金', '出口美金']
const fields = 'id,name,account,category,tax_no,use_status,company,cur_contract_no,cur_contract_on,price_code'
export function ledgerDirectory(mapping: string) {
  // The UUID column is also referenced by historical orders. Keep approved UUIDs;
  // encode new numeric IDs in a dedicated namespace, never derive them from names.
  const entries = JSON.parse(mapping) as Record<string, string>
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw Error('客户关联格式错误')
  const reverse = new Map<string, number>()
  const prefix = 'b2b00000-0000-8000-8000-'
  for (const [key, uuid] of Object.entries(entries)) {
    if (
      !/^[1-9]\d*$/.test(key) ||
      !Number.isSafeInteger(Number(key)) ||
      typeof uuid !== 'string' ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uuid) ||
      uuid.startsWith(prefix) ||
      reverse.has(uuid)
    )
      throw Error('客户关联无效或重复')
    reverse.set(uuid, Number(key))
  }
  function convert(rows: any[]) {
    if (!rows.length) throw Error('流水账客户目录为空')
    return validateCustomers(
      rows.map((row) => {
        if (
          !Number.isSafeInteger(row.id) ||
          row.id <= 0 ||
          row.id >= 2 ** 48 ||
          !['在用', '未启用', '停用'].includes(row.use_status)
        )
          throw Error('流水账客户编号或状态无效')
        return {
          id: entries[row.id] ?? prefix + row.id.toString(16).padStart(12, '0'),
          ledger_customer_id: row.id,
          category: row.category,
          customer_name: row.name,
          tax_number: row.tax_no,
          account_level: levels.indexOf(row.account) + 1,
          is_active: row.use_status !== '停用',
          use_status: row.use_status,
          ...(row.account === '现金美金'
            ? {}
            : {
                contract_company: row.company?.trim() || null,
                contract_no: row.cur_contract_no?.trim() || null,
                contract_date: row.cur_contract_on || null,
              }),
          price_code: row.price_code,
        }
      }),
    )
  }
  async function read(source: any, uuid?: string, scopeOnly = false) {
    const id = uuid
      ? (reverse.get(uuid) ?? (uuid.startsWith(prefix) ? parseInt(uuid.slice(prefix.length), 16) : 0))
      : undefined
    if (uuid && !id) throw Error('客户尚未关联流水账编号')
    const rows = await readAll(
      () => {
        const columns = scopeOnly ? 'id,name,account,category,tax_no,use_status' : fields
        const query = source.from('customers').select(columns, { count: 'exact' }).is('deleted_at', null).order('id')
        // The grid intersects these rows with live TilePort links before reading any sales.
        // Preserve the existing 未启用 rule and leave full directory reads unchanged.
        if (scopeOnly) query.neq('use_status', '停用')
        return id ? query.eq('id', id) : query
      },
      scopeOnly ? 1000 : 500,
    )
    const result = convert(rows)
    if (uuid && (result.length !== 1 || result[0]?.id !== uuid)) throw Error('流水账客户身份已变化')
    return result
  }
  return { convert, read }
}

export async function financialSnapshot(source: any) {
  const [b, c] = await Promise.all([source.rpc('b2b_balances'), source.rpc('b2b_credit')])
  if (b.error || c.error || !Array.isArray(b.data) || !Array.isArray(c.data) || !b.data.length || !c.data.length)
    throw Error('流水账余额或授信不可用')
  // Optional aggregate must never block balances or pricing on older Ledger installations.
  let activity: any[] = []
  try {
    const result = await source.rpc('b2b_activity').abortSignal(AbortSignal.timeout(4000))
    const rows = result.data
    if (
      !result.error &&
      Array.isArray(rows) &&
      rows.length &&
      new Set(rows.map((r) => r.category)).size === rows.length &&
      rows.every(
        (r) =>
          typeof r.category === 'string' &&
          r.as_of === b.data[0].as_of &&
          Number.isInteger(r.sale_days) &&
          r.sale_days >= 0 &&
          r.sale_days <= 90 &&
          Number.isFinite(r.sales_usd) &&
          Number.isFinite(r.receipts_usd) &&
          (r.sale_days === 0
            ? r.last_sale === null
            : Date.parse(r.last_sale) <= Date.parse(r.as_of) &&
              Date.parse(r.as_of) - Date.parse(r.last_sale) < 90 * 86400000),
      )
    )
      activity = rows
  } catch {
    /* Fall back to last_ship. */
  }
  return { balances: b.data, credits: c.data, activity }
}

export function creditFor(row: ErpCustomer, credits: any[], pending: number | null) {
  const matches = credits.filter(
    (c) =>
      c.category === row.category && Array.isArray(c.customer_ids) && c.customer_ids.includes(row.ledger_customer_id),
  )
  const c = matches[0]
  if (matches.length !== 1 || c.available_usd == null || !Number.isFinite(Number(c.available_usd))) return null
  return {
    category: row.category,
    as_of: c.as_of,
    credit_usd: c.credit_usd,
    available_usd: c.available_usd,
    platform_pending_usd: pending,
    remaining_usd: pending === null ? null : Math.round((Number(c.available_usd) - pending) * 100) / 100,
  }
}

// Account directory and funds must display the same company for a given customer.
function accountCompany(customer: ErpCustomer) {
  return customer.account_level === 2 ? null : customer.contract_company?.trim() || null
}

// Only enrich already authorized account rows. Never return the source customer_ids.
export function attachLedger(
  accounts: LocalAccount[],
  customers: ErpCustomer[],
  finance: { balances: any[]; credits: any[] } | null,
  pending: Map<string, number | null>,
) {
  const byUuid = new Map(customers.map((row) => [row.id, row]))
  const balances = new Map(finance?.balances.map((b) => [b.customer_id, b]))
  for (const account of accounts) {
    if (account.uzi_erp_archived || !account.parent_id) continue
    const row = byUuid.get(account.uzi_erp_customer_id ?? '')
    if (!row?.ledger_customer_id) continue
    const b = balances.get(row.ledger_customer_id)
    const amount = pending.get(account.parent_id)
    Object.assign(account, {
      source: 'ledger',
      ledger_customer_id: row.ledger_customer_id,
      contract_company: accountCompany(row),
      contract_no: row.account_level === 2 ? null : row.contract_no,
      contract_date: row.account_level === 2 ? null : row.contract_date,
      price_code: row.price_code,
      use_status: row.use_status,
      balance: b?.currency === (row.account_level === 1 ? 'UZS' : 'USD') ? b.balance : null,
      balance_currency: b?.currency,
      balance_as_of: b?.as_of,
      last_ship: b?.last_ship,
      category_credit: creditFor(row, finance?.credits ?? [], amount === undefined ? 0 : amount),
    })
  }
}

export async function platformPending(admin: any, parents: string[]) {
  const result = new Map<string, number | null>()
  if (!parents.length) return result
  const orders = await readAll(() =>
    admin
      .from('orders')
      .select('id,account_id,currency,order_items(unit_price,line_total)', { count: 'exact' })
      .in('account_id', parents)
      .in('status', ['pending', 'audited', 'accounted'])
      .order('id'),
  )
  for (const order of orders) {
    const previous = result.get(order.account_id)
    const lines = order.order_items
    if (
      previous === null ||
      order.currency !== 'USD' ||
      !lines?.length ||
      lines.some((l: any) => l.unit_price == null || l.line_total == null)
    ) {
      result.set(order.account_id, null)
      continue
    }
    const cents = lines.reduce((sum: number, l: any) => sum + Math.round(Number(l.line_total) * 100), 0)
    result.set(order.account_id, (Math.round((previous ?? 0) * 100) + cents) / 100)
  }
  return result
}

// Use the authenticated profile and current B2B links, never a client-supplied group.
export function balanceRows(
  customers: ErpCustomer[],
  balances: any[],
  links: LocalAccount[],
  profile: { role: string; account_id: string },
) {
  let visible = customers
  if (profile.role !== 'admin') {
    if (!['customer', 'fin_customer'].includes(profile.role)) throw Error('无余额权限')
    const current = links.filter((a) => !a.uzi_erp_archived && !a.legacy_retired_at)
    const own = current.find((a) => a.id === profile.account_id)
    const parent = current.find((a) => a.id === (own?.parent_id ?? own?.id) && !a.parent_id)
    if (!own || !parent || parent.status !== 'active' || own.status !== 'active') throw Error('账户已停用')
    const linked = new Set(
      current
        .filter((a) => a.parent_id === parent.id && (!own.parent_id || a.id === own.id))
        .map((a) => a.uzi_erp_customer_id),
    )
    visible = customers.filter((c) => linked.has(c.id) && c.category === parent.uzi_erp_category_key)
  }
  const amounts = new Map(balances.map((b) => [b.customer_id, b]))
  if (amounts.size !== balances.length) throw Error('余额记录重复')
  return visible.map((c) => {
    const b = amounts.get(c.ledger_customer_id)
    const taxNumber = String(c.tax_number ?? '').trim()
    const currency = c.account_level === 1 ? 'UZS' : 'USD'
    const valid =
      b?.currency === currency &&
      b.balance != null &&
      String(b.balance).trim() !== '' &&
      Number.isFinite(Number(b.balance))
    return {
      id: c.ledger_customer_id,
      category: c.category,
      name: c.customer_name,
      company: accountCompany(c),
      tax_number: ['', '-', '0', '无'].includes(taxNumber) ? null : taxNumber,
      level: c.account_level,
      currency,
      balance: valid ? Number(b.balance) : null,
      as_of: valid ? b.as_of : null,
      last_ship: b?.last_ship ?? null,
      active: c.is_active,
    }
  })
}

import { validateCustomers, type ErpCustomer } from './live-customers.ts'

const PAGE_SIZE = 500
const MAX_CUSTOMERS = 50_000

/** PostgREST's exact count applies to the cursor-filtered result, not the whole table. */
export async function readCustomerSnapshot(
  origin: string,
  key: string,
  request: typeof fetch = fetch,
): Promise<ErpCustomer[]> {
  const customers: ErpCustomer[] = []
  let lastId = ''
  let expectedTotal: number | null = null
  for (;;) {
    const query = new URLSearchParams({
      select: 'id,category,tax_number,customer_name,account_level,is_active',
      order: 'id.asc',
      limit: String(PAGE_SIZE),
      ...(lastId ? { id: `gt.${lastId}` } : {}),
    })
    const response = await request(`${origin}/rest/v1/contract_customers?${query}`, {
      signal: AbortSignal.timeout(15_000),
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json', Prefer: 'count=exact' },
    })
    if (!response.ok) throw new Error(`UziERP 查询失败 (${response.status})`)
    const body = await response.json()
    if (!Array.isArray(body)) throw new Error('UziERP 客户响应格式错误')
    const countText = response.headers.get('content-range')?.split('/')[1]
    if (!countText || !/^\d+$/.test(countText)) throw new Error('UziERP 未提供完整客户总数，已停止同步')
    const remainingCount = Number(countText)
    const total = customers.length + remainingCount
    if (!Number.isSafeInteger(total) || total > MAX_CUSTOMERS) throw new Error('UziERP 客户数量超过读取上限')
    if (expectedTotal !== null && total !== expectedTotal)
      throw new Error('UziERP 客户数据在读取过程中发生变化，请重试同步')
    expectedTotal = total
    const batch = validateCustomers(body)
    for (const customer of batch) {
      if (lastId && customer.id <= lastId) throw new Error('UziERP 客户分页游标未递增')
      lastId = customer.id
    }
    customers.push(...batch)
    if (customers.length > expectedTotal) throw new Error('UziERP 客户快照数量不一致，已停止同步')
    if (customers.length === expectedTotal) return customers
    // A server-side row limit may be smaller than the requested page size.
    if (!batch.length) throw new Error('UziERP 客户快照不完整，已停止同步')
  }
}

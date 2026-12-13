// 与流水账 checkLine / ptAt 同口径。金额使用定点整数，单价美元/平方米，四位小数。
export interface LedgerCustomer {
  id: number
  name: string
  account: string
  check_mode: string
  tax_no?: string | null
  category?: string | null
}
export interface LedgerPricingData {
  customers: LedgerCustomer[]
  codes: { code: string; grp?: string }[]
  assignments: {
    id: number
    customer_id: number
    grade: string
    country: string
    table_id: number
    valid_from: string
  }[]
  tables: { id: number; no: string }[]
  prices: { table_id: number; product: string; kind: string; value: number | string }[]
}
export interface PriceSnapshot {
  version: 2
  captured_at: string
  pricing_date: string
  currency: 'USD'
  price_basis: 'm2'
  ledger_customer_id: number | null
  erp_customer_id?: string
  product_code: string | null
  grade: string
  kind: string | null
  country: string
  table_id: number | null
  table_no: string | null
  assignment_id: number | null
  valid_from: string | null
  unit_price: number | null
  total_price: number | null
  cash_price: number | null
  reason: string | null
}

export function pricingDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (name: string) => parts.find((p) => p.type === name)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function lineAmount(boxes: number, area: number, price: number | null): number | null {
  if (price === null) return null
  const scaled = BigInt(boxes) * BigInt(Math.round(area * 1000)) * BigInt(Math.round(price * 10000))
  return Number((scaled + 50000n) / 100000n) / 100
}

export function resolveLedgerPrice(
  data: LedgerPricingData,
  customerId: number | null,
  category: string | null,
  level: number,
  country = '',
  now = new Date(),
): PriceSnapshot {
  const customer = data.customers.find((c) => c.id === customerId)
  const parts = (category ?? '')
    .split(/[、;；,，]/)
    .map((p) => p.trim())
    .filter(Boolean)
  const productCode = parts[0] ?? null
  const kind = ['降级', '处理', '特价'].find((k) => parts.slice(1).some((p) => p.includes(k))) ?? '标准'
  const result: PriceSnapshot = {
    version: 2,
    captured_at: now.toISOString(),
    pricing_date: pricingDate(now),
    currency: 'USD',
    price_basis: 'm2',
    ledger_customer_id: customerId,
    product_code: productCode,
    grade: `${level}级`,
    kind,
    country,
    table_id: null,
    table_no: null,
    assignment_id: null,
    valid_from: null,
    unit_price: null,
    total_price: null,
    cash_price: null,
    reason: null,
  }
  const missing = (reason: string) => ({ ...result, reason })
  if (!customer) return missing('customer_unmapped')
  if (customer.check_mode !== '核价') return missing('customer_manual')
  if (!productCode || !data.codes.some((p) => p.code === productCode)) return missing('category_missing')
  if (![1, 2].includes(level)) return missing('grade_unknown')
  if (kind === '降级' && customer.account !== '现金美金') return missing('downgrade_account')
  const grade = kind === '降级' ? '2级' : result.grade
  // 空国家的通用表优先；有按国家分表时必须明确选择，不猜目的地。
  const at = (destination: string): LedgerPricingData['assignments'][number] | undefined =>
    data.assignments
      .filter(
        (a) =>
          a.customer_id === customer.id &&
          a.grade === grade &&
          a.country === destination &&
          a.valid_from <= result.pricing_date,
      )
      .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
  let assignment = at('')
  if (!assignment && kind !== '降级') assignment = country ? at(country) : undefined
  if (!assignment)
    return missing(
      data.assignments.some((a) => a.customer_id === customer.id && a.grade === grade && a.country)
        ? 'country_required'
        : 'table_missing',
    )
  const table = data.tables.find((t) => t.id === assignment.table_id)
  if (!table) throw new Error('流水账价格表响应不完整')
  Object.assign(result, {
    table_id: table.id,
    table_no: table.no,
    assignment_id: assignment.id,
    valid_from: assignment.valid_from,
    country: assignment.country,
  })
  const price = (k: string) => {
    const row = data.prices.find((p) => p.table_id === table.id && p.product === productCode && p.kind === k)
    if (!row) return null
    const value = Number(row.value)
    if (!Number.isFinite(value) || value <= 0) throw new Error('流水账单价无效')
    return value
  }
  result.unit_price = price(kind === '降级' ? '标准' : kind)
  if (result.unit_price === null) return missing('price_missing')
  const original = kind === '标准' ? price('原价') : null
  result.total_price = original ?? result.unit_price
  result.cash_price = original === null ? null : Math.round((original - result.unit_price) * 10000) / 10000
  return result
}

// 复用所选账户的实时资料定位已有客户—价格表关系，不再维护 B2B 价格绑定。
export function findLedgerCustomer(
  customer: { customer_name: string; account_level: number; category?: string; ledger_customer_id?: number },
  rows: LedgerCustomer[],
): LedgerCustomer | null {
  const account = ['开票公账', '现金美金', '出口美金'][customer.account_level - 1]
  if (customer.ledger_customer_id != null) {
    return (
      rows.find(
        (r) =>
          r.id === customer.ledger_customer_id && r.account === account && r.category?.trim() === customer.category,
      ) ?? null
    )
  }
  const matches = rows.filter((r) => r.account === account && r.name.trim() === customer.customer_name.trim())
  if (matches.length === 1) return matches[0]!
  const grouped = matches.filter((r) => r.category?.trim() === customer.category?.trim())
  return grouped.length === 1 ? grouped[0]! : null
}

import { pricingDate, type SalesRate } from './ledger-pricing.ts'
import {
  applyGroupPrice,
  resolveLedgerPrice,
  lineAmount,
  findLedgerCustomer,
  type LedgerPricingData,
} from './ledger-pricing.ts'

// Supabase clients are injected so endpoint tests exercise the same service without Deno/network.
export async function readAll(query: () => any, pageSize: 500 | 1000 = 500): Promise<any[]> {
  const rows: any[] = []
  let expected: number | null = null
  for (;;) {
    const { data, count, error } = await query().range(rows.length, rows.length + pageSize - 1)
    if (error) throw new Error(error.message)
    if (
      !Array.isArray(data) ||
      !Number.isSafeInteger(count) ||
      count > 100_000 ||
      (expected !== null && count !== expected)
    ) {
      throw new Error('价格资料响应不完整或读取期间发生变化，请重试')
    }
    expected = count
    rows.push(...data)
    if (rows.length === count) return rows
    if (!data.length || rows.length > count) throw new Error('价格资料分页不完整')
  }
}

export async function withLedger<T>(
  createClient: any,
  env: (key: string) => string | undefined,
  work: (source: any) => Promise<T>,
  deferCleanup?: (task: Promise<void>) => void,
): Promise<T> {
  const required = (key: string) => {
    const value = env(key)
    if (!value) throw new Error(`价格服务未配置：${key}`)
    return value
  }
  const url = required('LEDGER_SUPABASE_URL')
  if (new URL(url).protocol !== 'https:' || new URL(url).origin === new URL(required('SUPABASE_URL')).origin)
    throw new Error('流水账来源地址无效')
  const credentials = { email: required('LEDGER_INVENTORY_EMAIL'), password: required('LEDGER_INVENTORY_PASSWORD') }
  let reauth: Promise<string> | undefined
  const source: any = createClient(url, required('LEDGER_SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'ledger' },
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const send = (opts?: RequestInit) => fetch(input, { ...opts, signal: AbortSignal.timeout(15_000) })
        const response = await send(init)
        const endpoint = new URL(input instanceof Request ? input.url : input)
        if (
          response.status !== 401 ||
          endpoint.origin !== new URL(url).origin ||
          !endpoint.pathname.startsWith('/rest/v1/')
        )
          return response
        const body = await response
          .clone()
          .json()
          .catch(() => null)
        if (body?.code === '42501') return response
        // This client performs only Ledger reads. B2B writes run outside this callback.
        reauth ??= source.auth
          .signInWithPassword(credentials)
          .then(({ data }: any) => data?.session?.access_token ?? '')
        const token = await reauth
        if (!token) return response
        const headers = new Headers(init?.headers)
        headers.set('Authorization', 'Bearer ' + token)
        return send({ ...init, headers })
      },
    },
  })
  const { error } = await source.auth.signInWithPassword(credentials)
  if (error) throw new Error('流水账价格服务登录失败')
  try {
    return await work(source)
  } finally {
    // Only the grid opts in. The request owns this client and logout starts immediately.
    if (!deferCleanup) await source.auth.signOut({ scope: 'local' })
    else {
      const cleanup = Promise.resolve()
        .then(() => source.auth.signOut({ scope: 'local' }))
        .then((result) => {
          if (result?.error) console.warn('[sales-grid] logout failed')
        })
        .catch(() => console.warn('[sales-grid] logout failed'))
      try {
        deferCleanup(cleanup)
      } catch {
        await cleanup
      }
    }
  }
}

export async function readLedgerCatalog(source: any) {
  const [customers, codes, assignments] = await Promise.all([
    readAll(() =>
      source
        .from('customers')
        .select('id,name,account,category,check_mode', { count: 'exact' })
        .is('deleted_at', null)
        .order('id'),
    ),
    readAll(() => source.from('price_products').select('code,grp', { count: 'exact' }).order('sort').order('code')),
    readAll(() =>
      source
        .from('customer_ptables')
        .select('id,customer_id,order_id,grade,country,table_id,valid_from', { count: 'exact' })
        .is('deleted_at', null)
        .order('id'),
    ),
  ])
  const [tables, prices] = await Promise.all([
    readAll(() => source.from('ptables').select('id,no', { count: 'exact' }).order('id')),
    readAll(() =>
      source.from('ptable_prices').select('id,table_id,product,kind,value', { count: 'exact' }).order('id'),
    ),
  ])
  if (!customers.length || !codes.length) throw new Error('流水账客户或计价类别为空，请检查读取权限')
  return { customers, codes, assignments, tables, prices }
}

// Match ledger sales orders, never substitute the central bank or a fixed rate.
export async function readSalesRate(source: any, date: string): Promise<SalesRate> {
  const { data, error } = await source
    .from('sales_rates')
    .select('eff_date,per_usd')
    .lte('eff_date', date)
    .order('eff_date', { ascending: false })
    .limit(1)
  const row = data?.[0]
  const rate = Number(row?.per_usd)
  if (error || !row?.eff_date || row.eff_date > date || !Number.isFinite(rate) || rate <= 0)
    throw Error('SALES_RATE_UNAVAILABLE')
  return { per_usd: rate, eff_date: row.eff_date }
}

export async function quoteOrder(
  admin: any,
  source: any,
  caller: string,
  account: string,
  sub: string,
  items: unknown[],
  country = '',
  now = new Date(),
  selectedCustomer: {
    ledger_customer_id?: number
    id: string
    customer_name: string
    account_level: number
    category: string
  },
  pendingOnly = false,
  sitePrice = false,
) {
  // 先核对账户权限和商品可见性；类别和面积只接受数据库当前值。
  const { data: context, error } = await admin.rpc('ledger_price_order_context', {
    p_caller: caller,
    p_account: account,
    p_sub: sub,
    p_items: items,
  })
  if (error) throw new Error(error.message)
  if (context.erp_customer_id !== selectedCustomer.id) throw new Error('所选账户身份已变化，请重新选择')
  // A failed price read may be submitted for manual pricing, never as a zero-price sale.
  if (pendingOnly) {
    const empty: LedgerPricingData = { customers: [], codes: [], assignments: [], tables: [], prices: [] }
    return {
      currency: 'USD',
      price_basis: 'm2',
      items: context.items.map((item: any) => {
        const snapshot = resolveLedgerPrice(
          empty,
          selectedCustomer.ledger_customer_id ?? null,
          item.category,
          item.stock_level,
          country,
          now,
        )
        return {
          ...item,
          unit_price: null,
          line_total: null,
          price_snapshot: { ...snapshot, erp_customer_id: selectedCustomer.id, reason: 'pricing_unavailable' },
        }
      }),
    }
  }
  const customers = await readAll(() =>
    source
      .from('customers')
      .select('id,name,account,category,check_mode', { count: 'exact' })
      .eq(
        selectedCustomer.ledger_customer_id ? 'id' : 'name',
        selectedCustomer.ledger_customer_id ?? selectedCustomer.customer_name,
      )
      .eq('account', ['开票公账', '现金美金', '出口美金'][selectedCustomer.account_level - 1])
      .is('deleted_at', null)
      .order('id'),
  )
  const customer = findLedgerCustomer(selectedCustomer, customers)
  if (selectedCustomer.ledger_customer_id && !customer) throw Error('流水账客户身份已变化')
  const [codes, assignments, rules, salesRate] = await Promise.all([
    readAll(() => source.from('price_products').select('code,grp', { count: 'exact' }).order('code')),
    customer
      ? readAll(() =>
          source
            .from('customer_ptables')
            .select('id,customer_id,grade,country,table_id,valid_from', { count: 'exact' })
            .eq('customer_id', customer.id)
            .is('deleted_at', null)
            .order('id'),
        )
      : [],
    customer?.check_mode === '核价'
      ? readAll(() =>
          source
            .from('cust_grp_prices')
            .select('customer_id,grp,series,model_pre,grade,price,valid_from', { count: 'exact' })
            .eq('customer_id', customer.id)
            .is('deleted_at', null)
            .order('id'),
        )
      : [],
    selectedCustomer.account_level === 1 ? readSalesRate(source, pricingDate(now)).catch(() => undefined) : undefined,
  ])
  if (!codes.length) throw new Error('流水账计价类别为空，请检查来源权限')
  const tableIds = [...new Set(assignments.map((a) => a.table_id))]
  const [tables, prices] = tableIds.length
    ? await Promise.all([
        readAll(() => source.from('ptables').select('id,no', { count: 'exact' }).in('id', tableIds).order('id')),
        readAll(() =>
          source
            .from('ptable_prices')
            .select('id,table_id,product,kind,value', { count: 'exact' })
            .in('table_id', tableIds)
            .order('id'),
        ),
      ])
    : [[], []]
  const models = new Map<string, string>()
  const groups = new Map<string, string>()
  if (rules.length) {
    const ids = [...new Set<string>(context.items.map((item: any) => item.product_id))]
    for (let offset = 0; offset < ids.length; offset += 50) {
      const batch = ids.slice(offset, offset + 50)
      const { data: products, error } = await admin.from('products').select('id,model').in('id', batch)
      if (error || !products || products.length !== batch.length) throw Error('读取商品编号失败')
      for (const p of products) models.set(p.id, p.model.trim())
      const sourceProducts = await readAll(() =>
        source
          .from('products')
          .select('model,kd_cat', { count: 'exact' })
          .in(
            'model',
            products.map((p: any) => p.model),
          )
          .order('id'),
      )
      for (const p of sourceProducts)
        groups.set(
          p.model.trim(),
          String(p.kd_cat ?? '')
            .split('.')
            .pop() ?? '',
        )
    }
  }
  const data: LedgerPricingData = { customers, codes, assignments, tables, prices }
  return {
    site_available:
      customer?.check_mode === '核价' &&
      context.items.some((i: any) => i.stock_level === 1) &&
      assignments.some(
        (a) =>
          a.customer_id === customer.id &&
          a.grade === '1级' &&
          a.country === '工地' &&
          a.valid_from <= pricingDate(now),
      ),
    currency: 'USD',
    price_basis: 'm2',
    items: context.items.map((item: any) => {
      const snapshot = resolveLedgerPrice(
        data,
        customer?.id ?? null,
        item.category,
        item.stock_level,
        country,
        now,
        sitePrice,
      )
      const model = models.get(item.product_id)
      if (model && snapshot.country !== '工地') {
        if (!groups.has(model)) throw Error('流水账商品库存组缺失')
        applyGroupPrice(snapshot, rules, model, groups.get(model)!)
      }
      if (salesRate) snapshot.sales_rate = salesRate
      snapshot.erp_customer_id = selectedCustomer.id
      return {
        ...item,
        unit_price: snapshot.unit_price,
        line_total: lineAmount(item.boxes, Number(item.m2_per_box), snapshot.unit_price),
        price_snapshot: snapshot,
      }
    }),
  }
}

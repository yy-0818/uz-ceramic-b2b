import { resolveLedgerPrice, lineAmount, findLedgerCustomer, type LedgerPricingData } from './ledger-pricing.ts'

// Supabase clients are injected so endpoint tests exercise the same service without Deno/network.
export async function readAll(query: () => any): Promise<any[]> {
  const rows: any[] = []
  let expected: number | null = null
  for (;;) {
    const { data, count, error } = await query().range(rows.length, rows.length + 499)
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
): Promise<T> {
  const required = (key: string) => {
    const value = env(key)
    if (!value) throw new Error(`价格服务未配置：${key}`)
    return value
  }
  const url = required('LEDGER_SUPABASE_URL')
  if (new URL(url).protocol !== 'https:' || new URL(url).origin === new URL(required('SUPABASE_URL')).origin)
    throw new Error('流水账来源地址无效')
  const source = createClient(url, required('LEDGER_SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'ledger' },
    global: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
    },
  })
  const { error } = await source.auth.signInWithPassword({
    email: env('LEDGER_PRICING_EMAIL') ?? required('LEDGER_INVENTORY_EMAIL'),
    password: env('LEDGER_PRICING_PASSWORD') ?? required('LEDGER_INVENTORY_PASSWORD'),
  })
  if (error) throw new Error('流水账价格服务登录失败')
  try {
    return await work(source)
  } finally {
    await source.auth.signOut({ scope: 'local' })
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
        .select('id,customer_id,grade,country,table_id,valid_from', { count: 'exact' })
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

export async function quoteOrder(
  admin: any,
  source: any,
  caller: string,
  account: string,
  sub: string,
  items: unknown[],
  country = '',
  now = new Date(),
  selectedCustomer: { id: string; customer_name: string; account_level: number; category: string },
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
  const customers = await readAll(() =>
    source
      .from('customers')
      .select('id,name,account,category,check_mode', { count: 'exact' })
      .eq('name', selectedCustomer.customer_name)
      .eq('account', ['开票公账', '现金美金', '出口美金'][selectedCustomer.account_level - 1])
      .is('deleted_at', null)
      .order('id'),
  )
  const customer = findLedgerCustomer(selectedCustomer, customers)
  const [codes, assignments] = await Promise.all([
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
  const data: LedgerPricingData = { customers, codes, assignments, tables, prices }
  return {
    currency: 'USD',
    price_basis: 'm2',
    items: context.items.map((item: any) => {
      const snapshot = resolveLedgerPrice(data, customer?.id ?? null, item.category, item.stock_level, country, now)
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

// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { displayMoney, displayTotal } from '../src/lib/orderPricing'
import { confirmedLines } from '../src/lib/orderIntent'
import { quoteOrder, readAll, withLedger } from '../supabase/functions/_shared/ledger-price-service'

function sourceClient() {
  const rows: Record<string, any[]> = {
    customers: [{ id: 1, name: '客户', account: '现金美金', check_mode: '核价' }],
    cust_grp_prices: [],
    price_products: [{ code: '12F' }],
    customer_ptables: [{ id: 1, customer_id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' }],
    ptables: [{ id: 1, no: 'N01' }],
    ptable_prices: [{ id: 1, table_id: 1, product: '12F', kind: '标准', value: 6.2537 }],
  }
  const queries: Record<string, any>[] = []
  const source = {
    auth: { signInWithPassword: vi.fn(async () => ({ error: null })), signOut: vi.fn(async () => ({ error: null })) },
    from: vi.fn((table: string) => {
      const log: Record<string, any> = { table }
      queries.push(log)
      const query: any = {
        select: () => query,
        order: () => query,
        lte: (key: string, value: string) => {
          log[key] = value
          return query
        },
        limit: async () => ({ data: rows[table] }),
        is: () => query,
        eq: (key: string, value: unknown) => {
          log[key] = value
          return query
        },
        in: (key: string, value: unknown) => {
          log[key] = value
          return query
        },
        range: async () => ({ data: rows[table], count: rows[table]!.length, error: null }),
      }
      return query
    }),
  }
  return { source, rows, queries }
}
const context = {
  erp_customer_id: 'erp',
  items: [{ product_id: 'p', boxes: 100, stock_level: 1, m2_per_box: 1.44, category: '12F', color_code: null }],
}
const selectedCustomer = { id: 'erp', customer_name: '客户', account_level: 2, category: 'A客户' }
describe('价格服务的外部读取边界', () => {
  it('公账按销售汇率展示苏姆，保存美元原价，缺汇率保留原价，允许待报价', async () => {
    const e = sourceClient()
    e.rows.customers![0].account = '开票公账'
    e.rows.ptable_prices![0].value = 5.5
    e.rows.sales_rates = [{ eff_date: '2026-12-01', per_usd: '12000' }]
    const admin = { rpc: async () => ({ data: { ...context, items: [{ ...context.items[0], boxes: 51 }] } }) }
    const quote = () =>
      quoteOrder(admin, e.source, 'u', 'p', 's', [], '', new Date('2026-12-08T20:00Z'), {
        ...selectedCustomer,
        account_level: 1,
      })
    const result = await quote()
    const line = result.items[0]
    expect(line).toMatchObject({ unit_price: 5.5, line_total: 403.92 })
    expect(e.queries.find((q) => q.table === 'sales_rates')?.eff_date).toBe('2026-12-09')
    const rate = line.price_snapshot.sales_rate
    expect(displayMoney(line.unit_price, rate, true)).toBe('66,000.00 UZS')
    expect(displayTotal(result.items, rate)).toBe(4847040)
    expect(confirmedLines({ ...result, currency: 'USD', price_basis: 'm2' })[0]).toMatchObject({
      sales_rate: rate,
      unit_price: 5.5,
    })
    e.rows.sales_rates = []
    const noRate = await quote()
    expect(noRate.items[0].unit_price).toBe(5.5)
    expect(noRate.items[0].price_snapshot.sales_rate).toBeUndefined()
    const pending = await quoteOrder(admin, e.source, 'u', 'p', 's', [], '', new Date(), selectedCustomer, true)
    expect(pending.items[0]).toMatchObject({
      unit_price: null,
      line_total: null,
      price_snapshot: { reason: 'pricing_unavailable' },
    })
  })
  it('按来源库存组、最长有效前缀取专价，停用规则不会复活', async () => {
    const e = sourceClient()
    const base = {
      customer_id: 1,
      grp: '中鹏',
      series: '12F',
      grade: '1级',
      valid_from: '2026-01-01',
      price: 4.65,
      model_pre: 'A12F',
    }
    e.rows.cust_grp_prices = [
      base,
      { ...base, model_pre: 'A', price: 6 },
      { ...base, grp: '其他', price: 1 },
      { ...base, valid_from: '2026-12-10', price: null },
    ]
    e.rows.products = [{ model: 'A12F001', kd_cat: '销售部.中鹏' }]
    const admin = {
      rpc: async () => ({ data: context }),
      from: () => ({ select: () => ({ in: async () => ({ data: [{ id: 'p', model: 'A12F001' }] }) }) }),
    }
    const quote = async (day: string) =>
      (await quoteOrder(admin, e.source, 'u', 'p', 's', [], '', new Date(day), selectedCustomer)).items[0]
    expect(await quote('2026-12-09')).toMatchObject({ unit_price: 4.65, line_total: 669.6 })
    expect((await quote('2026-12-10')).unit_price).toBe(6)
  })
  it('按已有账户查表，再按数据库产品类别取价，不查询型号或绑定表，冻结价格表在指向之后读取', async () => {
    const e = sourceClient()
    const admin = { rpc: vi.fn(async () => ({ data: context, error: null })) }
    const result = await quoteOrder(
      admin,
      e.source,
      'user',
      'parent',
      'sub',
      [{ unit_price: 0.01 }],
      '',
      new Date('2026-12-08T10:00:00Z'),
      selectedCustomer,
    )
    expect(result.items[0].unit_price).toBe(6.2537)
    expect(result.items[0].line_total).toBe(900.53)
    expect(e.queries.find((q) => q.table === 'customers')?.name).toBe('客户')
    expect(e.queries.some((q) => q.table === 'products')).toBe(false)
    expect(e.queries.find((q) => q.table === 'ptable_prices')?.table_id).toEqual([1])
    expect(e.queries.findIndex((q) => q.table === 'customer_ptables')).toBeLessThan(
      e.queries.findIndex((q) => q.table === 'ptable_prices'),
    )
  })
  it('未授权明细在读价前被拒绝；账户类型变化保持待报价', async () => {
    const e = sourceClient()
    await expect(
      quoteOrder(
        { rpc: async () => ({ error: { message: '无权' } }) },
        e.source,
        'u',
        'p',
        's',
        [],
        '',
        new Date(),
        selectedCustomer,
      ),
    ).rejects.toThrow('无权')
    expect(e.source.from).not.toHaveBeenCalled()
    await expect(
      quoteOrder({ rpc: async () => ({ data: context }) }, e.source, 'u', 'p', 's', [], '', new Date(), {
        ...selectedCustomer,
        id: 'other-erp',
      }),
    ).rejects.toThrow('身份已变化')
  })
  it('新增型号只要同类别就直接共用价格，不需要源商品记录或绑定', async () => {
    const e = sourceClient()
    const batch = {
      ...context,
      items: [context.items[0], { ...context.items[0], product_id: 'brand-new-model', boxes: 2 }],
    }
    const result = await quoteOrder(
      { rpc: async () => ({ data: batch }) },
      e.source,
      'u',
      'p',
      's',
      [],
      '',
      new Date('2026-12-08T10:00:00Z'),
      selectedCustomer,
    )
    expect(result.items.map((i: any) => i.unit_price)).toEqual([6.2537, 6.2537])
    expect(e.queries.some((q) => q.table === 'products' || /price_links/.test(q.table))).toBe(false)
  })
  it('技术错误、缺少总数以及空计价资料均不会伪装成无价', async () => {
    await expect(readAll(() => ({ range: async () => ({ data: [], count: null }) }))).rejects.toThrow('不完整')
    await expect(readAll(() => ({ range: async () => ({ error: { message: 'timeout' } }) }))).rejects.toThrow('timeout')
    const e = sourceClient()
    e.rows.price_products = []
    await expect(
      quoteOrder(
        { rpc: async () => ({ data: context }) },
        e.source,
        'u',
        'p',
        's',
        [],
        '',
        new Date(),
        selectedCustomer,
      ),
    ).rejects.toThrow('类别为空')
  })
  it('完整分页读取，实际页小于请求上限时也不漏价', async () => {
    const rows = Array.from({ length: 5 }, (_, id) => ({ id }))
    const result = await readAll(() => ({
      range: async (start: number) => ({ data: rows.slice(start, start + 2), count: 5 }),
    }))
    expect(result).toEqual(rows)
  })
  it('grid releases its own session in the background without blocking page delivery', async () => {
    const e = sourceClient()
    let release!: () => void
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    e.source.auth.signOut.mockImplementationOnce(async () => {
      await waiting
      return { error: null }
    })
    const defer = vi.fn()
    const env = (key: string) => (key.endsWith('URL') ? 'https://' + key + '.example' : 'secret')
    expect(
      await withLedger(
        () => e.source,
        env,
        async () => 'page',
        defer,
      ),
    ).toBe('page')
    expect(defer).toHaveBeenCalledTimes(1)
    expect(e.source.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    release()
    await defer.mock.calls[0][0]
  })
  it('发生读取错误仍清理来源会话；登录失败不开始读价', async () => {
    const e = sourceClient()
    const env = (key: string) =>
      key.endsWith('URL') ? `https://${key === 'SUPABASE_URL' ? 'b2b' : 'ledger'}.example` : 'secret'
    const factory = vi.fn(() => e.source)
    await expect(
      withLedger(factory, env, async () => {
        throw new Error('timeout')
      }),
    ).rejects.toThrow('timeout')
    expect(e.source.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    e.source.auth.signInWithPassword.mockResolvedValueOnce({ error: { message: 'invalid' } } as any)
    const work = vi.fn()
    await expect(withLedger(factory, env, work)).rejects.toThrow('登录失败')
    expect(work).not.toHaveBeenCalled()
  })
})

it('订单金额使用小数点，去除多余零，保留真实四位单价', () => {
  expect(displayMoney(5.5, undefined, true)).toBe('5.50 USD')
  expect(displayMoney(7, undefined, true)).toBe('7.00 USD')
  expect(displayMoney(6.2537, undefined, true)).toBe('6.2537 USD')
  expect(displayMoney(403.92)).toBe('403.92 USD')
})

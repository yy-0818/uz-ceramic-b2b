// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import {
  lineAmount,
  pricingDate,
  resolveLedgerPrice,
  findLedgerCustomer,
  type LedgerPricingData,
} from '../supabase/functions/_shared/ledger-pricing'

export function fixture(): LedgerPricingData {
  return {
    customers: [{ id: 1, name: '客户', account: '现金美金', check_mode: '核价' }],
    codes: [{ code: '12F' }],
    tables: [
      { id: 1, no: 'N01' },
      { id: 2, no: 'N02' },
    ],
    assignments: [
      { id: 1, customer_id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' },
      { id: 2, customer_id: 1, grade: '2级', country: '', table_id: 2, valid_from: '2026-01-01' },
      { id: 3, customer_id: 1, grade: '1级', country: '', table_id: 2, valid_from: '2026-12-09' },
    ],
    prices: [
      { table_id: 1, product: '12F', kind: '标准', value: '6.2537' },
      { table_id: 1, product: '12F', kind: '原价', value: '7.1537' },
      { table_id: 1, product: '12F', kind: '处理', value: '4.56' },
      { table_id: 1, product: '12F', kind: '特价', value: '3.25' },
      { table_id: 2, product: '12F', kind: '标准', value: '4.1234' },
    ],
  }
}
const now = new Date('2026-12-08T10:00:00Z')

async function reference() {
  let source: string
  try {
    const check = await readFile(new URL('../../ledger/-/web/src/330_核价.js', import.meta.url), 'utf8')
    const table = await readFile(new URL('../../ledger/-/web/src/350_价格表.js', import.meta.url), 'utf8')
    const overrides = await readFile(new URL('../../ledger/-/web/src/355_单独定价.js', import.meta.url), 'utf8')
    source =
      overrides.slice(overrides.indexOf('const cgKey ='), overrides.indexOf('const cgWhat =')) +
      '\n' +
      check.slice(check.indexOf('function checkCat('), check.indexOf('// 现金部分的单')) +
      '\n' +
      table.slice(table.indexOf('function ptAt('), table.indexOf('// 客户某天用的表：'))
  } catch {
    source = await readFile(new URL('./fixtures/ledger-pricing-reference.js', import.meta.url), 'utf8')
  }
  return runInNewContext(source + '\ncheckLine', {
    ptPrice: (table: any, product: string, kind = '标准') => table?.p.get(`${kind}|${product}`) ?? null,
    ptKindName: (kind: string) => kind,
    pfmt: String,
    CHECK_GRADE3: 1,
  })
}

describe('流水账价格规则独立对照', () => {
  it.each([
    ['正品', 1, '', 6.2537],
    ['正品', 2, '', 4.1234],
    ['处理', 1, '', 4.56],
    ['特价', 1, '', 3.25],
    ['降级', 1, '', 4.1234],
    ['正品', 1, '苦盏', 6.2537],
  ])('%s %s级与流水账 checkLine 一致', async (kind, level, country, expected) => {
    const data = fixture()
    const quote = resolveLedgerPrice(data, 1, kind === '正品' ? '12F' : `12F;${kind}`, level, country, now)
    const tables = data.tables.map((t) => ({
      ...t,
      p: new Map(
        data.prices.filter((p) => p.table_id === t.id).map((p) => [`${p.kind}|${p.product}`, Number(p.value)]),
      ),
    }))
    const D = {
      products: data.codes,
      byCust: new Map([[1, data.assignments]]),
      byId: new Map(tables.map((t) => [t.id, t])),
    }
    const line = {
      cust: '客户',
      spec: '600*1200*2',
      cat: kind === '正品' ? '12F' : `12F;${kind};${expected}`,
      grade: `${level}级`,
      date: '2026-12-08',
      price: expected,
      country,
    }
    const checked = (await reference())(D, new Map([['客户', data.customers[0]]]), line)
    expect(quote.unit_price).toBe(checked.want)
    expect(checked.g).toBe('正确')
  })
  it('生效日、总价、现金部分和四位小数快照完整', () => {
    expect(resolveLedgerPrice(fixture(), 1, '12F', 1, '', now)).toMatchObject({
      unit_price: 6.2537,
      total_price: 7.1537,
      cash_price: 0.9,
      table_no: 'N01',
      assignment_id: 1,
      valid_from: '2026-01-01',
      currency: 'USD',
      price_basis: 'm2',
      reason: null,
    })
    expect(resolveLedgerPrice(fixture(), 1, '12F', 1, '', new Date('2026-12-08T19:00:00Z')).table_no).toBe('N02')
    expect(pricingDate(new Date('2026-12-08T19:00:00Z'))).toBe('2026-12-09')
  })
  it('按出口地区唯一取价，缺少地区不会猜', () => {
    const data = fixture()
    data.assignments.forEach((a) => {
      a.country = '苦盏'
    })
    expect(resolveLedgerPrice(data, 1, '12F', 1, '', now)).toMatchObject({
      unit_price: null,
      reason: 'country_required',
    })
    expect(resolveLedgerPrice(data, 1, '12F', 1, '杜尚别', now).unit_price).toBeNull()
    expect(resolveLedgerPrice(data, 1, '12F', 1, '苦盏', now).unit_price).toBe(6.2537)
  })
  it('缺客户、缺产品、缺表、缺价以及人工核价保持 null', () => {
    expect(resolveLedgerPrice(fixture(), null, '12F', 1, '', now).reason).toBe('customer_unmapped')
    expect(resolveLedgerPrice(fixture(), 1, null, 1, '', now).reason).toBe('category_missing')
    const data = fixture()
    data.assignments = []
    expect(resolveLedgerPrice(data, 1, '12F', 1, '', now).reason).toBe('table_missing')
    data.assignments = fixture().assignments
    data.prices = []
    expect(resolveLedgerPrice(data, 1, '12F', 1, '', now)).toMatchObject({
      unit_price: null,
      reason: 'price_missing',
      table_no: 'N01',
    })
    data.customers[0]!.check_mode = '免核'
    expect(resolveLedgerPrice(data, 1, '12F', 1, '', now).reason).toBe('customer_manual')
  })
  it('平方米金额正确舍入，空价不变成零', () => {
    expect(lineAmount(100, 1.44, 6.25)).toBe(900)
    expect(lineAmount(100, 1.44, 6.2537)).toBe(900.53)
    expect(lineAmount(1, 1, 1.005)).toBe(1.01)
    expect(lineAmount(100, 1.44, null)).toBeNull()
  })
  it('复用所选账户，按名称和账户类型找到现有客户价格关系，无需保存绑定', () => {
    const data = fixture()
    const customer = { customer_name: '客户', account_level: 2, category: 'A客户' }
    expect(findLedgerCustomer(customer, data.customers)?.id).toBe(1)
    expect(findLedgerCustomer({ ...customer, account_level: 1 }, data.customers)).toBeNull()
    expect(findLedgerCustomer(customer, [...data.customers, { ...data.customers[0]!, id: 2 }])).toBeNull()
  })
  it('同类别的任何商品均共享该表价格，12J/12JH/12R 各用各自列而非组名或编号', () => {
    const data = fixture()
    data.codes = [
      { code: '12J', grp: '12哑光' },
      { code: '12JH', grp: '12哑光' },
      { code: '12R', grp: '12哑光' },
      { code: '60P', grp: '600亮面' },
    ]
    data.prices = data.codes.map((c, i) => ({ table_id: 1, product: c.code, kind: '标准', value: 5 + i }))
    for (const [index, category] of ['12J', '12JH', '12R', '60P'].entries()) {
      expect(resolveLedgerPrice(data, 1, category, 1, '', now).unit_price).toBe(5 + index)
    }
    expect(resolveLedgerPrice(data, 1, '12哑光', 1, '', now).unit_price).toBeNull()
    expect(resolveLedgerPrice(data, 1, 'A1201', 1, '', now).unit_price).toBeNull()
  })
})

it('12DE 一级默认普通价，明确勾选工地后只切一级，未定价不冒用普通价', () => {
  const data = fixture()
  data.codes.push({ code: '12DE' })
  data.assignments.push({ id: 9, customer_id: 1, grade: '1级', country: '工地', table_id: 2, valid_from: '2026-01-01' })
  data.prices.push(
    { table_id: 1, product: '12DE', kind: '标准', value: 5.5 },
    { table_id: 2, product: '12DE', kind: '标准', value: 6.5 },
  )
  expect(resolveLedgerPrice(data, 1, '12DE', 1, '', now).unit_price).toBe(5.5)
  expect(resolveLedgerPrice(data, 1, '12DE', 1, '', now, true)).toMatchObject({
    unit_price: 6.5,
    country: '工地',
    cash_price: null,
  })
  expect(resolveLedgerPrice(data, 1, '12DE', 2, '', now, true).country).toBe('')
  data.prices.pop()
  expect(resolveLedgerPrice(data, 1, '12DE', 1, '', now, true).unit_price).toBeNull()
})

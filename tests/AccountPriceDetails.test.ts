import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '@/lib/i18n'
import AccountPriceDetails from '@/views/admin/accounts-admin/AccountPriceDetails.vue'

const config = () => ({
  customers: [
    {
      account_id: 'sub',
      name: '客户',
      category: 'A客户',
      account_level: 2,
      ledger_customer_id: 1,
      check_mode: '核价',
      assignments: [
        { id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' },
        { id: 2, grade: '1级', country: '', table_id: 2, valid_from: '2026-12-10' },
      ],
    },
    {
      account_id: 'sub2',
      name: '客户公账',
      category: 'A客户',
      account_level: 1,
      ledger_customer_id: 2,
      assignments: [],
    },
  ],
  codes: [
    { code: '12J', grp: '12哑光' },
    { code: '12JH', grp: '12哑光' },
    { code: '60P', grp: '600亮面' },
  ],
  tables: [
    { id: 1, no: 'N01' },
    { id: 2, no: 'N02' },
  ],
  prices: [
    { table_id: 1, product: '12J', kind: '标准', value: 6.25 },
    { table_id: 2, product: '12J', kind: '标准', value: 7 },
  ],
})

const exchangeRate = { uzsPerUsd: 12000, effectiveDate: '2026-01-01', fetchedAt: '2026-01-01T00:00:00Z' }

describe('账号管理内的子账号价格表', () => {
  beforeEach(async () => {
    await setLocale('zh')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T18:59:59.500Z'))
  })
  afterEach(() => vi.useRealTimers())
  it('自动显示塔什干当天的价格表，并在当地日界切换', async () => {
    const wrapper = mount(AccountPriceDetails, { props: { data: config(), accountId: 'sub', exchangeRate } })
    expect(wrapper.text()).toContain('N01')
    expect(wrapper.text()).toContain('12JH')
    expect(wrapper.text()).toContain('75,000')
    expect(wrapper.text()).not.toContain('USD')
    expect(wrapper.get('th[scope=colgroup]').attributes('colspan')).toBe('2')
    await wrapper.setProps({ exchangeRate: null })
    expect(wrapper.text()).toContain('暂时无法读取实时汇率')
    await wrapper.setProps({ exchangeRate })
    expect(wrapper.find('input[type=date]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('N02')
    await vi.advanceTimersByTimeAsync(500)
    expect(wrapper.text()).toContain('N02')
    expect(wrapper.text()).toContain('84,000')
    expect(wrapper.text()).not.toContain('N01')
    wrapper.unmount()
  })

  it('区分子账号无价与价格资料读取失败', async () => {
    const wrapper = mount(AccountPriceDetails, { props: { data: config(), accountId: 'sub2', exchangeRate } })
    expect(wrapper.text()).toContain('无生效的价格表')
    await wrapper.setProps({ data: null })
    expect(wrapper.text()).toContain('暂时无法读取流水账价格')
    expect(wrapper.text()).not.toContain('无生效的价格表')
    wrapper.unmount()
  })
})

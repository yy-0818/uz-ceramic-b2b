import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@/lib/customerDirectory', () => ({ invokeCustomerService: mocks.invoke }))
import { useCheckoutPricing } from '@/composables/useCheckoutPricing'
import { orderMoney, quotedTotal } from '@/lib/orderPricing'

afterEach(() => {
  vi.useRealTimers()
  mocks.invoke.mockReset()
})
describe('结算价格与账户隔离', () => {
  it('切账户即时清空，迟到的旧账户响应无法覆盖新价', async () => {
    vi.useFakeTimers()
    let old!: (value: unknown) => void
    const input = ref<Record<string, unknown> | null>({ subAccountId: 'A' })
    const scope = effectScope()
    const api = scope.run(() => useCheckoutPricing(input))!
    mocks.invoke.mockReturnValueOnce(
      new Promise((resolve) => {
        old = resolve
      }),
    )
    await vi.advanceTimersByTimeAsync(200)
    input.value = { subAccountId: 'B' }
    expect(api.quote.value).toBeNull()
    mocks.invoke.mockResolvedValueOnce({ quote: { currency: 'USD', items: [{ unit_price: 7 }] } })
    await vi.advanceTimersByTimeAsync(200)
    old({ quote: { currency: 'USD', items: [{ unit_price: 1 }] } })
    await Promise.resolve()
    expect(api.quote.value?.items[0]?.unit_price).toBe(7)
    input.value = null
    expect(api.quote.value).toBeNull()
    scope.stop()
  })
  it('错误单独呈现且支持重试，卸载后不写入迟到响应', async () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const api = scope.run(() => useCheckoutPricing(ref({ subAccountId: 'A' })))!
    mocks.invoke.mockRejectedValueOnce(new Error('timeout'))
    await vi.advanceTimersByTimeAsync(200)
    expect(api.error.value).toBe(true)
    expect(api.quote.value).toBeNull()
    let done!: (value: unknown) => void
    mocks.invoke.mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve
      }),
    )
    const pending = api.refresh()
    scope.stop()
    done({ quote: { items: [{ unit_price: 7 }] } })
    await pending
    expect(api.quote.value).toBeNull()
  })
  it('混有空价时没有完整总额，美元与苏姆不会混淆', () => {
    expect(
      quotedTotal([
        { unit_price: 6.25, line_total: 900 },
        { unit_price: null, line_total: null },
      ]),
    ).toBeNull()
    expect(quotedTotal([{ unit_price: 6.25, line_total: 900 }])).toBe(900)
    expect(orderMoney(900, 'USD')).toContain('USD')
    expect(orderMoney(null, 'USD')).toBe('—')
  })
})

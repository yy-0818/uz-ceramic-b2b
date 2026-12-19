import { expect, it } from 'vitest'
import { fixedNumber, setLocale, useI18n } from '@/lib/i18n'
import { orderMoney } from '@/lib/orderPricing'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'

it('updates money, prices, area and stock grouping when switching languages', async () => {
  const { n, locale } = useI18n()
  const previous = locale.value
  try {
    for (const lang of ['ru', 'uz', 'en'] as const) {
      await setLocale(lang)
      expect(orderMoney(-29673277472.51)).toBe('-29,673,277,472.51 UZS')
      expect(orderMoney(1234.5678, 'USD', 4)).toBe('1,234.5678 USD')
      expect(n(12345)).toBe('12,345')
      expect(fmtBoxes(10000)).toContain('10,000')
      expect(fmtM2(20000)).toContain('20,000.00')
    }
    await setLocale('zh')
    expect(orderMoney(12345)).toBe('12\u00a0345.00 UZS')
    expect(fixedNumber(12345)).toBe('12345.00')
  } finally {
    await setLocale(previous)
  }
})

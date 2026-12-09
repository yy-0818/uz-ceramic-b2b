import { pricingDate } from './ledger-pricing.ts'

export async function readExchangeRates(now = new Date(), request = fetch) {
  const date = pricingDate(now)
  const response = await request(`https://cbu.uz/en/arkhiv-kursov-valyut/json/all/${date}/`, {
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error(`CBU HTTP ${response.status}`)
  const rows = await response.json()
  if (!Array.isArray(rows)) throw new Error('Invalid CBU exchange rates')
  return ['USD', 'RUB', 'CNY', 'EUR'].map((currency) => {
    const row = rows.find((entry) => entry?.Ccy === currency)
    const dateParts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(row?.Date ?? '')
    const effectiveDate = dateParts ? `${dateParts[3]}-${dateParts[2]}-${dateParts[1]}` : ''
    const uzsPerUnit = Number(row?.Rate) / Number(row?.Nominal)
    if (!effectiveDate || effectiveDate > date || !Number.isFinite(uzsPerUnit) || uzsPerUnit <= 0) {
      throw new Error(`Invalid CBU rate: ${currency}`)
    }
    const diff = row.Diff == null || row.Diff === '' ? NaN : Number(row.Diff) / Number(row.Nominal)
    return { currency, uzsPerUnit, effectiveDate, change: Number.isFinite(diff) ? diff : null }
  })
}

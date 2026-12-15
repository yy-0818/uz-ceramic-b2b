import type { PricingQuote } from './orderPricing'

// Keep every quoted business field, excluding volatile capture timestamps and source metadata.
export function confirmedLines(quote: PricingQuote) {
  return quote.items.map((line) => {
    const copy: Partial<typeof line> = { ...line }
    delete copy.price_snapshot
    const rate = line.price_snapshot?.sales_rate
    return rate ? { ...copy, sales_rate: rate } : copy
  })
}

export async function operationId(draft: string, buyer: string, input: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify([draft, buyer, input]))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  hash[6] = (hash[6] & 15) | 128
  hash[8] = (hash[8] & 63) | 128
  const hex = Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

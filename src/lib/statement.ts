export interface Statement {
  from: string | null
  date: string | null
  opening: number | null
  received: number | null
  confirmed: number | null
  system: number | null
  rebate: number | null
  difference: number | null
  docs?: { day: string | null; doc: string; amount: number | null; system: number | null }[] | null
}
export const statementFields = ['opening', 'system', 'confirmed', 'received', 'rebate', 'difference'] as const
export function statementSales(s: Statement) {
  // Ledger confirms the whole statement. Never allocate a batch adjustment to individual documents.
  const rows = (s.docs ?? []).map((d) => ({ ...d, value: d.system ?? d.amount }))
  const total =
    rows.length && rows.every((d) => Number.isFinite(d.value))
      ? rows.reduce((a, d) => a + Math.round(d.value! * 100), 0) / 100
      : null
  return {
    rows,
    total,
    mismatch:
      rows.length > 0 &&
      (total == null || (s.system != null && Math.round(total * 100) !== Math.round(s.system * 100))),
  }
}

export interface Payment {
  day: string
  doc: string
  kind: 'receipt' | 'refund'
  amount: number
  currency: string
  customer: number
}
export interface PaymentPage {
  rows: Payment[]
  more: boolean
}
export interface PaymentDetails {
  rows: Payment[]
  total: number
  mismatch: boolean
}

// Reconstruct the period from the same authorized receipt ledger as the funds tab.
// A missing period is not evidence of zero payments.
export async function statementPayments(
  statement: Statement,
  end: string,
  customer: number,
  currency: string,
  read: (page: number, start: string, end: string) => Promise<PaymentPage>,
): Promise<PaymentDetails | null> {
  const start = statement.from
  if (!start || !end || start > end) return null
  const seen = new Set<string>()
  const rows: Payment[] = []
  let cents = 0
  for (let page = 1; ; page++) {
    const data = await read(page, start, end)
    if (!Array.isArray(data.rows) || typeof data.more !== 'boolean' || (data.more && !data.rows.length))
      throw Error('Incomplete receipt page')
    for (const r of data.rows) {
      if (
        !r.doc ||
        seen.has(r.doc) ||
        !r.day ||
        r.day < start ||
        r.day > end ||
        r.currency !== currency ||
        r.customer !== customer ||
        !Number.isFinite(r.amount) ||
        !['receipt', 'refund'].includes(r.kind)
      )
        throw Error('Invalid receipt')
      seen.add(r.doc)
      cents += Math.round(r.amount * 100)
      rows.push(r)
    }
    if (!data.more) break
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.doc.localeCompare(b.doc, 'en', { numeric: true }))
  return {
    rows,
    total: cents / 100,
    mismatch: statement.received == null || Math.round(statement.received * 100) !== cents,
  }
}

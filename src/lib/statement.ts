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

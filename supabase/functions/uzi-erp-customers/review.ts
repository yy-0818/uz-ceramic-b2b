import { validDay } from '../_shared/stock-share.ts'
type Row = Record<string, any>
const label = (x: unknown) => typeof x === 'string' && x.trim() && x.length <= 120
// Only accept complete, independently scoped figures. Never forward raw RPC rows.
export function projectReview(raw: Row | null, customer: number, currency: string, dual: boolean) {
  const scoped = (r: Row) => r?.customer === customer && r.currency === currency
  if (!raw || !scoped(raw)) return null
  function book(r: Row) {
    if (!scoped(r) || !validDay(r.asOf) || !label(r.version) || !label(r.id) || !validDay(r.from) || r.from > r.asOf)
      return null
    const { opening, sales, received, adjustment, closing, asOf, from, version, id } = r
    if (
      ![opening, sales, received, adjustment, closing].every(
        (x) => Number.isSafeInteger(Math.round(x * 100)) && Number.isFinite(x),
      )
    )
      return null
    const cents = (x: number) => Math.round(x * 100)
    return {
      opening,
      sales,
      received,
      adjustment,
      closing,
      asOf,
      from,
      version,
      id,
      currency,
      balanced: cents(opening) - cents(sales) + cents(received) + cents(adjustment) === cents(closing),
    }
  }
  const formal =
    raw.formal?.final === true && raw.formal?.current === true && raw.formal?.complete === true
      ? book(raw.formal)
      : null
  const proofs = Array.isArray(raw.proofs)
    ? raw.proofs
        .filter(
          (p: Row) => scoped(p) && label(p.ref) && label(p.receipt) && validDay(p.day) && Number.isFinite(p.amount),
        )
        .map(({ ref, receipt, day, amount }: Row) => ({ ref, receipt, day, amount }))
    : null
  return {
    formal,
    proofs,
    publicBook: dual ? book(raw.publicBook) : null,
    privateBook: dual ? book(raw.privateBook) : null,
  }
}
export async function review(
  db: any,
  read: () => Promise<any>,
  q: Row,
  scope: { customer: number; family: string; child: string },
  actor: string,
  staff: boolean,
  parent: boolean,
  dual: boolean,
  currency: string,
) {
  const op = q.op
  const source = await read().catch(() => null)
  const data = projectReview(source?.error ? null : source?.data, scope.customer, currency, dual)
  const events = () => db.from('finance_review_events')
  if (op !== 'read') {
    const message = typeof q.message === 'string' ? q.message.trim() : ''
    let previous = null,
      snapshot = null
    if (op === 'confirm') {
      if (
        !parent ||
        !data?.formal?.balanced ||
        data.formal.version !== q.version ||
        data.formal.id !== q.id ||
        JSON.stringify(data.formal) !== q.snapshot
      )
        throw Error('stale')
      snapshot = data.formal
    } else {
      if (!message || message.length > 600) throw Error('message')
      if (op !== 'question') {
        const { data: last } = await events().select('id,kind').match(scope).eq('id', q.previous).single()
        if (
          !last ||
          last.kind === 'confirm' ||
          (last.kind === 'resolved' ? op !== 'reopen' : op !== 'reply' && !(staff && op === 'resolved'))
        )
          throw Error('transition')
        previous = last.id
      }
    }
    const { error } = await events().insert({
      ...scope,
      actor,
      staff,
      kind: op,
      message: op === 'confirm' ? '' : message,
      previous,
      snapshot,
    })
    if (error) throw Error('conflict')
  }
  const { data: history, error } = await events()
    .select('id,kind,message,staff,created_at,previous,snapshot')
    .match(scope)
    .order('created_at', { ascending: false })
    .limit(101)
  if (error) throw Error('history')
  return { data, dual, parent, history: history.slice(0, 100), more: history.length > 100 }
}

export function projectDifferences(rows: Row[], ids: number[]) {
  const money = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(Math.round(v * 100)) ? v : null)
  return rows.flatMap((r) => {
    if (
      !ids.includes(r?.customer) ||
      r.currency !== 'UZS' ||
      !validDay(r.asOf) ||
      rows.filter((x) => x?.customer === r.customer).length !== 1
    )
      return []
    return [
      {
        customer: r.customer,
        asOf: r.asOf,
        sales: money(r.sales),
        invoice: money(r.invoice),
        system: money(r.system),
        bank: money(r.bank),
        official: money(r.official),
        actual: money(r.actual),
        verified: r.verified === true,
        rejected: money(r.rejected),
        pending: money(r.pending),
      },
    ]
  })
}

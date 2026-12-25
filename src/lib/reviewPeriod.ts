import type { Result, Query } from './financeHistory'
export async function readPeriod(query: Query, currency: string, read: (q: Query) => Promise<Result>) {
  const seen = new Set<string>()
  let sales = 0,
    received = 0
  for (let page = 1; page <= 200; page++) {
    const { rows, more } = await read({ ...query, page })
    if (!rows.length && more) throw Error('incomplete')
    for (const r of rows) {
      const key = JSON.stringify([r.kind, r.day, r.doc])
      if (
        seen.has(key) ||
        r.customer !== query.customer ||
        r.currency !== currency ||
        !Number.isFinite(r.amount) ||
        r.day < query.start! ||
        r.day > query.end!
      )
        throw Error('invalid row')
      seen.add(key)
      const amount = Math.round(r.amount! * 100)
      if (['sale', 'return'].includes(r.kind)) sales -= amount
      else if (['receipt', 'refund'].includes(r.kind)) received += amount
      else throw Error('kind')
      if (![sales, received, received - sales].every(Number.isSafeInteger)) throw Error('range')
    }
    if (!more) return { sales: sales / 100, received: received / 100, net: (received - sales) / 100 }
  }
  throw Error('too many')
}

// Projection boundary for the optional read-only Ledger RPC. Never forward raw JSON.
type Obj = Record<string, unknown>
function object(v: unknown): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('invalid row')
  return v as Obj
}
function label(v: unknown) {
  if (typeof v !== 'string' || !v.trim() || v.length > 160) throw Error('invalid label')
  return v.trim()
}
function optional(v: unknown) {
  return v == null || (typeof v === 'string' && !v.trim()) ? '' : label(v)
}
function product(l: Obj) {
  return { model: optional(l.model), grade: optional(l.grade), color: optional(l.color), boxes: qty(l.boxes) }
}
function id(v: unknown) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw Error('invalid id')
  return v
}
function qty(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw Error('invalid quantity')
  return v
}
const statuses = ['invoicing', 'signing', 'signed', 'rejected', 'void', 'reissued'] as const
export function projectFulfillment(
  raw: unknown,
  allowed: number[],
  key: { order?: string; doc?: string; customer?: number },
  prices: boolean,
) {
  const s = object(raw),
    customer = id(s.customer)
  if (
    !allowed.includes(customer) ||
    allowed.length > 2000 ||
    (!key.order && (s.order != null || allowed.length !== 1)) ||
    s.verified !== true ||
    s.active === false ||
    s.disabled === true ||
    s.customer_active === false ||
    s.cross_dealer === true ||
    s.revoked === true ||
    (key.customer != null && customer !== key.customer) ||
    (key.order ? s.order !== key.order : !key.doc || customer !== key.customer || s.doc !== key.doc)
  )
    throw Error('unverified')
  function list(field: string) {
    const rows = s[field]
    if (!Array.isArray(rows) || rows.length > 2000) throw Error('invalid collection')
    const seen = new Set<string>()
    return rows.map((row) => {
      const r = object(row),
        key = label(r.id)
      if (r.customer !== customer || seen.has(key)) throw Error('scope or duplicate')
      seen.add(key)
      return r
    })
  }
  const lines = list('lines').map((l) => ({
    id: label(l.id),
    ...product(l),
    ...(prices && l.price != null && s.currency === 'USD' ? { price: qty(l.price), currency: 'USD' } : {}),
  }))
  const returns = list('returns').map((r) => ({
    id: label(r.id),
    doc: label(r.doc),
    ...product(r),
  }))
  const invoices = list('invoices').map((r) => {
    const state: (typeof statuses)[number] | 'unknown' = statuses.find((x) => x === r.state) ?? 'unknown'
    if (typeof r.current !== 'boolean') throw Error('invalid invoice')
    return {
      id: label(r.id),
      number: label(r.number),
      state: state as (typeof statuses)[number] | 'unknown',
      current: r.current,
      replacement: r.current && r.replacement === true,
    }
  })
  const updated = label(s.updated)
  if (!Number.isFinite(Date.parse(updated))) throw Error('invalid timestamp')
  return {
    customer,
    name: label(s.name),
    doc: label(s.doc),
    revision: id(s.revision),
    updated,
    lines,
    returns,
    invoices,
  }
}
export type Fulfillment = ReturnType<typeof projectFulfillment>

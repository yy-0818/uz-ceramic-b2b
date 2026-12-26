// Customer scope and price access always come from historyParams.
export function gridArgs(input: unknown, prices: boolean) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const { filters, sort, desc } = input as Record<string, unknown>
  if (!filters || typeof filters !== 'object' || Array.isArray(filters) || typeof desc !== 'boolean') return null
  const allowed = ['doc', 'invoice', 'day', 'name', 'model', 'grade', 'color', 'spec', 'boxes', 'sqm', 'plate']
  if (prices) allowed.push('price', 'usd', 'rate')
  if (sort != null && (typeof sort !== 'string' || !allowed.includes(sort))) return null
  const values: Record<string, string> = {}
  for (const [key, value] of Object.entries(filters)) {
    if (!allowed.includes(key) || typeof value !== 'string' || !value.trim() || value.length > 80) return null
    values[key] = key === 'invoice' && value === '—' ? 'not_applicable' : value.trim()
  }
  return { p_mode: 'both', p_filters: values, p_sort: sort ?? null, p_desc: desc }
}

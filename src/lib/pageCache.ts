// In-memory only. Authentication changes discard both values and in-flight reads.
type Entry = { expires: number; request: Promise<unknown> }
const entries = new Map<string, Entry>()
export function invalidatePages(...prefixes: string[]) {
  for (const key of entries.keys())
    if (!prefixes.length || prefixes.some((prefix) => key.startsWith(prefix + ':'))) entries.delete(key)
}

export function pageRead<T>(key: string, ttl: number, load: () => Promise<T>, force = false): Promise<T> {
  const now = Date.now()
  const hit = entries.get(key)
  if (hit && !force && hit.expires > now) return hit.request as Promise<T>
  for (const [k, item] of entries) if (item.expires <= now) entries.delete(k)
  if (entries.size >= 48) entries.delete(entries.keys().next().value!)
  const entry: Entry = { expires: Infinity, request: load() }
  entries.set(key, entry)
  entry.request.then(
    () => {
      entry.expires = Date.now() + ttl
    },
    () => {
      if (entries.get(key) === entry) entries.delete(key)
    },
  )
  return entry.request as Promise<T>
}

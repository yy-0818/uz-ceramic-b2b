import { translate } from './i18n'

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
  // A stalled request must not own the key forever. Settle all current consumers
  // together and let the normal rejection path evict it. A late result is ignored.
  const pending = load()
  let timer: ReturnType<typeof setTimeout>
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException(translate('common.loadTimeout'), 'TimeoutError')), 25000)
  })
  const request = Promise.race([pending, deadline]).finally(() => clearTimeout(timer))
  const entry: Entry = { expires: Infinity, request }
  entries.set(key, entry)
  entry.request.then(
    () => {
      entry.expires = Date.now() + ttl
    },
    () => {
      if (entries.get(key) === entry) entries.delete(key)
    },
  )
  return request
}

// Latest page excludes withdrawn messages. Preserve only history older than a full page.
export function mergeWindow<T extends { id: string; created_at: string }>(history: T[], page: T[], limit: number): T[] {
  if (page.length < limit) return page.slice()
  const first = page[0]
  const seen = new Set(page.map((m) => m.id))
  return history
    .filter(
      (m) =>
        !seen.has(m.id) && (m.created_at < first.created_at || (m.created_at === first.created_at && m.id < first.id)),
    )
    .concat(page)
}

// A push event is one change, never a snapshot of the latest page.
export function applyMessage<
  T extends { id: string; created_at: string; deleted_at?: string | null; edited_at?: string | null; sender?: unknown },
>(rows: T[], change: T) {
  const index = rows.findIndex((m) => m.id === change.id)
  if (change.deleted_at) return index < 0 ? rows : rows.filter((m) => m.id !== change.id)
  if (index >= 0) {
    const old = rows[index]
    if ((old.edited_at ?? '') > (change.edited_at ?? '')) return rows
    const next = rows.slice()
    next[index] = { ...old, ...change, sender: change.sender ?? old.sender }
    return next
  }
  const at = rows.findIndex(
    (m) => m.created_at > change.created_at || (m.created_at === change.created_at && m.id > change.id),
  )
  const next = rows.slice()
  next.splice(at < 0 ? rows.length : at, 0, change)
  return next
}

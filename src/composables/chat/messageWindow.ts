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

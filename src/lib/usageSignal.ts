// Only product identifiers cross this boundary. No search text, prices or quantities.
export function signal(action: 'favorite' | 'cart' | 'lookup' | 'view', ids: string[]) {
  if (typeof window === 'undefined') return
  const items = [...new Set(ids)].filter((id) => /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
  for (let i = 0; i < items.length; i += 100)
    window.dispatchEvent(
      new CustomEvent('tp:interest', { detail: { action_name: action, items: items.slice(i, i + 100) } }),
    )
}

import { ref } from 'vue'

// The workspace is appended by the layout and never occupies an editable slot.
export const MOBILE_NAV_SLOTS = 4
export type MobileNav = { paths: string[]; showLabels: boolean }

export function mobileLabel(item: { to: string; name: string }, t: (key: string) => string) {
  if (item.to === '/chat') return t('chat.nav')
  if (item.to === '/finance/balances') return t('nav.finance')
  return item.name
}

const revision = ref(0)
function readPreferences(id: string): Partial<MobileNav> {
  try {
    const stored = JSON.parse(localStorage.getItem('tileport:nav:' + id) ?? 'null')
    // Earlier versions saved just an array. An empty array explicitly pins only the workspace.
    const paths = Array.isArray(stored) ? stored : stored?.paths
    return { paths: Array.isArray(paths) ? paths : undefined, showLabels: stored?.showLabels === true }
  } catch {
    return {}
  }
}

export function getMobileNav(id: string, fallback: string[], available: string[]): MobileNav {
  void revision.value
  const { paths, showLabels = false } = readPreferences(id)
  return {
    paths: [...new Set(paths ?? fallback)]
      .filter((p) => p !== '/workspace' && available.includes(p))
      .slice(0, MOBILE_NAV_SLOTS),
    showLabels,
  }
}

export function saveMobileNav(id: string, draft: string[] | null | undefined, showLabels: boolean) {
  // A label-only change must not freeze defaults or drop a tab while its permission is loading.
  const paths = draft === undefined ? readPreferences(id).paths : (draft ?? undefined)
  const key = 'tileport:nav:' + id
  if (paths || showLabels) localStorage.setItem(key, JSON.stringify({ paths, showLabels }))
  else localStorage.removeItem(key)
  revision.value++
}

import {
  computed,
  inject,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  provide,
  shallowReactive,
  type ComputedRef,
  type InjectionKey,
} from 'vue'
import { useWindowSize } from '@vueuse/core'

type Read = () => Promise<boolean>
export type RefreshContext = 'common' | 'catalogUi' | 'desk'
type Options = { section?: boolean; when?: () => boolean; busy?: () => boolean; context?: RefreshContext }
type Entry = Options & { read: Read }
type Pull = { context: RefreshContext; busy: boolean; refresh: Read }
type PageRefresh = {
  entries: Set<Entry>
  panels: Set<symbol>
  pull: ComputedRef<Pull | undefined>
  enabled: ComputedRef<boolean>
}
const refreshKey: InjectionKey<PageRefresh | null> = Symbol('page-refresh')

export async function refreshAll(reads: Iterable<Read>) {
  const results = await Promise.allSettled(Array.from(reads, async (read) => read()))
  return results.every((result) => result.status === 'fulfilled' && result.value)
}

// One gesture per layout. Only the active page and its visible sections participate.
export function providePageRefresh() {
  const entries = shallowReactive(new Set<Entry>())
  // Read the layout viewport on resize too. WebKit can defer a media-query
  // change during navigation, leaving the previous screen's controls active.
  const { width } = useWindowSize()
  const panels = shallowReactive(new Set<symbol>())
  const pull = computed<Pull | undefined>(() => {
    if (width.value >= 768) return
    const active = [...entries].filter((entry) => entry.when?.() ?? true)
    // A child section must not enable the gesture when the page has opted out.
    const page = active.find((entry) => !entry.section)
    if (!page) return
    return {
      context: page.context ?? 'common',
      busy: active.some((entry) => entry.busy?.()),
      refresh: () => refreshAll(active.map((entry) => entry.read)),
    }
  })
  provide(refreshKey, { entries, panels, pull, enabled: computed(() => !!pull.value) })
  return computed(() => (panels.size ? undefined : pull.value))
}

// A mounted panel owns the gesture instead of the layout. If panels nest,
// only the innermost one (mounted first) listens. Dialogs have no provider.
export function usePanelRefresh() {
  const page = inject(refreshKey, null)
  if (!page) return
  const id = Symbol()
  register(page.panels, id)
  return computed(() => (page.panels.values().next().value === id ? page.pull.value : undefined))
}

// Keep the manual action outside the mobile page, including in dialogs.
export function usePagePull() {
  return inject(refreshKey, null)?.enabled
}

// Also isolate any page components reused inside a local dialog.
export function excludePageRefresh() {
  provide(refreshKey, null)
}

// Register a fresh, read-only fetch. Never register submit, sync or dialog actions.
export function onPageRefresh(read: Read, options: Options = {}) {
  const page = inject(refreshKey, null)
  if (!page) return
  register(page.entries, { ...options, read })
  return page.enabled
}

function register<T>(entries: Set<T>, entry: T) {
  const add = () => {
    entries.add(entry)
  }
  const remove = () => {
    entries.delete(entry)
  }
  onMounted(add)
  // A cached catalog remains mounted while visiting other routes.
  onActivated(add)
  onDeactivated(remove)
  onScopeDispose(remove)
}

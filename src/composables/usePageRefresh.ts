import {
  computed,
  inject,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  provide,
  shallowReactive,
  type InjectionKey,
} from 'vue'
import { useMediaQuery } from '@vueuse/core'

type Read = () => Promise<boolean>
export type RefreshContext = 'common' | 'catalogUi' | 'desk'
type Options = { when?: () => boolean; busy?: () => boolean; context?: RefreshContext }
type Entry = Options & { read: Read }
const refreshKey: InjectionKey<Set<Entry> | null> = Symbol('page-refresh')

export async function refreshAll(reads: Iterable<Read>) {
  const results = await Promise.allSettled(Array.from(reads, async (read) => read()))
  return results.every((result) => result.status === 'fulfilled' && result.value)
}

// One gesture per layout. Only the active page and its visible sections participate.
export function providePageRefresh() {
  const entries = shallowReactive(new Set<Entry>())
  provide(refreshKey, entries)
  const mobile = useMediaQuery('(max-width: 767px)')
  return computed(() => {
    if (!mobile.value) return
    const active = [...entries].filter((entry) => entry.when?.() ?? true)
    if (!active.length) return
    return {
      context: active[0]!.context ?? 'common',
      busy: active.some((entry) => entry.busy?.()),
      refresh: () => refreshAll(active.map((entry) => entry.read)),
    }
  })
}

// Also isolate any page components reused inside a local dialog.
export function excludePageRefresh() {
  provide(refreshKey, null)
}

// Register a fresh, read-only fetch. Never register submit, sync or dialog actions.
export function onPageRefresh(read: Read, options: Options = {}) {
  const entries = inject(refreshKey, null)
  if (!entries) return
  const entry = { ...options, read }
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

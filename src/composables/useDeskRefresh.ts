import { computed, inject, onScopeDispose, provide, shallowReactive, watch, type InjectionKey, type Ref } from 'vue'
import { onPageRefresh, refreshAll } from './usePageRefresh'

export type DeskRefreshBatch = Map<string, Promise<unknown>>
type Read = (batch?: DeskRefreshBatch) => Promise<boolean>
type DeskRefresh = { mobile: Readonly<Ref<boolean>>; reads: Set<Read>; failed: Set<Read>; timing: boolean }
type PanelOptions = { panel: string; ready?: () => boolean }
const refreshKey: InjectionKey<DeskRefresh> = Symbol('desk-refresh')

// Only mounted panels participate. Each reports the result of its own read.
export function provideDeskRefresh(mobile: DeskRefresh['mobile']) {
  const reads = new Set<Read>()
  const failed = shallowReactive(new Set<Read>())
  const timing = typeof location !== 'undefined' && new URLSearchParams(location.search).get('timing') === '1'
  provide(refreshKey, { mobile, reads, failed, timing })
  function refreshPanels() {
    // Share identical reads only inside this one gesture, never across users or retries.
    const batch: DeskRefreshBatch = new Map()
    failed.clear()
    return refreshAll(Array.from(reads, (read) => () => read(batch)))
  }
  return { refreshPanels, hasPanelFailures: computed(() => failed.size > 0) }
}

// Shared sections can also be mounted in the catalog or a local dialog.
export function onDeskRefresh(read: Read, { panel, ready }: PanelOptions = { panel: 'section' }) {
  const desk = inject(refreshKey, null)
  if (!desk) return onPageRefresh(read, { section: true })
  const run: Read = async (batch) => {
    const start = desk.timing ? performance.now() : undefined
    let ok = false
    try {
      ok = await read(batch)
      return ok
    } finally {
      if (!ok && desk.reads.has(run)) desk.failed.add(run)
      // Opt-in browser timings contain only fixed panel names, never account or request data.
      if (start != null) {
        const name = 'tileport.workspace.' + panel
        try {
          performance.clearMeasures(name)
          performance.measure(name, { start })
        } catch {
          // Older browsers do not support User Timing Level 3.
        }
      }
    }
  }
  desk.reads.add(run)
  // A background reload only resolves the error for the panel it actually recovered.
  if (ready)
    watch(ready, (ok) => {
      if (ok) desk.failed.delete(run)
    })
  onScopeDispose(() => {
    desk.reads.delete(run)
    desk.failed.delete(run)
  })
  return desk.mobile
}

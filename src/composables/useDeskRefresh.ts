import { inject, onScopeDispose, provide, type InjectionKey, type Ref } from 'vue'
import { refreshAll } from './usePageRefresh'

type Read = () => Promise<boolean>
type DeskRefresh = { mobile: Readonly<Ref<boolean>>; reads: Set<Read> }
const refreshKey: InjectionKey<DeskRefresh> = Symbol('desk-refresh')

// Only mounted panels participate. Each reports the result of its own read.
export function provideDeskRefresh(mobile: DeskRefresh['mobile']) {
  const reads = new Set<Read>()
  provide(refreshKey, { mobile, reads })
  return () => refreshAll(reads)
}

// Outside the workspace, shared panels keep their own refresh controls.
export function onDeskRefresh(read: Read) {
  const desk = inject(refreshKey, null)
  if (!desk) return
  desk.reads.add(read)
  onScopeDispose(() => desk.reads.delete(read))
  return desk.mobile
}

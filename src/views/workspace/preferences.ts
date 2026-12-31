import { computed, ref, watch, type Ref } from 'vue'
import { supabase } from '@/lib/supabase'

export const labels = {
  tasks: 'desk.tasks',
  progress: 'desk.progress',
  pins: 'desk.pins',
  recent: 'desk.recent',
  messages: 'desk.messages',
  finder: 'finderTitle',
  favorites: 'desk.saved',
  analysis: 'desk.analysis',
  balance: 'funds.title',
  tools: 'desk.tools',
}
export type Module = keyof typeof labels
export type Block = { id: Module; right: boolean; hidden: boolean; fold: boolean }
export type Layout = { blocks: Block[]; compact: boolean; count: number; split: number }
type Settings = { mobile?: Layout; desktop?: Layout; version: number; pins?: string[]; pending?: 'mobile' | 'desktop' }
export function layoutFor(ids: Module[], mobile: boolean, raw?: Layout): Layout {
  const blocks: Block[] = []
  for (const id of [...(Array.isArray(raw?.blocks) ? raw.blocks.map((b) => b?.id) : []), ...ids]) {
    if (!ids.includes(id) || blocks.some((b) => b.id === id)) continue
    const item = Array.isArray(raw?.blocks) ? raw.blocks.find((b) => b?.id === id) : undefined
    blocks.push({
      id,
      right: item ? !!item.right : !['tasks', 'progress', 'recent', 'analysis'].includes(id),
      hidden: item ? !!item.hidden : id === 'finder',
      fold: item ? !!item.fold : id === 'analysis' || (mobile && (id === 'tools' || id === 'favorites')),
    })
  }
  return {
    blocks,
    count: raw && [3, 5, 10].includes(raw.count) ? raw.count : mobile ? 3 : 5,
    compact: !!raw?.compact,
    split: raw && [1, 2, 3].includes(raw.split) ? raw.split : 2,
  }
}
function validPins(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? value : undefined
}
export function usePreferences(user: Ref<string>) {
  const value = ref<Settings>({ version: 0 })
  const busy = ref(false),
    problem = ref(''),
    localError = ref(false)
  const key = computed(() => 'tileport:desk:' + user.value)
  let generation = 0
  function cache() {
    try {
      localStorage.setItem(key.value + ':v2', JSON.stringify(value.value))
      if (value.value.pins) localStorage.setItem(key.value, JSON.stringify(value.value.pins))
      else localStorage.removeItem(key.value)
      localError.value = false
    } catch {
      localError.value = true
    }
  }
  async function load() {
    const request = ++generation
    busy.value = true
    try {
      const { data, error } = await (supabase as any)
        .from('workspace_layouts')
        .select('pins,mobile_layout,desktop_layout,layout_version')
        .eq('user_id', user.value)
        .maybeSingle()
      if (request !== generation) return
      if (error) throw error
      if (data) {
        value.value = {
          mobile: data.mobile_layout,
          desktop: data.desktop_layout,
          version: data.layout_version,
          pins: validPins(data.pins),
        }
        cache()
      } else if (value.value.pending) {
        value.value = { version: 0 }
        cache()
      }
      problem.value = ''
    } catch {
      if (request === generation) problem.value = 'syncError'
    } finally {
      if (request === generation) busy.value = false
    }
  }
  async function save(device: 'mobile' | 'desktop', layout: Layout, pins?: string[], overwrite = false) {
    const request = ++generation
    const id = user.value
    const before = value.value
    // Keep temporarily unavailable modules without putting them back on screen.
    const old = before[device]?.blocks
    const extra = Array.isArray(old)
      ? old.filter((b) => b && Object.hasOwn(labels, b.id) && !layout.blocks.some((x) => x.id === b.id))
      : []
    const next = { ...layout, blocks: [...layout.blocks, ...extra] }
    value.value = { ...before, [device]: next, pins, pending: device }
    cache()
    busy.value = true
    try {
      let version = before.version
      if (overwrite) {
        const r = await (supabase as any)
          .from('workspace_layouts')
          .select('layout_version')
          .eq('user_id', id)
          .maybeSingle()
        if (r.error) throw r.error
        version = r.data?.layout_version ?? 0
      }
      if (request !== generation) return
      const { data, error } = await (supabase as any).rpc('save_workspace', {
        p_mobile: device === 'mobile',
        p_layout: next,
        p_pins: pins ?? null,
        p_version: version,
      })
      if (request !== generation) return
      if (error || typeof data !== 'number') throw error ?? Error()
      if (!data) {
        problem.value = 'conflict'
        return
      }
      value.value = { ...value.value, version: data, pending: undefined }
      problem.value = ''
      cache()
      if (overwrite) await load()
    } catch {
      if (request === generation) problem.value = 'syncError'
    } finally {
      if (request === generation) busy.value = false
    }
  }
  function retry() {
    const { pending, pins } = value.value
    if (pending && value.value[pending]) return save(pending, value.value[pending], pins, problem.value === 'conflict')
    return load()
  }
  watch(
    user,
    (id) => {
      generation++
      busy.value = false
      problem.value = ''
      localError.value = false
      value.value = { version: 0 }
      if (!id) return
      try {
        const data = JSON.parse(localStorage.getItem(key.value + ':v2') ?? 'null')
        if (data && Number.isInteger(data.version))
          value.value = { ...data, pending: ['mobile', 'desktop'].includes(data.pending) ? data.pending : undefined }
        value.value.pins = validPins(JSON.parse(localStorage.getItem(key.value) ?? 'null'))
      } catch {
        localError.value = true
      }
      if (value.value.pending) problem.value = 'syncError'
      else void load()
    },
    { immediate: true },
  )
  return { value, busy, problem, localError, load, save, retry }
}

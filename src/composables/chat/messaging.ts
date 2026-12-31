import { computed, inject, onScopeDispose, provide, ref, shallowRef, watch, type InjectionKey } from 'vue'
import { supabase } from '@/lib/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface Room {
  room: string
  category: 'support' | 'audit' | 'family' | 'dm' | 'archive'
  title: string | null
  company: string | null
  supervised: boolean
  preview: string | null
  stamp: string | null
  edits: number
  latest: number
  unread: number
  waiting: boolean
  seen: number
  received: number
  aliases: string[]
}
export interface Entry {
  seq: number
  id: string
  sender: string
  author: string
  staff: boolean
  body: string
  created_at: string
  order_id: string | null
  order_no: string | null
  history?: { body: string; edited_at: string }[]
  images: string[]
  reply: string | null
  reactions: Record<string, number>
  previously_read: boolean
  removed: boolean
}
export interface Outgoing {
  target: string
  nonce: string
  content: string
  card?: string
  quoted?: string
  picture?: string
  file?: File
  failed?: boolean
}
export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase as SupabaseClient).rpc(name, args)
  if (error) throw error
  return data as T
}
export async function sendMessage(m: Outgoing, owner: string) {
  if (m.file && !m.picture) {
    const path = owner + '/' + m.nonce + (m.file.type.startsWith('audio/') ? '.voice' : '')
    const { error } = await supabase.storage.from('im-images').upload(path, m.file)
    if (error && String(error.statusCode) !== '409') throw error
    m.picture = path
  }
  return rpc<number>('im_send', {
    target: m.target,
    nonce: m.nonce,
    content: m.content,
    card: m.card,
    picture: m.picture,
    quoted: m.quoted,
  })
}
export function mergeEntries(a: Entry[], b: Entry[]) {
  return Array.from(new Map([...a, ...b].map((m) => [m.seq, m])).values()).sort((x, y) => x.seq - y.seq)
}
export function createMessaging() {
  // The assistant has no IM room, remote participant, unread count or read receipts.
  const assistant = shallowRef<{ el: HTMLElement; human: () => void; dismiss: () => void }>()
  const guideRequest = shallowRef<{ term: string }>()
  const rooms = ref<Room[]>([]),
    owner = ref(''),
    busy = ref(true),
    failed = ref(false),
    outbox = ref<Outgoing[]>([])
  const badge = computed(() => rooms.value.reduce((sum, r) => sum + r.unread, 0))
  let generation = 0
  let queue = Promise.resolve()
  const waiting: { target?: string; done: Promise<void> }[] = []
  const delivered = new Map<string, number>()
  function refresh(target?: string) {
    const pending = waiting.find((job) => job.target === undefined || job.target === target)
    if (pending) return pending.done
    if (target === undefined && waiting.length) {
      // Promote the first unsent read. Later callers still settle after this full snapshot.
      waiting[0].target = undefined
      waiting.length = 1
      return waiting[0].done
    }
    const token = generation
    const job = { target, done: queue }
    waiting.push(job)
    queue = queue
      .then(async () => {
        if (generation !== token || waiting[0] !== job) return
        // New events after dispatch must schedule a fresh read, even for the same room.
        waiting.shift()
        if (!owner.value) return
        const { target } = job
        const rows = await rpc<Room[]>('im_inbox', { target })
        if (token !== generation) return
        const previous = new Map(rooms.value.map((r) => [r.room, r]))
        const next = target ? rooms.value.filter((r) => r.room !== target) : []
        for (const r of rows) {
          const old = previous.get(r.room)
          next.push(old && JSON.stringify(old) === JSON.stringify(r) ? old : r)
          if (r.unread && r.latest && r.category !== 'audit' && (delivered.get(r.room) ?? 0) < r.latest) {
            delivered.set(r.room, r.latest)
            void rpc('im_ack', { target: r.room, position_: r.latest, opened: false }).catch(() => {
              if (token === generation && delivered.get(r.room) === r.latest) delivered.delete(r.room)
            })
          }
        }
        rooms.value = next.sort((a, b) => b.latest - a.latest || (a.title ?? '').localeCompare(b.title ?? ''))
        failed.value = false
      })
      .catch(() => {
        if (token === generation) failed.value = true
      })
      .finally(() => {
        if (token === generation) busy.value = false
      })
    job.done = queue
    return job.done
  }
  async function submit(m: Outgoing) {
    if (!owner.value) return
    const token = generation
    outbox.value = [...outbox.value.filter((x) => x.nonce !== m.nonce), { ...m, failed: false }]
    try {
      await sendMessage(m, owner.value)
      if (token !== generation) return
      outbox.value = outbox.value.filter((x) => x.nonce !== m.nonce)
      await refresh(m.target)
    } catch {
      if (token !== generation) return
      const pending = outbox.value.find((x) => x.nonce === m.nonce)
      if (pending) pending.failed = true
    }
  }
  function connect(id: string) {
    generation++
    assistant.value = undefined
    guideRequest.value = undefined
    owner.value = id
    rooms.value = []
    outbox.value = []
    delivered.clear()
    busy.value = !!id
    failed.value = false
    queue = Promise.resolve()
    waiting.length = 0
    if (!id) return
    let connected = false
    const token = generation
    const pending = new Set<string>()
    let timer: number | undefined
    function sync() {
      if (document.hidden || token !== generation) return
      void refresh()
    }
    const channel = supabase
      .channel('im:' + id + ':' + token)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'im_events' }, (event) => {
        const room = (event.new as { room?: string }).room
        if (!room || document.hidden || token !== generation) return
        pending.add(room)
        if (timer === undefined)
          timer = window.setTimeout(() => {
            timer = undefined
            if (token !== generation) return
            if (pending.size > 5) sync()
            else pending.forEach((r) => void refresh(r))
            pending.clear()
          }, 90)
      })
      .subscribe((status) => {
        connected = status === 'SUBSCRIBED'
        if (connected) sync()
      })
    sync()
    const poll = window.setInterval(() => {
      if (!connected || failed.value) sync()
    }, 4000)
    const repair = window.setInterval(sync, 45000)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
    return () => {
      clearInterval(poll)
      clearInterval(repair)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('online', sync)
      void supabase.removeChannel(channel)
    }
  }
  return { rooms, busy, failed, badge, owner, refresh, connect, submit, outbox, assistant, guideRequest }
}
const key: InjectionKey<ReturnType<typeof createMessaging>> = Symbol('messaging')
export function provideMessaging(user: () => string) {
  const service = createMessaging()
  provide(key, service)
  watch(
    user,
    (id, _, cleanup) => {
      const stop = service.connect(id)
      if (stop) cleanup(stop)
    },
    { immediate: true },
  )
  onScopeDispose(() => service.connect(''))
  return service
}
export function useMessaging() {
  return inject(key)!
}

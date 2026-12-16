import { onMounted, onBeforeUnmount } from 'vue'
import { supabase } from '@/lib/supabase'
import { fetchPeerNames } from './conversationQueries'
import { INTERNAL_ACCOUNT_ID } from './peer'
import { conversations } from './conversationList'
import { conversationsCache } from './cache'
import type { ChatMessage } from '@/types/chat'

let sequence = 0
export function useInbox(
  refresh: () => Promise<unknown>,
  self: () => string | undefined,
  active: () => boolean = () => true,
) {
  let channel: ReturnType<typeof supabase.channel> | undefined
  let timer: number | undefined
  let retry: number | undefined
  let busy = false
  let stopped = false
  let connected = false
  let version = 0
  const seen = new Set<string>()
  const sync = async () => {
    if (stopped || !active() || document.hidden || busy) return
    busy = true
    const start = version
    try {
      await refresh()
    } finally {
      busy = false
      if (version !== start) schedule()
    }
  }
  function schedule() {
    clearTimeout(retry)
    retry = window.setTimeout(sync, 350)
  }
  function receive(m: ChatMessage, insert: boolean) {
    if (stopped || !active() || !m?.conversation_id) return
    if (insert) {
      if (seen.has(m.id)) return
      seen.add(m.id)
      if (seen.size > 500) seen.delete(seen.values().next().value!)
    }
    version++
    conversationsCache.clear()
    const rows = conversations.value
    const i = rows.findIndex((c) => c.id === m.conversation_id)
    if (i < 0 || m.deleted_at) {
      schedule()
      return
    }
    const c = rows[i]
    const time = Date.parse(m.created_at)
    const last = Date.parse(c.last_message?.created_at ?? '')
    if (time < last || (!insert && time !== last)) return
    if (
      insert &&
      (c.last_message?.id === m.id || (!c.last_message?.id && time === last && c.last_message?.body === m.body))
    )
      return
    if (!insert && c.last_message?.id && c.last_message.id !== m.id) return
    c.last_message = {
      id: m.id,
      body: m.body,
      created_at: m.created_at,
      sender_id: m.sender_id,
      message_type: m.message_type,
    }
    c.last_message_at = m.created_at
    if (
      insert &&
      m.sender_id !== self() &&
      (c.account_id === INTERNAL_ACCOUNT_ID || !c.assigned?.full_name) &&
      !c.peer_name
    ) {
      void fetchPeerNames([c.id])
        .then((names) => {
          if (!stopped && names.has(c.id)) c.peer_name = names.get(c.id)
        })
        .catch(() => {})
    }
    if (insert && m.sender_id !== self()) c.unread_count = (c.unread_count ?? 0) + 1
    if (i > 0 && insert) {
      rows.splice(i, 1)
      const at = rows.findIndex((r) => Date.parse(r.last_message_at ?? '') < time || !r.last_message_at)
      rows.splice(at < 0 ? rows.length : at, 0, c)
    }
  }
  onMounted(() => {
    if (!active()) return
    void sync()
    try {
      channel = supabase
        .channel('inbox:' + ++sequence)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) =>
          receive(p.new as ChatMessage, true),
        )
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, (p) =>
          receive(p.new as ChatMessage, false),
        )
        .subscribe((status) => {
          connected = status === 'SUBSCRIBED'
          if (connected && !stopped) schedule()
        })
    } catch (e) {
      console.warn('[chat] inbox realtime unavailable, using polling', e)
    }
    let ticks = 0
    timer = window.setInterval(() => {
      if (!connected || ++ticks % 4 === 0) void sync()
    }, 8000)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
  })
  onBeforeUnmount(() => {
    stopped = true
    clearInterval(timer)
    clearTimeout(retry)
    if (channel) void supabase.removeChannel(channel)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('online', sync)
  })
}

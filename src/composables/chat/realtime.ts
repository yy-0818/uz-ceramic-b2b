import { supabase } from '@/lib/supabase'
import { getCurrentUser, throttledHeartbeat } from '../useSharedAuthUser'
import type { ChatMember, ChatMessage, ChatPresence, ChatPresenceStatus } from '@/types/chat'
import { getOrSetInFlight, isCacheValid, messagesCache, membersCache, typingCache } from './cache'

/**
 * 推导某个用户的"在线状态" — 基于 last_seen_at
 *  - < 60s   → online
 *  - < 5min  → away
 *  - else    → offline
 */
export function presenceState(iso: string | null | undefined, raw?: ChatPresenceStatus): ChatPresenceStatus {
  if (raw === 'offline') return 'offline'
  if (!iso) return 'offline'
  const diff = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diff)) return 'offline'
  if (diff < 60_000) return 'online'
  if (diff < 5 * 60_000) return 'away'
  return 'offline'
}

// Typing 广播 (6s TTL)
export const notifyTyping = async (conversationId: string): Promise<void> => {
  const me = await getCurrentUser()
  if (!me) return
  const nowIso = new Date().toISOString()
  const expires = new Date(Date.now() + 6_000).toISOString()
  const { error } = await (supabase.from('chat_typing') as any).upsert(
    {
      conversation_id: conversationId,
      user_id: me.id,
      started_at: nowIso,
      expires_at: expires,
    },
    { onConflict: 'conversation_id,user_id' },
  )
  if (error && typeof console !== 'undefined') {
    console.warn('[chat] notifyTyping failed', error)
  }
}

/**
 * 拉一个会话"正在输入的人" (排除自己, 排除已过期)
 */
export const fetchTyping = async (conversationId: string): Promise<{ user_id: string; full_name: string | null }[]> => {
  // 缓存命中直接返回（避免频繁 SELECT）
  const TYPING_CACHE_TTL_MS = 5_000

  return getOrSetInFlight(
    typingCache,
    conversationId,
    async () => {
      const me = await getCurrentUser()
      const { data, error } = await supabase
        .from('chat_typing')
        .select(
          `
        user_id,
        user:users!chat_typing_user_id_fkey(id, full_name, role)
      `,
        )
        .eq('conversation_id', conversationId)
        .gt('expires_at', new Date().toISOString())
      if (error) return []
      const list = (data ?? []) as any[]
      return list
        .filter((r) => r.user_id !== me?.id)
        .map((r) => ({ user_id: r.user_id, full_name: r.user?.full_name ?? null }))
    },
    TYPING_CACHE_TTL_MS,
  )
}

// 在线状态 upsert
export const heartbeat = async (deviceId = 'web', status: ChatPresenceStatus = 'online'): Promise<void> => {
  // 模块级节流：25 秒内的多次心跳自动合并为 1 次
  return throttledHeartbeat(async () => {
    const me = await getCurrentUser()
    if (!me) return
    const { error } = await supabase.from('chat_presence').upsert({
      user_id: me.id,
      device_id: deviceId,
      status,
      last_seen_at: new Date().toISOString(),
    } as any)
    if (error) {
      // 心跳失败不阻塞 UI
      if (typeof console !== 'undefined') console.warn('[chat] heartbeat failed', error)
    }
  })
}

export const fetchPresence = async (userIds: string[]): Promise<ChatPresence[]> => {
  if (userIds.length === 0) return []
  const { data, error } = await supabase
    .from('chat_presence')
    .select(
      `
      user_id, device_id, status, last_seen_at, updated_at,
      user:users!chat_presence_user_id_fkey(id, full_name, role, account_id)
    `,
    )
    .in('user_id', userIds)
  if (error) throw error
  return (data ?? []) as ChatPresence[]
}

// Realtime 订阅（控制器）
export const subscribeConversation = (
  conversationId: string,
  onMessage: (msg: ChatMessage) => void,
  onMember: (member: ChatMember) => void,
  onUpdated?: (msg: ChatMessage) => void,
): { unsubscribe: () => Promise<void> } => {
  const channel = supabase
    .channel(`chat:${conversationId}`, {
      config: { broadcast: { self: false }, presence: { key: '' } },
    })
    .on(
      'postgres_changes' as any,
      { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversationId}` },
      (payload: any) => {
        const m = payload?.new as ChatMessage
        if (m) {
          // 把新消息 append 到缓存（而不是清空）
          // - 避免下次打开会话时 cache miss 又查 DB
          // - realtime 回调已经把消息推到 UI，缓存里也有，无需重拉
          const entry = messagesCache.get(conversationId)
          if (entry && isCacheValid(entry)) {
            // 仅在该消息还没在缓存里时 append（避免重复）
            if (!entry.data.some((x) => x.id === m.id)) {
              entry.data = [...entry.data, m]
            }
          }
          onMessage(m)
        }
      },
    )
    .on(
      'postgres_changes' as any,
      { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversationId}` },
      (payload: any) => {
        const m = payload?.new as ChatMessage
        if (!m) return
        // UPDATE（编辑/撤回）: 就地替换缓存里的旧消息
        const entry = messagesCache.get(conversationId)
        if (entry && isCacheValid(entry)) {
          const idx = entry.data.findIndex((x) => x.id === m.id)
          if (idx !== -1) {
            entry.data = [...entry.data.slice(0, idx), m, ...entry.data.slice(idx + 1)]
          }
        }
        if (onUpdated) onUpdated(m)
        else onMessage(m) // 兼容旧调用方
      },
    )
    .on(
      'postgres_changes' as any,
      {
        event: '*',
        schema: 'public',
        table: 'chat_conversation_members',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload: any) => {
        const m = payload?.new as ChatMember | null
        if (m) {
          // 成员状态变更（如已读位置变更），就地更新缓存里的成员
          const entry = membersCache.get(conversationId)
          if (entry && isCacheValid(entry)) {
            const idx = entry.data.findIndex((x) => x.id === m.id)
            if (idx !== -1) {
              entry.data = [...entry.data.slice(0, idx), m, ...entry.data.slice(idx + 1)]
            } else {
              entry.data = [...entry.data, m]
            }
          }
          onMember(m)
        }
      },
    )
    .subscribe()
  return {
    unsubscribe: async () => {
      try {
        // 真正等待 channel 断开（避免下次重新订阅时残留回调）
        await channel.unsubscribe()
        supabase.removeChannel(channel)
      } catch {
        /* ignore */
      }
    },
  }
}

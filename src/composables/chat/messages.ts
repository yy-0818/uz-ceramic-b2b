import { translate as msgText } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { getCurrentUser } from '../useSharedAuthUser'
import type { ChatMember, ChatMessage, ChatMessageAttachment, ChatMessageMetadata, ChatSearchHit } from '@/types/chat'
import {
  type CacheEntry,
  attachmentsCache,
  attachmentsInFlight,
  cacheRevision,
  conversationMessageCounts,
  getCached,
  getOrSetInFlight,
  membersCache,
  messagesCache,
  metadataCache,
  metadataInFlight,
  MESSAGE_COUNT_TTL_MS,
  setCached,
} from './cache'

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

// 拉单个会话的成员 + 其它信息
export const fetchMembers = async (
  conversationId: string,
  options?: { skipCache?: boolean },
): Promise<ChatMember[]> => {
  // skipCache 强制重拉
  if (options?.skipCache) {
    membersCache.delete(conversationId)
  }
  return getOrSetInFlight(membersCache, conversationId, async () => {
    const { data, error } = await supabase
      .from('chat_conversation_members')
      .select(
        `
        id, conversation_id, user_id, member_type,
        last_read_message_id, last_read_at, joined_at, left_at,
        user:users!chat_conversation_members_user_id_fkey(id, full_name, role, account_id)
      `,
      )
      .eq('conversation_id', conversationId)
      .is('left_at', null)
    if (error) throw error
    return (data ?? []) as ChatMember[]
  })
}

const MESSAGE_SELECT = `
  id, conversation_id, sender_id, message_type, message_kind, body,
  client_message_id, reply_to_id, created_at, edited_at, deleted_at,
  sender:users!chat_messages_sender_id_fkey(id, full_name, role)
`

async function queryMessages(conversationId: string, limit: number, before?: string): Promise<ChatMessage[]> {
  let query = supabase
    .from('chat_messages')
    .select(MESSAGE_SELECT)
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
  if (before) {
    const { data: cursor, error } = await supabase
      .from('chat_messages')
      .select('created_at')
      .eq('id', before)
      .maybeSingle<Pick<ChatMessage, 'created_at'>>()
    if (error) throw error
    if (!cursor?.created_at) return []
    if (!/^[0-9a-f-]{36}$/i.test(before)) throw Error('Invalid message cursor')
    query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${before})`)
  }
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as ChatMessage[]).slice().reverse()
}

// 只缓存最新一页，较早的消息按需读取。
export const fetchMessages = async (
  conversationId: string,
  limitOrOpts: number | { limit?: number; before?: string } = 50,
  options?: { skipCache?: boolean },
): Promise<ChatMessage[]> => {
  // 兼容旧调用: fetchMessages(id, 100, { skipCache })
  const opts = typeof limitOrOpts === 'object' ? limitOrOpts : { limit: limitOrOpts }
  const limit = opts.limit ?? 50
  const before = opts.before

  if (before) return queryMessages(conversationId, limit, before)
  if (options?.skipCache) messagesCache.delete(conversationId)
  return getOrSetInFlight(messagesCache, conversationId, () => queryMessages(conversationId, limit))
}

export const fetchMessageCount = async (conversationId: string): Promise<number> => {
  return getOrSetInFlight(
    conversationMessageCounts,
    conversationId,
    async () => {
      const { count, error } = await supabase
        .from('chat_messages')
        .select('*', { count: 'exact', head: true })
        .eq('conversation_id', conversationId)
        .is('deleted_at', null)
      if (error) throw error
      return count ?? 0
    },
    MESSAGE_COUNT_TTL_MS,
  )
}

// 发送消息 (idempotent based on client_message_id)
export const sendMessage = async (
  conversationId: string,
  body: string,
  clientMessageId: string = uuid(),
  replyToId: string | null = null,
): Promise<ChatMessage> => {
  const me = await getCurrentUser()
  if (!me) throw new Error(msgText('interfaceText.login'))
  const trimmed = body.trim()
  if (!trimmed) throw new Error(msgText('clientErrors.blank'))

  const { data, error } = await supabase
    .from('chat_messages')
    .insert({
      conversation_id: conversationId,
      sender_id: me.id,
      message_type: 'text',
      message_kind: 'text',
      body: trimmed,
      client_message_id: clientMessageId,
      reply_to_id: replyToId,
    } as any)
    .select(MESSAGE_SELECT)
    .single()
  if (error) {
    // 重复 client_message_id → idempotent: 返回已存在的那条
    if ((error as any).code === '23505') {
      const { data: existing } = await supabase
        .from('chat_messages')
        .select(MESSAGE_SELECT)
        .eq('sender_id', me.id)
        .eq('client_message_id', clientMessageId)
        .maybeSingle()
      if (existing) return existing as ChatMessage
    }
    throw error
  }
  return data as ChatMessage
}

// 发送订单卡片
//   - 通过 RPC 一次性写消息 + metadata
export const sendOrderCard = async (
  conversationId: string,
  orderId: string,
  clientMessageId: string = uuid(),
): Promise<{ messageId: string }> => {
  const { data, error } = await (supabase as any).rpc('rpc_chat_create_order_card_message', {
    p_conversation: conversationId,
    p_order_id: orderId,
    p_client_message_id: clientMessageId,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  return { messageId: row?.message_id }
}

// 编辑 / 撤回
export const editMessage = async (messageId: string, newBody: string): Promise<void> => {
  const { error } = await (supabase as any).rpc('rpc_chat_edit_message', {
    p_message_id: messageId,
    p_new_body: newBody,
  })
  if (error) throw error
}

export const deleteMessage = async (messageId: string): Promise<void> => {
  const { error } = await (supabase as any).rpc('rpc_chat_soft_delete_message', {
    p_message_id: messageId,
  })
  if (error) throw error
}

// 消息搜索 (staff 偏多)
export const searchMessages = async (
  keyword: string,
  accountId?: string | null,
  limit = 50,
): Promise<ChatSearchHit[]> => {
  const { data, error } = await (supabase as any).rpc('rpc_chat_search_messages', {
    p_keyword: keyword,
    p_account_id: accountId ?? null,
    p_limit: limit,
  })
  if (error) throw error
  return (data ?? []) as ChatSearchHit[]
}

// 先组装同一消息的完整结果，再写缓存。空结果也缓存，避免重复查询。
async function fetchByMessage<T>(
  messageIds: string[],
  skipCache: boolean,
  cache: Map<string, CacheEntry<T>>,
  pending: Map<string, Promise<Record<string, T>>>,
  query: (ids: string[]) => Promise<Record<string, T>>,
): Promise<Record<string, T>> {
  const revision = cacheRevision
  const result: Record<string, T> = {}
  const missing: string[] = []
  for (const id of new Set(messageIds)) {
    const cached = skipCache ? undefined : getCached(cache, id)
    if (cached === undefined) missing.push(id)
    else result[id] = cached
  }
  if (!missing.length) return result
  const key = missing.slice().sort().join(',')
  let request = pending.get(key)
  if (!request) {
    request = query(missing)
      .then((rows) => {
        if (revision !== cacheRevision || pending.get(key) !== request) return {}
        for (const id of missing) setCached(cache, id, rows[id])
        return rows
      })
      .finally(() => {
        if (pending.get(key) === request) pending.delete(key)
      })
    pending.set(key, request)
  }
  const rows = await request
  return revision === cacheRevision ? { ...result, ...rows } : {}
}

export function fetchAttachments(messageIds: string[], options?: { skipCache?: boolean }) {
  return fetchByMessage(messageIds, !!options?.skipCache, attachmentsCache, attachmentsInFlight, async (ids) => {
    const { data, error } = await supabase
      .from('chat_message_attachments')
      .select('id, message_id, storage_path, mime, size_bytes, width, height')
      .in('message_id', ids)
    if (error) throw error
    const grouped: Record<string, ChatMessageAttachment[]> = {}
    for (const id of ids) grouped[id] = []
    for (const row of (data ?? []) as ChatMessageAttachment[]) grouped[row.message_id].push(row)
    return grouped
  })
}

export function fetchMetadata(messageIds: string[], options?: { skipCache?: boolean }) {
  return fetchByMessage(messageIds, !!options?.skipCache, metadataCache, metadataInFlight, async (ids) => {
    const { data, error } = await supabase
      .from('chat_message_metadata')
      .select('message_id, payload, updated_at')
      .in('message_id', ids)
    if (error) throw error
    const grouped: Record<string, ChatMessageMetadata> = {}
    for (const id of ids) grouped[id] = { message_id: id, payload: {}, updated_at: '' }
    for (const row of (data ?? []) as ChatMessageMetadata[]) grouped[row.message_id] = row
    return grouped
  })
}

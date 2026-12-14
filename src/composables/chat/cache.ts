import type {
  ChatConversation,
  ChatMember,
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageMetadata,
} from '@/types/chat'

const CACHE_TTL_MS = 5 * 60_000 // 5 分钟内复用缓存（消息是历史数据，很少变化）
export const LIST_CACHE_TTL_MS = 30_000 // 会话列表缓存更短（未读数/最后消息会变）

export interface CacheEntry<T> {
  data: T
  timestamp: number
  inFlight?: Promise<T>
}

// 消息缓存：按 conversationId 缓存
export const messagesCache = new Map<string, CacheEntry<ChatMessage[]>>()
// 成员缓存：按 conversationId 缓存
export const membersCache = new Map<string, CacheEntry<ChatMember[]>>()
// 附件缓存：按 messageId 缓存
export const attachmentsCache = new Map<string, CacheEntry<ChatMessageAttachment[]>>()
// 元数据缓存
export const metadataCache = new Map<string, CacheEntry<ChatMessageMetadata>>()
// 会话列表缓存（key: 'customer' / 'staff:open' / 'staff:closed' / 'staff:archived' / 'staff:all'）
export const conversationsCache = new Map<string, CacheEntry<ChatConversation[]>>()

// 消息总数缓存（用于判断"是否还有更多历史"）
export const conversationMessageCounts = new Map<string, CacheEntry<number>>()
export const MESSAGE_COUNT_TTL_MS = 60_000

// 附件 / 元数据的 in-flight 缓存（key = sorted messageIds 拼接）
export const attachmentsInFlight = new Map<string, Promise<Record<string, ChatMessageAttachment[]>>>()
export const metadataInFlight = new Map<string, Promise<Record<string, ChatMessageMetadata>>>()

// typing 缓存（TTL 5 秒，因为 typing 状态变化很快）
export const typingCache = new Map<string, CacheEntry<{ user_id: string; full_name: string | null }[]>>()

export function isCacheValid<T>(entry: CacheEntry<T> | undefined, ttl = CACHE_TTL_MS): boolean {
  if (!entry || entry.inFlight) return false
  return Date.now() - entry.timestamp < ttl
}

export function getCached<T>(map: Map<string, CacheEntry<T>>, key: string, ttl = CACHE_TTL_MS): T | undefined {
  const entry = map.get(key)
  if (isCacheValid(entry, ttl)) return entry!.data
  if (entry && !entry.inFlight) map.delete(key)
  return undefined
}

export function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, data: T): void {
  map.set(key, { data, timestamp: Date.now() })
}

/**
 * 复用正在请求中的 promise，避免并发请求同一资源
 */
export function getOrSetInFlight<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  factory: () => Promise<T>,
  ttl = CACHE_TTL_MS,
): Promise<T> {
  const entry = map.get(key)
  if (entry?.inFlight) return entry.inFlight
  if (isCacheValid(entry, ttl)) return Promise.resolve(entry!.data)
  const revision = cacheRevision
  const p = factory()
  map.set(key, { data: entry?.data as T, timestamp: entry?.timestamp ?? 0, inFlight: p })
  p.then((data) => {
    if (revision !== cacheRevision || map.get(key)?.inFlight !== p) return
    map.set(key, { data, timestamp: Date.now() })
  }).catch((_e) => {
    if (revision !== cacheRevision || map.get(key)?.inFlight !== p) return
    // 失败时不清缓存（保留上次成功的数据），但要清 inFlight
    if (entry) {
      map.set(key, { data: entry.data, timestamp: entry.timestamp })
    } else {
      map.delete(key)
    }
  })
  return p
}

/**
 * 使指定会话的所有缓存失效（收到新消息、UPDATE 等时调用）
 */
export function invalidateConversationCache(conversationId: string): void {
  messagesCache.delete(conversationId)
  membersCache.delete(conversationId)
  conversationMessageCounts.delete(conversationId)
  typingCache.delete(conversationId)
  attachmentsInFlight.clear()
  metadataInFlight.clear()
  attachmentsCache.clear() // 附件分散在多个 key，简单起见全清
  metadataCache.clear()
}

/**
 * 仅查看消息缓存 (不触发请求), 用于切换会话时立刻渲染,
 * 避免 ChatMessageList 出现 loading → empty → messages 的抖动
 */
export function peekMessagesCache(conversationId: string): ChatMessage[] | undefined {
  const entry = messagesCache.get(conversationId)
  if (!entry || !isCacheValid(entry)) return undefined
  return entry.data
}

export function peekMembersCache(conversationId: string): ChatMember[] | undefined {
  const entry = membersCache.get(conversationId)
  if (!entry || !isCacheValid(entry)) return undefined
  return entry.data
}

/**
 * 等待正在进行的同 convId 消息请求 in-flight promise 完成 (例如外部预热),
 * 最多 maxMs, 让 ChatPanel openConversation 能复用 in-flight 数据并命中缓存
 */
export async function waitMessagesInFlight(conversationId: string, maxMs = 800): Promise<void> {
  const entry = messagesCache.get(conversationId)
  if (!entry?.inFlight) return
  let timer: number | undefined
  const timeoutP = new Promise<void>((resolve) => {
    timer = window.setTimeout(resolve, maxMs)
  })
  try {
    await Promise.race([entry.inFlight.catch(() => undefined), timeoutP])
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

export let cacheRevision = 0

/** 清空所有聊天缓存，并让旧请求失效。 */
export function clearChatCache(): void {
  cacheRevision++
  messagesCache.clear()
  membersCache.clear()
  attachmentsCache.clear()
  metadataCache.clear()
  conversationsCache.clear()
  typingCache.clear()
  conversationMessageCounts.clear()
  attachmentsInFlight.clear()
  metadataInFlight.clear()
  ensureConversationInFlight.clear()
}

/**
 * ensureConversation 的 in-flight dedup Map —— 同 (account_id, subject_order_id)
 * 并发调用复用同一 promise，避免多次插入同一会话/成员导致 23505 race。
 * Module-level singleton（跨 useChat() 实例共享，跟其它 cache 一致）。
 */
export const ensureConversationInFlight = new Map<string, Promise<ChatConversation>>()

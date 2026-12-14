/** 客服公共入口。各页面共享会话列表和缓存，退出登录时统一清理。 */
import { resetChatUpload } from './useChatUpload'
import {
  clearChatCache,
  invalidateConversationCache,
  peekMessagesCache,
  peekMembersCache,
  waitMessagesInFlight,
} from './chat/cache'
import {
  conversationState,
  resetConversationList,
  fetchConversations,
  listAdminConversations,
  invalidateList,
  groupByAccount,
} from './chat/conversationList'
import * as conversations from './chat/conversations'
import * as messages from './chat/messages'
import { fetchPresence, fetchTyping, heartbeat, notifyTyping, subscribeConversation } from './chat/realtime'

export type * from '@/types/chat'
export { presenceState } from './chat/realtime'
export { clearChatCache, invalidateConversationCache, peekMessagesCache, peekMembersCache, waitMessagesInFlight }

export function resetChat() {
  clearChatCache()
  resetConversationList()
  resetChatUpload()
}

/**
 * 简单的"几秒前/几分钟前/几小时前/几天前"相对时间。
 * 不引第三方 date-fns 避免再扩张 bundle。
 */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  if (diff < 0) return '刚刚'
  const s = Math.floor(diff / 1000)
  if (s < 60) return '刚刚'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  return new Date(iso).toLocaleDateString()
}

export function useChat() {
  return {
    ...conversationState,
    fetchConversations,
    listAdminConversations,
    groupByAccount,
    ...conversations,
    ...messages,
    notifyTyping,
    fetchTyping,
    heartbeat,
    fetchPresence,
    subscribeConversation,
    invalidateList,
    invalidateCache: invalidateConversationCache,
    peekMessagesCache,
    peekMembersCache,
    waitMessagesInFlight,
  }
}

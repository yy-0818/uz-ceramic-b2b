import { computed, ref, watch } from 'vue'
import { customerDirectory } from '@/lib/customerDirectory'
import type { ChatConversation, ChatConversationStatus } from '@/types/chat'
import { cacheRevision, conversationsCache, getOrSetInFlight, isCacheValid, LIST_CACHE_TTL_MS } from './cache'
import { queryCustomerConversations, queryStaffConversations } from './conversationQueries'

const directoryById = computed(() => new Map(customerDirectory.value.map((account) => [account.id, account])))
export const conversations = ref<ChatConversation[]>([])
watch([directoryById, conversations], ([directory, rows]) => {
  for (const conversation of rows) {
    const live = directory.get(conversation.account_id)
    if (live) conversation.account = { account_name: live.account_name, company_name: live.company_name }
  }
})
const loadingList = ref(false)
const listError = ref<string | null>(null)
const fetched = ref(false)

export const conversationState = {
  conversations: computed(() => conversations.value),
  loadingList: computed(() => loadingList.value),
  listError: computed(() => listError.value),
  fetched: computed(() => fetched.value),
}

let latestRequest = 0
let activeKey: string | null = null

export function invalidateList() {
  latestRequest++
  fetched.value = false
  loadingList.value = false
  conversationsCache.clear()
}

export function resetConversationList() {
  invalidateList()
  activeKey = null
  conversations.value = []
  listError.value = null
}

// 共享同一筛选条件的请求，只有当前筛选条件可以更新可见列表。
async function loadList(key: string, query: () => Promise<ChatConversation[]>, options?: { skipCache?: boolean }) {
  const revision = cacheRevision
  const request = ++latestRequest
  const changedFilter = activeKey !== key
  activeKey = key
  if (changedFilter) conversations.value = []
  if (options?.skipCache) conversationsCache.delete(key)
  loadingList.value = !conversations.value.length && !isCacheValid(conversationsCache.get(key), LIST_CACHE_TTL_MS)
  listError.value = null
  try {
    const rows = await getOrSetInFlight(conversationsCache, key, query, LIST_CACHE_TTL_MS)
    if (revision !== cacheRevision) return []
    if (request === latestRequest) mergeConversationsDiff(rows)
    return rows
  } catch (error) {
    if (revision === cacheRevision && request === latestRequest) {
      listError.value = (error as { message?: string })?.message ?? String(error)
      if (changedFilter) conversations.value = []
    }
    return []
  } finally {
    if (request === latestRequest) {
      fetched.value = revision === cacheRevision
      loadingList.value = false
    }
  }
}

export function fetchConversations(options?: { skipCache?: boolean }) {
  return loadList('customer', queryCustomerConversations, options)
}

export function listAdminConversations(
  status: ChatConversationStatus | 'all' = 'open',
  options?: { skipCache?: boolean },
) {
  return loadList('staff:' + status, () => queryStaffConversations(status), options)
}

// 轮询时复用未变化的会话引用，保留 markRead 刚写入的已读状态。
function mergeConversationsDiff(rows: ChatConversation[]) {
  const old = conversations.value
  const byId = new Map(old.map((row) => [row.id, row]))
  const next = rows.map((row) => {
    const existing = byId.get(row.id)
    if (
      !existing ||
      existing.last_message_at !== row.last_message_at ||
      existing.status !== row.status ||
      existing.peer_name !== row.peer_name ||
      existing.assigned?.full_name !== row.assigned?.full_name ||
      existing.assigned_to !== row.assigned_to ||
      existing.last_message?.body !== row.last_message?.body
    )
      return row

    return existing.unread_count === row.unread_count &&
      existing.last_message?.created_at === row.last_message?.created_at
      ? existing
      : row
  })
  if (next.length !== old.length || next.some((row, index) => row !== old[index])) conversations.value = next
}

// 工作台分组: 按 account_id 聚合
// - 返回: 每个 account 的 "聊天分组", 下面是 ordered 会话列表
export const groupByAccount = (rows: ChatConversation[] = conversations.value) => {
  const groups = new Map<
    string,
    {
      account_id: string
      account_name: string
      company_name: string
      conversations: ChatConversation[]
      total_unread: number
      latest_message_at: string | null
    }
  >()
  for (const c of rows) {
    const key = c.account_id
    if (!groups.has(key)) {
      groups.set(key, {
        account_id: key,
        account_name: c.account?.account_name ?? '—',
        company_name: c.account?.company_name ?? '',
        conversations: [],
        total_unread: 0,
        latest_message_at: null,
      })
    }
    const g = groups.get(key)!
    g.conversations.push(c)
    g.total_unread += c.unread_count ?? 0
    const ts = c.last_message_at ?? c.updated_at
    if (ts && (!g.latest_message_at || ts > g.latest_message_at)) {
      g.latest_message_at = ts
    }
  }
  const list = Array.from(groups.values()).sort((a, b) => {
    if (!a.latest_message_at) return 1
    if (!b.latest_message_at) return -1
    return b.latest_message_at.localeCompare(a.latest_message_at)
  })
  for (const g of list) {
    g.conversations.sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
  }
  return list
}

<!--
  ChatPanel —— 单会话聊天面板 (M2)
  - 自动 ensureConversation (account_id + subject_order_id)
  - 拉历史 + 轮询会话增量
  - 本地 optimistic 发送 (文本 + 图片) + 失败重试
  - 标记已读
  - 支持 '发送订单卡片' 按钮触发外部函数 (OrderDetailPage 提供)
  - 支持 signed URL 预取 + 一次性下发到 ChatBubble
-->
<script setup lang="ts">
import { confirmAction, promptAction, notify } from '@/composables/useFeedback'
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { Package, ArrowRightLeft, UserPlus, X } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import {
  useChat,
  peekMessagesCache,
  peekMembersCache,
  waitMessagesInFlight,
  type ChatMessage,
  type ChatMember,
  type ChatConversation,
  type ChatMessageAttachment,
  type ChatMessageMetadata,
  presenceState,
} from '@/composables/useChat'
import { useChatUpload } from '@/composables/useChatUpload'
import { useAuth } from '@/composables/useAuth'
import { useOrderStatusCache } from '@/composables/useOrderStatusCache'
import { useTeamMembers } from '@/composables/useTeamMembers'
import { useMessageReactions } from '@/composables/useMessageReactions'
import { customerDirectory, readCustomerDirectory } from '@/lib/customerDirectory'
import type { OrderCardInfo } from './ChatOrderCard.vue'
import ChatComposer, { type PendingImage } from './ChatComposer.vue'
import ChatStatusDot from './ChatStatusDot.vue'
import ChatAvatar from './ChatAvatar.vue'
import Button from '@/components/ui/Button.vue'
import ChatPanelHeader from './ChatPanelHeader.vue'
import ChatMessageList, { type ChatRow } from './ChatMessageList.vue'
import ChatEditBar from './ChatEditBar.vue'

const props = defineProps<{
  accountId: string
  subjectOrderId?: string | null
  contextLabel?: string
  to?: 'customer' | 'staff'
  /** 嵌入式使用 (OrderDetailPage 嵌入) 时隐藏顶部 */
  embedded?: boolean
  /** 嵌入式使用, 允许关闭面板 (父组件通过 v-model 控制) */
  visible?: boolean
  /** M2: 由外部提供 "发送订单卡片" 函数. 返回 Promise<string|void> (消息 ID). */
  sendOrderCardHandler?: () => Promise<string | void> | string | void
  /** M2: 当前订单的订单卡片信息 (客服/客户在订单详情下) */
  orderCardInfo?: Omit<OrderCardInfo, 'order_id'> | null
}>()

const emit = defineEmits<{
  close: []
  message: [msg: ChatMessage]
}>()

const { t } = useI18n()
const chat = useChat()
const uploader = useChatUpload()
const { appUser } = useAuth()
const statusCache = useOrderStatusCache()
const reactionsComposable = useMessageReactions()

const conversation = ref<ChatConversation | null>(null)
const members = ref<ChatMember[]>([])
const messages = ref<ChatMessage[]>([])
const loading = ref(true) // 默认 loading=true: 避免首次渲染显示"暂无消息"导致的闪烁
const loadError = ref<string | null>(null)
const connection = ref<'online' | 'reconnecting' | 'offline'>(navigator.onLine ? 'online' : 'offline')
const lastMessageId = ref<string | null>(null)

// 分页 (向上滚动加载更久远的消息)
const loadingMore = ref(false)
const hasMore = ref(true)
const PAGE_SIZE = 50

// M2: 附件 + metadata
const attachmentsByMessage = ref<Record<string, ChatMessageAttachment[]>>({})
const metadataByMessage = ref<Record<string, ChatMessageMetadata>>({})
const signedUrls = ref<Record<string, string>>({})

let typingTimer: number | undefined
const onTyping = () => {
  if (!conversation.value) return
  if (typingTimer) return
  typingTimer = window.setTimeout(() => {
    typingTimer = undefined
  }, 4000)
  chat.notifyTyping(conversation.value.id).catch(() => {
    /* ignore */
  })
}

// M2: 待上传图片 (composer 推入)
interface PendingUpload extends PendingImage {
  status: 'uploading' | 'failed' | 'sent'
  failure?: string
}
const pendingUploads = ref<PendingUpload[]>([])

// Phase 3: typing
const typingUsers = ref<{ user_id: string; full_name: string | null }[]>([])

// Phase 3.5: 编辑 / 撤回
const editingMessage = ref<ChatMessage | null>(null)
const editDraft = ref('')
const editSubmitting = ref(false)

// Phase 3.5: 转接
const { members: staffOptions, load: loadTeam } = useTeamMembers()
const showTransferMenu = ref(false)
const showActionMenu = ref(false)

// 本地发送中的文本消息
interface PendingMessage {
  client_message_id: string
  reply_to_id: string | null
  body: string
  created_at: string
  status: 'pending' | 'failed'
  failure?: string
}
const pending = ref<PendingMessage[]>([])

// 子组件引用
const messageList = ref<InstanceType<typeof ChatMessageList> | null>(null)

const scrollToBottom = () => {
  messageList.value?.scrollToBottom()
}

function localMessage(id: string, kind: 'text' | 'image', body: string, createdAt: string): ChatMessage {
  const sender = appUser.value
  return {
    id,
    conversation_id: conversation.value?.id ?? '',
    sender_id: sender?.id ?? '',
    message_type: 'text',
    message_kind: kind,
    body,
    client_message_id: id,
    reply_to_id: null,
    created_at: createdAt,
    edited_at: null,
    deleted_at: null,
    sender: {
      id: sender?.id ?? '',
      full_name: sender?.full_name ?? null,
      role: sender?.role ?? 'customer',
    },
  }
}

const rows = computed<ChatRow[]>(() => {
  const out: ChatRow[] = []
  let lastDate = ''
  const pushDate = (iso: string) => {
    const d = new Date(iso).toDateString()
    if (d !== lastDate) {
      out.push({ kind: 'date', iso })
      lastDate = d
    }
  }
  for (const m of messages.value) {
    pushDate(m.created_at)
    const delivery = Date.parse(m.created_at) <= lastReadAt.value ? 'read' : 'sent'
    out.push({ kind: 'msg', message: m, delivery })
  }
  for (const p of pending.value) {
    pushDate(p.created_at)
    out.push({
      kind: 'msg',
      message: localMessage(p.client_message_id, 'text', p.body, p.created_at),
      delivery: p.status,
      failure: p.failure,
    })
  }
  for (const u of pendingUploads.value) {
    const nowIso = new Date().toISOString()
    pushDate(nowIso)
    out.push({
      kind: 'msg',
      message: localMessage(u.clientMessageId, 'image', '[图片]', nowIso),
      delivery: u.status === 'failed' ? 'failed' : 'pending',
      failure: u.failure,
    })
  }
  if (typingUsers.value.length) out.push({ kind: 'typing' })
  return out
})

// UUID 不保证时序，用时间戳汇总其他成员最远的已读位置。
// 旧记录缺少 last_read_at 时，按消息 ID 找回对应的创建时间。
const lastReadAt = computed(() => {
  const user = appUser.value
  let latest = -Infinity
  if (!user) return latest
  for (const member of members.value) {
    if (member.user_id === user.id) continue
    const readAt =
      member.last_read_at ||
      (member.last_read_message_id && messageMap.value.get(member.last_read_message_id)?.created_at)
    if (!readAt) continue
    const time = Date.parse(readAt)
    if (time > latest) latest = time
  }
  return latest
})

let openInFlight: Promise<void> | null = null
let openingConversationId: string | null = null

const openConversation = async (opts?: { skipCache?: boolean; silent?: boolean }) => {
  // mutex: 同一会话并发请求直接复用
  const targetId = props.accountId ?? ''
  if (openInFlight && openingConversationId === targetId) {
    return openInFlight
  }
  const p = (async () => {
    loadError.value = null
    let loadingTimer: number | undefined
    try {
      const conv = await chat.ensureConversation({
        account_id: props.accountId,
        subject_order_id: props.subjectOrderId ?? null,
      })
      conversation.value = conv

      // 等 in-flight 预热完成 (ChatListPage 切会话时会主动调用 fetchMessages 预热)
      // 这样后续 peekMessagesCache 才能命中. 超时 2000ms 不再等待, 避免阻塞 UI
      // - 2000ms 是因为 8 个会话并联预热时 RPC roundtrip 累积可能超过 1s
      await waitMessagesInFlight(conv.id, 2000)

      // Fast path: 缓存命中 → 直接渲染, 不显示 loading, 避免抖动
      // 关键: 不预先 loading=true, 而是先尝试命中缓存.
      // 不再订阅 realtime postgres_changes (auth 切换 + 同 topic channel 复用
      // 会触发 'cannot add postgres_changes callbacks after subscribe()');
      // 改用本地 4 秒轮询保持新消息 + typing.
      if (!opts?.skipCache) {
        const cachedMs = peekMessagesCache(conv.id)
        const cachedMems = peekMembersCache(conv.id)
        if (cachedMs && cachedMems) {
          messages.value = cachedMs
          members.value = cachedMems
          lastMessageId.value = cachedMs.length > 0 ? cachedMs[cachedMs.length - 1].id : null
          hasMore.value = cachedMs.length >= PAGE_SIZE
          loading.value = false
          loadingMore.value = false
          await subscribeTyping(conv.id)
          scrollToBottom()
          startConversationPolling(conv.id)
          // 标记已读 (fire-and-forget, 触发乐观更新让侧边栏未读归零)
          if (lastMessageId.value) {
            chat.markRead(conv.id, lastMessageId.value).catch(() => {
              /* ignore */
            })
          }
          // 后台静默刷新 (拉新未读 / reactions 等), 不重置 UI
          void refreshInBackground(conv.id, lastMessageId.value)
          return
        }
      }

      // 缓存未命中, 延迟 120ms 才显示 loading, 避免网络快时 loading 一闪
      // 期间如果 silent=false, 用户看到的是"旧内容保留 + loading 不出现 → 新内容到达"
      if (!opts?.silent) {
        loadingTimer = window.setTimeout(() => {
          loading.value = true
        }, 120)
      }

      // Staff 接管: admin/checker 直接点开任意会话就能看 / 参与。
      //   - 原因: chat_messages / chat_conversation_members 的 SELECT RLS
      //     是 is_chat_member_of(conv_id), 如果当前 staff 不是成员就读不到消息
      //   - 修法: open 前先调 rpc_chat_join_conversation (upsert onConflict do nothing),
      //     幂等; customer 端调会被 RPC reject 'staff only', 但已被 try/catch 吞掉
      //     — 对 customer 端没有副作用 (customer auth.uid = 父账号 user_id,
      //     ensureConversation 那一步已经把自己插进去了)
      const role = appUser.value?.role
      if (role && role !== 'customer' && role !== 'fin_customer') {
        try {
          await chat.joinConversation(conv.id)
        } catch (e) {
          // 兜底: join 失败也不阻塞后续 fetch (RPC 可能 rejected, 网络问题等)
          // 让用户至少能看到基础信息, 接管失败时右上角管理员仍可在后续手动接管
          if (typeof console !== 'undefined') console.warn('[chat] joinConversation failed', e)
        }
      }

      const [ms, mems] = await Promise.all([
        chat.fetchMessages(conv.id, { limit: PAGE_SIZE }, { skipCache: opts?.skipCache }),
        chat.fetchMembers(conv.id, { skipCache: opts?.skipCache }),
      ])
      messages.value = ms
      members.value = mems
      lastMessageId.value = ms.length > 0 ? ms[ms.length - 1].id : null
      // 判断是否还有更多历史消息
      if (ms.length === 0) {
        hasMore.value = false
        loadingMore.value = false
      } else {
        // 用总数估值：ms.length < count → 还有更多
        // 或：直接判断 ms.length >= PAGE_SIZE（拉满一页就认为可能还有）
        chat
          .fetchMessageCount(conv.id)
          .then((total) => {
            hasMore.value = messages.value.length < total
          })
          .catch(() => {
            // 失败时假设拉满一页就还有更多（保守）
            hasMore.value = ms.length >= PAGE_SIZE
          })
      }
      await reloadExtras(
        ms.map((m) => m.id),
        { skipCache: opts?.skipCache },
      )
      if (lastMessageId.value) {
        chat.markRead(conv.id, lastMessageId.value).catch(() => {
          /* ignore */
        })
      }
      // Phase 3: 订阅 chat_typing
      await subscribeTyping(conv.id)
      // 启动会话消息轮询 (替代 postgres_changes realtime, 避免 socket pool 复用冲突)
      startConversationPolling(conv.id)
      scrollToBottom()
    } catch (e: any) {
      loadError.value = e?.message ?? String(e)
    } finally {
      if (loadingTimer) window.clearTimeout(loadingTimer)
      loading.value = false
      openingConversationId = null
      openInFlight = null
    }
  })()
  openInFlight = p
  openingConversationId = targetId
  return p
}

/**
 * 后台静默刷新: 缓存命中时, 不闪 loading, 后台拉取最新数据
 * 更新 messages/members 但保留当前 UI 滚动位置
 */
async function refreshInBackground(conversationId: string, currentLastId: string | null) {
  try {
    const [ms, mems] = await Promise.all([
      chat.fetchMessages(conversationId, { limit: PAGE_SIZE }, { skipCache: true }),
      chat.fetchMembers(conversationId, { skipCache: true }),
    ])
    // 仅在数据变化时更新, 避免无谓的 reactive 触发
    const last = ms.length > 0 ? ms[ms.length - 1].id : null
    if (last !== currentLastId || ms.length !== messages.value.length) {
      messages.value = ms
      lastMessageId.value = last
      hasMore.value = ms.length >= PAGE_SIZE
    }
    if (mems.length !== members.value.length) {
      members.value = mems
    }
  } catch {
    /* ignore */
  }
}

/**
 * 会话消息轮询: 每 4 秒拉一次最后一条消息时间之后的更新
 * 替代 postgres_changes realtime, 避免 supabase-js socket pool 复用导致
 * 'cannot add postgres_changes callbacks after subscribe()' 错误
 */
let messagePollTimer: number | undefined
let polledConvId: string | null = null

function startConversationPolling(conversationId: string) {
  stopConversationPolling()
  polledConvId = conversationId
  messagePollTimer = window.setInterval(async () => {
    if (!polledConvId || document.hidden) return
    try {
      // 拉最近的消息 (跳过缓存, 走 in-flight 去重),
      // 拿到后只 append 新消息 + 处理 UPDATE (编辑/撤回)
      const ms = await chat.fetchMessages(polledConvId, { limit: PAGE_SIZE }, { skipCache: true })
      if (ms.length === 0) return
      const lastCached = messages.value[messages.value.length - 1]
      const lastFetched = ms[ms.length - 1]
      // 拉到了更新 (最后一条 id 变化 或 数量变多)
      if (lastCached && lastFetched.id !== lastCached.id) {
        // 仅 append 比当前 lastCached 新的消息
        const lastCachedIdx = ms.findIndex((m) => m.id === lastCached.id)
        if (lastCachedIdx >= 0) {
          const newer = ms.slice(lastCachedIdx + 1)
          for (const m of newer) {
            if (!messages.value.some((mm) => mm.id === m.id)) {
              messages.value.push(m)
              reloadExtras([m.id])
            }
          }
          // 处理 UPDATE (编辑/撤回) - 与原 realtime 行为一致
          for (let i = 0; i <= lastCachedIdx; i++) {
            const m = ms[i]
            const idx = messages.value.findIndex((mm) => mm.id === m.id)
            if (idx !== -1 && JSON.stringify(messages.value[idx]) !== JSON.stringify(m)) {
              messages.value[idx] = m
              if (editingMessage.value?.id === m.id && m.deleted_at) {
                editingMessage.value = null
                editDraft.value = ''
              }
            }
          }
          lastMessageId.value = lastFetched.id
          scrollToBottom()
        }
      }
      // 拉取成员更新 (替换 member 状态: 已读位置 / last_seen 等)
      const mems = await chat.fetchMembers(polledConvId, { skipCache: true })
      if (mems.length > 0) {
        // 只在有差异时替换, 避免无谓的 reactive 触发
        for (const m of mems) {
          const idx = members.value.findIndex((mm) => mm.id === m.id)
          if (idx === -1) {
            members.value.push(m)
          } else if (JSON.stringify(members.value[idx]) !== JSON.stringify(m)) {
            members.value[idx] = m
          }
        }
        // 不主动 splice 移除成员 (polling 可能漏瞬态状态)
      }
    } catch {
      /* ignore */
    }
  }, 4000)
}

function stopConversationPolling() {
  if (messagePollTimer) {
    window.clearInterval(messagePollTimer)
    messagePollTimer = undefined
  }
  polledConvId = null
}

const subscribeTyping = async (conversationId: string) => {
  // 替代 postgres_changes realtime: 3 秒轮询 typing 状态
  // 避免 supabase-js socket pool 复用冲突
  startTypingPolling(conversationId)
  await refreshTyping(conversationId)
}

let typingPollTimer: number | undefined
let typedConvId: string | null = null

function startTypingPolling(conversationId: string) {
  stopTypingPolling()
  typedConvId = conversationId
  typingPollTimer = window.setInterval(() => {
    if (typedConvId && !document.hidden) {
      refreshTyping(typedConvId).catch(() => {
        /* ignore */
      })
    }
  }, 3000)
}

function stopTypingPolling() {
  if (typingPollTimer) {
    window.clearInterval(typingPollTimer)
    typingPollTimer = undefined
  }
  typedConvId = null
}

const refreshTyping = async (conversationId: string) => {
  typingUsers.value = await chat.fetchTyping(conversationId)
}

const reloadExtras = async (messageIds: string[], opts?: { skipCache?: boolean }) => {
  if (messageIds.length === 0) return
  const atts = await chat.fetchAttachments(messageIds, { skipCache: opts?.skipCache })
  const metas = await chat.fetchMetadata(messageIds, { skipCache: opts?.skipCache })
  // 合并 (保留已有)
  attachmentsByMessage.value = { ...attachmentsByMessage.value, ...atts }
  metadataByMessage.value = { ...metadataByMessage.value, ...metas }
  // Phase 7: 批量 hydrate 订单卡片涉及的 order_id 状态, 让 ChatOrderCard 首屏就有 status
  const orderIds = Object.values(metas)
    .map((m) => m.payload?.order_id)
    .filter((id): id is string => typeof id === 'string')
  statusCache.hydrate(orderIds)
  // 同一批消息中重复的附件只签一次，合并时保留并发上传生成的 URL。
  const paths = [
    ...new Set(
      Object.values(atts)
        .flat()
        .map((a) => a.storage_path),
    ),
  ]
  if (!paths.length) return
  const urls = await Promise.all(paths.map((path) => uploader.getSignedUrl(path).catch(() => null)))
  urls.forEach((url, index) => {
    if (url) signedUrls.value[paths[index]] = url
  })
}

onMounted(() => {
  openConversation()
  loadTeam()
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('click', onDocClick)
})

onBeforeUnmount(() => {
  stopConversationPolling()
  stopTypingPolling()
  window.clearTimeout(typingTimer)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  document.removeEventListener('click', onDocClick)
  for (const u of pendingUploads.value) {
    try {
      URL.revokeObjectURL(u.localUrl)
    } catch {
      /* ignore */
    }
  }
})

function onOnline() {
  connection.value = 'online'
}
function onOffline() {
  connection.value = 'offline'
}

// 点击外部关闭 action menu
function onDocClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  if (!target.closest('.chat-action-menu')) {
    showActionMenu.value = false
    showTransferMenu.value = false
  }
}

watch(
  () => [props.accountId, props.subjectOrderId],
  () => {
    // 不要立即清空 messages.value -- 保留旧内容直到新会话数据到达,
    // 避免切会话时出现 '有数据 → empty → loading → 新数据' 的抖动
    conversation.value = null
    loadingMore.value = false
    hasMore.value = true
    // 切换会话时不要 skipCache: 让 openConversation 尝试命中缓存快速渲染
    // (cachedMs/cachedMems 仍然有效, 因为确保同一个 conv.id 在缓存中)
    openConversation()
  },
)

/**
 * 向上滚动加载更久远的消息
 * - 触发条件：scrollTop <= 阈值 且 还能加载更多
 * - 保持当前滚动位置（不能跳到顶部）
 */
const loadOlderMessages = async () => {
  if (loadingMore.value || !hasMore.value || !conversation.value) return
  if (messages.value.length === 0) return
  const oldestId = messages.value[0].id
  // 记录当前滚动信息（加载完成后恢复）
  const container = messageList.value?.messagesContainer
  const prevScrollHeight = container?.scrollHeight ?? 0
  const prevScrollTop = container?.scrollTop ?? 0

  loadingMore.value = true
  try {
    const older = await chat.fetchMessages(conversation.value.id, {
      limit: PAGE_SIZE,
      before: oldestId,
    })
    if (older.length === 0) {
      hasMore.value = false
    } else {
      // prepend 到列表前
      messages.value = [...older, ...messages.value]
      await reloadExtras(older.map((m) => m.id))
      // 保持滚动位置（消息 prepend 后 scrollTop 必须补偿新高度）
      await nextTick()
      if (container) {
        const newScrollHeight = container.scrollHeight
        const addedHeight = newScrollHeight - prevScrollHeight
        container.scrollTop = prevScrollTop + addedHeight
      }
      // 拉满 PAGE_SIZE 说明可能还有更多
      if (older.length < PAGE_SIZE) {
        hasMore.value = false
      }
    }
  } catch (e: any) {
    // 加载失败时静默，不影响用户继续浏览
    console.warn('[ChatPanel] loadOlderMessages failed', e?.message ?? e)
  } finally {
    loadingMore.value = false
  }
}

// ---- 上传/发送 --------------------------------------------------------------

// Phase 9: 引用回复 — 引用消息预览条, 发送后清掉
const replyTo = ref<ChatMessage | null>(null)
const onReply = (m: ChatMessage) => {
  replyTo.value = m
  // 让 composer 拿到焦点
  nextTick(() => {
    document.querySelector<HTMLTextAreaElement>('textarea[data-chat-composer]')?.focus()
  })
}
const onCancelReply = () => {
  replyTo.value = null
}

const onSend = async (body: string) => {
  if (!conversation.value) return
  const clientMessageId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const replyToId = replyTo.value?.id ?? null
  pending.value.push({
    client_message_id: clientMessageId,
    body,
    created_at: new Date().toISOString(),
    status: 'pending',
    reply_to_id: replyToId,
  })
  scrollToBottom()
  try {
    await chat.sendMessage(conversation.value.id, body, clientMessageId, replyToId)
    replyTo.value = null
  } catch (e: any) {
    const idx = pending.value.findIndex((p) => p.client_message_id === clientMessageId)
    if (idx !== -1) {
      pending.value[idx] = {
        ...pending.value[idx],
        status: 'failed',
        failure: e?.message ?? String(e),
      }
    }
  }
}

/**
 * Phase 3.5: 撤回消息
 */
const onRemove = async (msg: ChatMessage) => {
  if (!msg || msg.deleted_at) return
  if (!(await confirmAction({ title: t('chat.confirmDelete'), destructive: true }))) return
  try {
    await chat.deleteMessage(msg.id)
    // realtime UPDATE 推回, 本地会被替换
  } catch (e: any) {
    notify.error(t('chat.deleteFailed', { error: e?.message ?? String(e) }))
  }
}

/**
 * 切换消息表情反应
 * - 元数据写入 chat_message_metadata.payload.reactions
 * - 写入后 invalidate metadata 缓存，让 reloadExtras 拉新数据
 */
const onToggleReaction = async (msg: ChatMessage, emoji: string) => {
  if (!msg?.id) return
  const current = metadataByMessage.value[msg.id]?.payload?.reactions ?? []
  try {
    const updated = await reactionsComposable.toggleReaction(msg.id, emoji, current)
    // 乐观更新本地 metadata，realtime 推回时再合并
    metadataByMessage.value = {
      ...metadataByMessage.value,
      [msg.id]: {
        ...metadataByMessage.value[msg.id],
        message_id: msg.id,
        payload: {
          ...metadataByMessage.value[msg.id]?.payload,
          reactions: updated,
        },
        updated_at: new Date().toISOString(),
      },
    }
  } catch (e: any) {
    notify.error(e?.message ?? String(e))
  }
}

/**
 * Phase 3.5: 开始编辑
 */
const onEdit = (msg: ChatMessage) => {
  if (msg.message_kind !== 'text') return
  editingMessage.value = msg
  editDraft.value = msg.body
  nextTick(() => {
    const el = document.getElementById('chat-edit-textarea') as HTMLTextAreaElement | null
    el?.focus()
  })
}

const cancelEdit = () => {
  editingMessage.value = null
  editDraft.value = ''
}

const submitEdit = async () => {
  if (!editingMessage.value) return
  const trimmed = editDraft.value.trim()
  if (!trimmed) return
  editSubmitting.value = true
  try {
    await chat.editMessage(editingMessage.value.id, trimmed)
    editingMessage.value = null
    editDraft.value = ''
  } catch (e: any) {
    notify.error(t('chat.editFailed', { error: e?.message ?? String(e) }))
  } finally {
    editSubmitting.value = false
  }
}

/**
 * Phase 3.5: 客服接管 / 转接
 */
const onTakeOver = async () => {
  if (!conversation.value) return
  try {
    await chat.joinConversation(conversation.value.id)
    conversation.value = {
      ...conversation.value,
      assigned_to: appUser.value?.id ?? conversation.value.assigned_to,
    }
  } catch (e: any) {
    notify.error(t('chat.takeOverFailed', { error: e?.message ?? String(e) }))
  }
}

const onTransfer = async (toStaffId: string | null) => {
  if (!conversation.value) return
  const label = staffOptions.value.find((s) => s.id === toStaffId)?.full_name ?? '—'
  if (!(await confirmAction({ title: t('chat.confirmTransfer', { name: label }), destructive: true }))) return
  try {
    await chat.transferConversation(conversation.value.id, toStaffId)
    conversation.value = {
      ...conversation.value,
      assigned_to: toStaffId,
    }
    showTransferMenu.value = false
  } catch (e: any) {
    notify.error(t('chat.transferFailed', { error: e?.message ?? String(e) }))
  }
}

/**
 * Phase 4: staff 手动补一条系统消息 (例: 物流单号)
 */
const onPostSystem = async () => {
  if (!conversation.value) return
  const body = await promptAction({
    title: t('chat.postSystem'),
    inputLabel: t('chat.postSystem'),
    inputPlaceholder: t('chat.postSystemPlaceholder'),
  })
  if (!body || !body.trim()) return
  try {
    await chat.postSystemMessage(conversation.value.id, body.trim())
  } catch (e: any) {
    notify.error(e?.message ?? String(e))
  }
}

const onRetry = async (clientMessageId: string) => {
  const idx = pending.value.findIndex((p) => p.client_message_id === clientMessageId)
  if (idx !== -1 && conversation.value) {
    const item = pending.value[idx]
    pending.value[idx] = { ...item, status: 'pending', failure: undefined }
    try {
      await chat.sendMessage(conversation.value.id, item.body, clientMessageId, item.reply_to_id)
    } catch (e: any) {
      pending.value[idx] = { ...pending.value[idx], status: 'failed', failure: e?.message ?? String(e) }
    }
    return
  }
  // pending image retry
  const uidx = pendingUploads.value.findIndex((u) => u.clientMessageId === clientMessageId)
  if (uidx !== -1 && conversation.value) {
    const u = pendingUploads.value[uidx]
    pendingUploads.value[uidx] = { ...u, status: 'uploading', failure: undefined }
    try {
      await uploadOne(u)
    } catch {
      /* marked by uploadOne */
    }
  }
}

const onPickImage = async (file: File, clientMessageId: string) => {
  const localUrl = URL.createObjectURL(file)
  const pending: PendingUpload = {
    clientMessageId,
    localUrl,
    file,
    status: 'uploading',
  }
  pendingUploads.value.push(pending)
  // 给 attachmentsByMessage 一个 placeholder 让 bubble 显示本地预览
  attachmentsByMessage.value = {
    ...attachmentsByMessage.value,
    [clientMessageId]: [
      {
        id: clientMessageId,
        message_id: clientMessageId,
        storage_path: clientMessageId, // 任意, 但 pending 时走 localUrl 分支
        mime: file.type,
        size_bytes: file.size,
        width: null,
        height: null,
      },
    ],
  }
  // 让 ChatBubble 能拿到本地 URL (通过 signedUrls[path=clientMessageId] = localUrl)
  signedUrls.value = { ...signedUrls.value, [clientMessageId]: localUrl }
  scrollToBottom()
  try {
    await uploadOne(pending)
  } catch {
    /* marked by uploadOne */
  }
}

const onRemoveImage = async (clientMessageId: string) => {
  const idx = pendingUploads.value.findIndex((u) => u.clientMessageId === clientMessageId)
  if (idx === -1) return
  const u = pendingUploads.value[idx]
  try {
    URL.revokeObjectURL(u.localUrl)
  } catch {
    /* ignore */
  }
  pendingUploads.value.splice(idx, 1)
}

const uploadOne = async (pending: PendingUpload) => {
  if (!conversation.value) return
  try {
    await uploader.uploadImage({
      conversationId: conversation.value.id,
      accountId: props.accountId,
      file: pending.file,
      clientMessageId: pending.clientMessageId,
    })
    pending.status = 'sent'
    // 移除占位行, 让 realtime 推回真实 message
    setTimeout(() => {
      const idx = pendingUploads.value.findIndex((u) => u.clientMessageId === pending.clientMessageId)
      if (idx !== -1) pendingUploads.value.splice(idx, 1)
    }, 200)
  } catch (e: any) {
    pending.status = 'failed'
    pending.failure = e?.message ?? String(e)
  }
}

const onSendOrderCard = async () => {
  if (!conversation.value || !props.sendOrderCardHandler) return
  await props.sendOrderCardHandler()
}

// ---- 显示辅助 --------------------------------------------------------------

const counterpart = computed<ChatMember | null>(() => {
  if (!appUser.value) return null
  const counterpartMember = members.value.find((m) => m.user_id !== appUser.value!.id)
  if (counterpartMember) return counterpartMember
  if (conversation.value?.assigned) {
    return {
      id: '',
      conversation_id: conversation.value.id,
      user_id: conversation.value.assigned.id,
      member_type: 'staff',
      last_read_message_id: null,
      last_read_at: null,
      joined_at: conversation.value.created_at,
      left_at: null,
      user: {
        id: conversation.value.assigned.id,
        full_name: conversation.value.assigned.full_name,
        role: conversation.value.assigned.role,
        account_id: '',
      },
    } as ChatMember
  }
  return null
})

const counterpartStatus = computed(() => {
  if (!counterpart.value) return 'offline' as const
  const lastSeen = counterpart.value.last_read_at
  return presenceState(lastSeen ?? undefined)
})

const counterpartName = computed(() => {
  // 1) 优先用 account.account_name (admin 维护的"客户名"通常不含邮箱，
  //    也不会因为 invite 时把 email 写进 users.full_name 而带脏数据)
  if (accountInfo.value?.account_name) return accountInfo.value.account_name
  // 2) fallback 到 user.full_name (清空旧邮箱后的干净名字)
  if (counterpart.value?.user?.full_name) return counterpart.value.user.full_name
  if (appUser.value?.role === 'customer') return t('chat.notAssigned')
  return t('chat.staff')
})

// 共享外部目录更新时，聊天中的客户名称随之更新。
const accountInfo = computed(() => customerDirectory.value.find((account) => account.id === props.accountId) ?? null)
watch(
  () => props.accountId,
  async (id) => {
    if (!id) return
    try {
      await readCustomerDirectory()
    } catch {
      /* The application layout surfaces directory failures. */
    }
  },
  { immediate: true },
)

// Phase 9: 引用解析 - 用本地缓存找到被引用消息
const messageMap = computed(() => {
  const map = new Map<string, ChatMessage>()
  for (const m of messages.value) map.set(m.id, m)
  // pending 也算 (本地乐观, 发送失败时也要能渲染占位)
  for (const p of pending.value) {
    map.set(p.client_message_id, localMessage(p.client_message_id, 'text', p.body, p.created_at))
  }
  return map
})

const replyFor = (m: ChatMessage): ChatMessage | null => {
  if (!m.reply_to_id) return null
  return messageMap.value.get(m.reply_to_id) ?? null
}

const replySummary = (m: ChatMessage | null | undefined): string => {
  if (!m) return ''
  if (m.deleted_at) return t('chat.replyDeleted')
  if (m.message_kind === 'image') return t('chat.replyImage')
  if (m.message_kind === 'order_card') return t('chat.replyOrderCard')
  return m.body
}

// Phase 10B: 消息搜索高亮
const searchQ = ref('')
const isMyMessage = (m: ChatMessage) => m.sender_id === appUser.value?.id

const orderCardInfoFor = (m: ChatMessage): OrderCardInfo | null => {
  if (m.message_kind !== 'order_card') return null
  const payload = metadataByMessage.value[m.id]?.payload
  if (!payload?.order_id) return null
  // 这里仅提供快照，实时状态由 ChatOrderCard 统一读取和订阅。
  if (props.orderCardInfo && props.subjectOrderId === payload.order_id) {
    return { order_id: payload.order_id, ...props.orderCardInfo }
  }
  return {
    order_id: payload.order_id,
    order_no: payload.order_no ?? '—',
    status: payload.status,
    total_amount: payload.total_amount,
    currency: typeof payload.currency === 'string' ? payload.currency : undefined,
  }
}

const isStaff = computed(() => {
  const r = appUser.value?.role
  return r === 'admin' || r === 'checker' || r === 'finance' || r === 'warehouse'
})

/**
 * 表情反应（reactions）汇总
 * 把 metadataByMessage 中的 payload.reactions 转换为 UI 友好的结构
 */
const reactionsByMessage = computed(() => {
  return reactionsComposable.groupReactionsByMessage(metadataByMessage.value)
})

/**
 * 复制消息文本到剪贴板
 */
const onCopyMessage = async (m: ChatMessage) => {
  if (!m.body) return
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(m.body)
    }
  } catch {
    /* ignore */
  }
}
</script>

<template>
  <div class="flex flex-col h-full bg-background">
    <!-- 顶部 -->
    <ChatPanelHeader
      v-if="!embedded"
      :conversation="conversation"
      :counterpart="counterpart"
      :counterpart-name="counterpartName"
      :counterpart-status="counterpartStatus"
      :connection="connection"
      :context-label="contextLabel"
      :send-order-card-handler="sendOrderCardHandler"
      :staff-options="staffOptions"
      :is-staff="isStaff"
      @close="emit('close')"
      @send-order-card="onSendOrderCard"
      @post-system="onPostSystem"
      @take-over="onTakeOver"
      @toggle-action-menu="
        () => {
          showActionMenu = !showActionMenu
          showTransferMenu = false
        }
      "
    >
      <template #status-dot>
        <ChatStatusDot :status="counterpartStatus" />
      </template>
      <template #action-menu>
        <div
          v-if="showActionMenu"
          class="absolute right-0 top-full mt-1 z-30 min-w-[220px] rounded-md border bg-background shadow-lg p-1"
        >
          <button
            class="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-muted flex items-center gap-1.5"
            @click="
              ($event) => {
                onTakeOver()
                showActionMenu = false
              }
            "
          >
            <UserPlus class="h-3.5 w-3.5" />
            {{ t('chat.takeOverSelf') }}
          </button>
          <button
            class="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-muted flex items-center gap-1.5"
            @click="
              ($event) => {
                showTransferMenu = !showTransferMenu
                showActionMenu = false
              }
            "
          >
            <ArrowRightLeft class="h-3.5 w-3.5" />
            {{ t('chat.transferToOther') }}
          </button>
          <div v-if="showTransferMenu" class="mt-1 border-t pt-1 max-h-60 overflow-y-auto">
            <button
              class="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-muted"
              @click="
                ($event) => {
                  onTransfer(null)
                  showTransferMenu = false
                  showActionMenu = false
                }
              "
            >
              {{ t('chat.unassign') }}
            </button>
            <button
              v-for="s in staffOptions"
              :key="s.id"
              class="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-muted"
              :class="s.id === conversation?.assigned_to ? 'bg-primary/10' : ''"
              @click="
                ($event) => {
                  onTransfer(s.id)
                  showTransferMenu = false
                  showActionMenu = false
                }
              "
            >
              {{ s.full_name ?? s.id.slice(0, 8) }}
              <span class="text-muted-foreground ml-1">· {{ s.role }}</span>
            </button>
          </div>
        </div>
      </template>
    </ChatPanelHeader>

    <div v-else class="px-3 py-2 border-b flex items-center gap-2 bg-muted/30">
      <ChatAvatar :name="counterpartName" :role="counterpart?.member_type ?? 'staff'" size="sm" />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold truncate flex items-center gap-1.5">
          {{ counterpartName }}
          <ChatStatusDot :status="counterpartStatus" />
        </p>
        <p class="text-[10px] text-muted-foreground truncate">
          {{
            conversation?.subject_order
              ? `${t('chat.orderRef')}: ${conversation.subject_order.order_no}`
              : (contextLabel ?? t('chat.subtitle'))
          }}
        </p>
      </div>
      <Button
        v-if="sendOrderCardHandler"
        size="icon"
        variant="ghost"
        :title="t('chat.sendOrderCard')"
        @click="onSendOrderCard"
      >
        <Package class="h-3.5 w-3.5" />
      </Button>
      <Button v-if="isStaff" size="icon" variant="ghost" :title="t('chat.takeOver')" @click="onTakeOver">
        <UserPlus class="h-3.5 w-3.5" />
      </Button>
    </div>

    <!-- Phase 10B: 消息搜索高亮 -->
    <div class="px-2 sm:px-3 py-1.5 border-b bg-muted/20 flex items-center gap-2">
      <input
        v-model="searchQ"
        type="search"
        :placeholder="t('chat.searchMessages')"
        class="flex-1 h-7 rounded-md border border-input bg-background px-3 pr-8 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <button
        v-if="searchQ"
        type="button"
        class="h-6 w-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground inline-flex items-center justify-center"
        :title="t('chat.clearSearch')"
        @click="searchQ = ''"
      >
        <X class="h-3 w-3" />
      </button>
    </div>

    <ChatMessageList
      ref="messageList"
      :rows="rows"
      :loading="loading"
      :load-error="loadError"
      :messages="messages"
      :attachments-by-message="attachmentsByMessage"
      :signed-urls="signedUrls"
      :search-q="searchQ"
      :typing-users="typingUsers"
      :is-my-message="isMyMessage"
      :order-card-info-for="orderCardInfoFor"
      :reply-for="replyFor"
      :reply-summary="replySummary"
      :reactions-by-message="reactionsByMessage"
      :loading-more="loadingMore"
      :has-more="hasMore"
      @reply="onReply"
      @retry="onRetry"
      @edit="onEdit"
      @remove="onRemove"
      @copy="onCopyMessage"
      @toggle-reaction="onToggleReaction"
      @load-more="loadOlderMessages"
    />

    <!-- M3.5: 编辑消息 inline 条 -->
    <ChatEditBar
      v-if="editingMessage"
      :editing-message="editingMessage"
      :edit-draft="editDraft"
      :edit-submitting="editSubmitting"
      @update:edit-draft="editDraft = $event"
      @submit-edit="submitEdit"
      @cancel-edit="cancelEdit"
    />

    <slot name="footer" />

    <!-- Phase 9: 引用回复预览条 -->
    <div v-if="replyTo" class="flex items-center gap-2 px-3 sm:px-4 py-1.5 bg-muted/40 border-t border-b text-xs">
      <div class="flex-1 min-w-0 pl-2 border-l-2 border-primary/60">
        <p class="text-[10px] font-semibold text-primary truncate">
          {{ replyTo.sender?.full_name ?? t('chat.staff') }}
        </p>
        <p class="text-muted-foreground truncate">
          {{ replySummary(replyTo) }}
        </p>
      </div>
      <button
        type="button"
        class="h-6 w-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground inline-flex items-center justify-center"
        :title="t('chat.cancelReply')"
        @click="onCancelReply"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>

    <ChatComposer
      :uploading="pendingUploads"
      :draft-key="conversation?.id ?? props.accountId ?? undefined"
      @send="onSend"
      @pick-image="onPickImage"
      @remove-image="onRemoveImage"
      @typing="onTyping"
    />
  </div>
</template>

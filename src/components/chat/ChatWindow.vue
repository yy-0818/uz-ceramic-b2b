<!--
  ChatWindow —— 全局浮窗式聊天
  --------------------------------------------------------------
  用法: 在 AppLayout 装一份:
    <ChatWindow />
  行为:
    - 默认收起: 贴右侧的窄型 FAB, 点击后展开聊天面板
    - 面板从右侧滑入并完成 FAB 形变动画
    - 当前 route 是 /orders/:id 时, 点击展开自动打开该订单的会话
    - 任意页面手动传入 :account-id :subject-order-id 锁定 context
    - 监听 route 变化, context 跟随变化时自动重新打开
-->
<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { MessageCircle, X, Minus, Send, Loader2 } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useChat, type ChatConversation } from '@/composables/useChat'
import { useAuth } from '@/composables/useAuth'
import { isCartPanelOpen } from '@/composables/useFabState'
import { reportIfInteresting } from '@/lib/sentry'
import { useRouter } from 'vue-router'
import { useInbox } from '@/composables/chat/inbox'
import ChatConversationList from './ChatConversationList.vue'
import ChatPanel from './ChatPanel.vue'

const props = defineProps<{
  /** 强制 context. 不传则由 route 推断 */
  accountId?: string | null
  subjectOrderId?: string | null
  /** 起始位置 offset */
  hideMobileTrigger?: boolean
  position?: { bottom?: string; right?: string }
  /** FAB 尺寸: sm=44px, md=56px */
  fabSize?: 'sm' | 'md'
}>()

const fabBottom = computed(() => {
  if (props.position?.bottom) return props.position.bottom
  return props.fabSize === 'md' ? '112px' : '108px'
})

const fabRight = computed(() => props.position?.right ?? '0px')

const { t } = useI18n()
const chat = useChat()
const { account, appUser } = useAuth()

const open = ref(false)
const minimized = ref(false)
const openFailed = ref(false)
const conversation = ref<ChatConversation | null>(null)
const subjectOrderId = ref<string | null>(props.subjectOrderId ?? null)
const accountId = ref<string | null>(props.accountId ?? null)
const currentPath = ref(typeof window !== 'undefined' ? window.location.pathname : '/')
let poll: number | undefined

const hideFloat = computed(() => {
  const p = currentPath.value
  // 整页聊天中心 / 订单详情页 / 购物车面板打开时, 全局浮窗不出现
  return (
    p === '/chat' ||
    p.startsWith('/chat?') ||
    p.startsWith('/admin/chat') ||
    /^\/orders\/[0-9a-f-]{36}/i.test(p) ||
    isCartPanelOpen.value
  )
})

const router = useRouter()
const customer = computed(() => ['customer', 'fin_customer'].includes(appUser.value?.role ?? ''))
useInbox(
  async () => {
    if (customer.value || open.value) await chat.fetchConversations({ skipCache: true })
  },
  () => appUser.value?.id,
  () => !!appUser.value && router.currentRoute.value.name !== 'chat',
)
const unreadForThis = computed(() => chat.conversations.value.reduce((n, c) => n + (c.unread_count ?? 0), 0))

const onToggle = () => {
  if (!open.value && !customer.value && !props.accountId) {
    open.value = true
    minimized.value = false
    conversation.value = null
    const request = ++generation
    void chat.fetchConversations({ skipCache: true }).then((rows) => {
      if (request !== generation || !open.value) return
      if (rows.length === 1) pick(rows[0])
    })
    return
  }
  if (!open.value) {
    open.value = true
    minimized.value = false
    void ensureConversation()
  } else {
    open.value = false
  }
}

const onMinimize = () => {
  open.value = true
  minimized.value = !minimized.value
}

function pick(c: ChatConversation) {
  accountId.value = c.account_id
  subjectOrderId.value = c.subject_order_id
  conversation.value = c
}
let generation = 0
const ensureConversation = async () => {
  const request = ++generation
  openFailed.value = false
  conversation.value = null
  // 1. 强制 context
  if (props.accountId) {
    accountId.value = props.accountId
  }
  if (props.subjectOrderId !== undefined) {
    subjectOrderId.value = props.subjectOrderId ?? null
  }
  if (!accountId.value) {
    openFailed.value = true
    return
  }
  try {
    const conv = await chat.ensureConversation({
      account_id: accountId.value,
      subject_order_id: subjectOrderId.value,
    })
    if (request !== generation) return
    conversation.value = conv
    chat.fetchConversations().catch(() => {
      /* ignore */
    })
  } catch (e) {
    // 不让 unhandled rejection 冒到 console；上报 Sentry 由 useChat 内部过滤噪音
    // （race 时 23505 已被 useChat 内 in-flight dedup + upsert 吃掉，这里通常不会触发）
    if (request === generation) openFailed.value = true
    reportIfInteresting(e, { phase: 'chatWindow.ensureConversation' })
  }
}

// 监听 props 变化, 已 open 也跟着切换
watch(
  () => [props.accountId, props.subjectOrderId],
  async () => {
    if (!open.value) return
    await ensureConversation()
  },
)

watch(
  () => [router.currentRoute.value.path, account.value?.id],
  () => {
    currentPath.value = router.currentRoute.value.path
    if (
      hideFloat.value ||
      !customer.value ||
      accountId.value !== (props.accountId ?? account.value?.parent_id ?? account.value?.id ?? null)
    ) {
      open.value = false
      generation++
    }
    accountId.value = props.accountId ?? account.value?.parent_id ?? account.value?.id ?? null
    subjectOrderId.value = props.subjectOrderId ?? null
  },
  { immediate: true },
)
onMounted(() => {
  const heartbeat = () => {
    if (!document.hidden) void chat.heartbeat().catch(() => {})
  }
  heartbeat()
  poll = window.setInterval(heartbeat, 30000)
})
onBeforeUnmount(() => {
  generation++
  clearInterval(poll)
})
const roleLabel = computed(() => t(customer.value ? 'chat.title' : 'chat.workspace'))

const sharing = ref(false)
const onShare = async () => {
  if (!conversation.value || !subjectOrderId.value || sharing.value) return
  sharing.value = true
  try {
    await chat.sendOrderCard(conversation.value.id, subjectOrderId.value)
  } catch {
    /* ignore */
  } finally {
    sharing.value = false
  }
}
</script>

<template>
  <!-- 工作台 / 客户 chat 整页时浮窗不显示 -->
  <!-- 严格先离场再进场，避免 FAB 与面板在形变期间叠在一起。 -->
  <Transition name="chat-window" mode="out-in">
    <div
      v-if="open && !hideFloat"
      key="chat-panel"
      id="global-chat-panel"
      :class="{ expanded: !minimized }"
      class="chat-panel fixed z-40 flex overflow-hidden rounded-l-2xl rounded-r-none border border-r-0 bg-background shadow-xl"
      :style="{
        bottom: fabBottom,
        right: fabRight,
        width: 'min(360px, calc(100vw - 16px))',
        height: minimized ? '48px' : 'min(540px, calc(100dvh - 120px))',
      }"
    >
      <div class="flex h-full min-h-0 w-full flex-col">
        <div class="flex h-12 shrink-0 items-center gap-2 border-b bg-muted/40 px-3">
          <button
            v-if="!customer && conversation"
            @click="conversation = null"
            :title="t('common.back')"
            class="size-9"
          >
            ←
          </button>
          <MessageCircle v-else class="h-4 w-4 shrink-0 text-primary" />
          <span class="flex-1 truncate text-sm font-semibold">
            {{ roleLabel }}
          </span>
          <button
            v-if="subjectOrderId && conversation && conversation.status === 'open'"
            class="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted disabled:opacity-50"
            :title="t('chat.shareOrderCard')"
            :aria-label="t('chat.shareOrderCard')"
            :disabled="sharing"
            @click="onShare"
          >
            <Loader2 v-if="sharing" class="h-3.5 w-3.5 animate-spin" />
            <Send v-else class="h-3.5 w-3.5" />
          </button>
          <button
            class="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted"
            :title="minimized ? t('common.expandAll') : t('common.collapseAll')"
            :aria-label="minimized ? t('common.expandAll') : t('common.collapseAll')"
            @click="onMinimize"
          >
            <Minus class="h-3.5 w-3.5" />
          </button>
          <button
            class="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted"
            :title="t('common.close')"
            :aria-label="t('common.close')"
            @click="onToggle"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
        <div v-if="!minimized" class="min-h-0 flex-1">
          <ChatPanel
            :key="conversation.id"
            v-if="conversation && accountId"
            :thread="conversation"
            :account-id="accountId"
            :subject-order-id="subjectOrderId"
            embedded
          />
          <ChatConversationList
            v-else-if="!customer"
            staff-mode
            @select="pick"
            @new-conversation="router.push('/chat')"
          />
          <button
            v-else-if="openFailed"
            class="block mx-auto mt-8 rounded-full border px-4 py-2"
            @click="ensureConversation"
          >
            {{ t('chat.retry') }}
          </button>
          <Loader2 v-else class="mx-auto mt-8 size-5 animate-spin" />
        </div>
      </div>
    </div>
    <button
      v-else-if="!hideFloat"
      key="chat-fab"
      type="button"
      :class="[
        'chat-fab group fixed z-50 inline-flex items-center justify-center rounded-l-full rounded-r-none border border-r-0 border-primary/20 bg-primary text-primary-foreground shadow-xl transition-[background-color,box-shadow,transform] duration-200 hover:bg-primary/90 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:scale-95',
        hideMobileTrigger && 'max-md:hidden',
        fabSize === 'md' ? 'h-14 w-14' : 'h-11 w-12',
      ]"
      :style="{
        bottom: fabBottom,
        right: fabRight,
      }"
      :aria-label="t('chat.workspace')"
      :aria-expanded="open"
      aria-controls="global-chat-panel"
      @click="onToggle"
    >
      <span
        class="chat-fab-icon relative z-10 inline-flex transition-transform duration-200 ease-out group-hover:-rotate-12 group-hover:scale-110"
      >
        <MessageCircle :class="fabSize === 'md' ? 'h-5 w-5' : 'h-[18px] w-[18px]'" />
      </span>
      <span
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 rounded-l-full border border-primary-foreground/20 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      />
      <span
        v-if="unreadForThis > 0"
        class="absolute -right-0.5 -top-1 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold tabular-nums text-destructive-foreground shadow-sm transition-transform duration-200 group-hover:scale-110"
      >
        {{ unreadForThis }}
      </span>
    </button>
  </Transition>
</template>

<style scoped>
@media (max-width: 640px) {
  .chat-panel.expanded {
    inset: 0 !important;
    width: 100% !important;
    height: 100dvh !important;
    border-radius: 0;
    padding-block: env(safe-area-inset-top) env(safe-area-inset-bottom);
    z-index: 60;
  }
}
.chat-window-enter-active,
.chat-window-leave-active {
  transform-origin: right center;
  transition:
    opacity 220ms ease,
    transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.chat-panel {
  transition: height 220ms ease;
}

.chat-window-enter-from,
.chat-window-leave-to {
  opacity: 0;
  transform: translateX(30px) scaleX(0.18) scaleY(0.82);
}

@media (prefers-reduced-motion: reduce) {
  .chat-window-enter-active,
  .chat-window-leave-active {
    transition-duration: 1ms;
  }

  .chat-fab,
  .chat-fab-icon,
  .chat-panel {
    transition-duration: 1ms !important;
  }
}
</style>

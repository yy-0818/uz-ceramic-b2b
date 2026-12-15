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

const unreadForThis = computed(() => {
  if (!conversation.value) return 0
  const row = chat.conversations.value.find((c) => c.id === conversation.value!.id)
  return row?.unread_count ?? 0
})

const onToggle = () => {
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

let generation = 0
const ensureConversation = async () => {
  const request = ++generation
  // 1. 强制 context
  if (props.accountId) {
    accountId.value = props.accountId
  }
  if (props.subjectOrderId !== undefined) {
    subjectOrderId.value = props.subjectOrderId ?? null
  }
  if (!accountId.value) return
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

let lastRoutePath = ''

onMounted(async () => {
  // 仅在 conversations 完全没拉过时拉一次 (chat.conversations.value.length === 0)
  // ChatListPage 挂载时会主动拉 + 6s 轮询, 避免 ChatWindow 与之并发触发
  // AppLayout 在用户登录后第一个进入的页面挂载时, ChatWindow 是唯一的数据源
  if (chat.conversations.value.length === 0) {
    await chat.fetchConversations().catch(() => {
      /* ignore */
    })
  }
  // 启动心跳：30s 一次（统一节流，避免多个组件重复打心跳）
  chat.heartbeat('web', 'online').catch(() => {
    /* ignore */
  })
  if (poll) window.clearInterval(poll)
  poll = window.setInterval(async () => {
    // 仅在前台时心跳（document.hidden=true 时跳过）
    if (document.hidden) return
    try {
      await chat.heartbeat('web', 'online')
    } catch {
      /* ignore */
    }
    // 监听当前 route（route 变化需要重新推断 context）
    const path = window.location.pathname
    if (path !== lastRoutePath) {
      lastRoutePath = path
      tryInferContextFromPath(path)
    }
  }, 30_000)
  lastRoutePath = window.location.pathname
  tryInferContextFromPath(lastRoutePath)

  // 监听 popstate 也算
  window.addEventListener('popstate', tryInferContextFromRoute)
  window.addEventListener('pushstate' as any, tryInferContextFromRoute)
})

onBeforeUnmount(() => {
  if (poll) window.clearInterval(poll)
  chat.heartbeat('web', 'offline').catch(() => {
    /* ignore */
  })
  window.removeEventListener('popstate', tryInferContextFromRoute)
  window.removeEventListener('pushstate' as any, tryInferContextFromRoute)
})

const tryInferContextFromRoute = () => tryInferContextFromPath(window.location.pathname)

const tryInferContextFromPath = async (path: string) => {
  currentPath.value = path
  // /orders/:id → 取该订单的 account_id + subject_order_id
  const m = path.match(/^\/orders\/([0-9a-f-]{36})/i)
  if (m) {
    const orderId = m[1]
    subjectOrderId.value = orderId
    if (!accountId.value && account.value) {
      accountId.value = account.value.parent_id ?? account.value.id ?? null
    }
    if (accountId.value) {
      try {
        const { supabase } = await import('@/lib/supabase')
        await (supabase.from('orders') as any).select('account_id').eq('id', orderId).maybeSingle()
        if (account.value) {
          accountId.value = account.value.parent_id ?? account.value.id ?? null
        }
      } catch {
        /* ignore */
      }
    }
    return
  }
  if (path === '/chat' || path.startsWith('/chat?')) {
    open.value = false
    return
  }
  if (path.startsWith('/admin/chat')) {
    open.value = false
    return
  }
  // 非订单页: 客户模式 — fallback general (subject_order_id = null, account = parent)
  if (account.value) {
    accountId.value = account.value.parent_id ?? account.value.id ?? null
    subjectOrderId.value = null
  }
}

const roleLabel = computed(() => {
  if (appUser.value?.role === 'customer' || appUser.value?.role === 'fin_customer') return t('chat.subtitle')
  return t('chat.staffBanner')
})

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
      v-if="open"
      key="chat-panel"
      id="global-chat-panel"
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
          <MessageCircle class="h-4 w-4 shrink-0 text-primary" />
          <span class="flex-1 truncate text-sm font-semibold">
            {{ roleLabel }}
          </span>
          <button
            v-if="subjectOrderId && conversation"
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
            :key="JSON.stringify([accountId, subjectOrderId])"
            v-if="conversation && accountId"
            :account-id="accountId"
            :subject-order-id="subjectOrderId"
            embedded
          />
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

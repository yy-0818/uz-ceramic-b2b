<!--
  src/views/ChatListPage.vue
  Phase 7: 统一聊天中心
  - 客户模式 (role === customer / fin_customer): 一对一 MVP 列表
  - 后台模式 (admin / checker / finance / warehouse): 一对多 telegram 风格
  - 共用路由 /chat, 按角色自动切
  - 支持 ?conversation=uuid 深链接自动选中
-->
<script setup lang="ts">
import { notify } from '@/composables/useFeedback'
import { useInbox } from '@/composables/chat/inbox'
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { useAuth } from '@/composables/useAuth'
import { useChat, type ChatConversation } from '@/composables/useChat'
import ChatPanel from '@/components/chat/ChatPanel.vue'
import ChatConversationList from '@/components/chat/ChatConversationList.vue'
import StaffChatWorkspacePage from '@/views/admin/StaffChatWorkspacePage.vue'

const { t } = useI18n()
const route = useRoute()
const { account, appUser } = useAuth()
const chat = useChat()

const isStaff = computed(() => {
  const r = appUser.value?.role
  return r === 'admin' || r === 'checker' || r === 'finance' || r === 'warehouse'
})

const selectedConversation = ref<ChatConversation | null>(null)
const showMobileDetail = ref(false)

let timer: number | undefined
onMounted(() => {
  if (isStaff.value) return
  const beat = () => {
    if (!document.hidden) void chat.heartbeat().catch(() => {})
  }
  beat()
  timer = window.setInterval(beat, 30000)
})
onBeforeUnmount(() => clearInterval(timer))
const refresh = () => chat.fetchConversations({ skipCache: true })
useInbox(
  refresh,
  () => appUser.value?.id,
  () => !isStaff.value,
)
const onSelect = (c: ChatConversation) => {
  selectedConversation.value = c
  showMobileDetail.value = true
}
const onBack = () => {
  selectedConversation.value = null
  showMobileDetail.value = false
}
const onNewConversation = async () => {
  if (!account.value) return
  try {
    const c = await chat.ensureConversation({
      account_id: account.value.parent_id ?? account.value.id,
      subject_order_id: null,
    })
    onSelect(c)
    void refresh()
  } catch (e) {
    notify.error((e as Error).message)
  }
}
let handled = ''
watch(
  [() => route.query.conversation, chat.conversations],
  ([id, rows]) => {
    if (isStaff.value) return
    if (!id) {
      handled = ''
      return
    }
    if (id === handled) return
    const c = rows.find((r) => r.id === id)
    if (c) {
      handled = c.id
      onSelect(c)
    }
  },
  { immediate: true },
)
</script>

<template>
  <!-- 后台一对多: 复用现有 StaffChatWorkspacePage -->
  <StaffChatWorkspacePage v-if="isStaff" />

  <!-- 客户一对一 -->
  <div v-else class="space-y-3">
    <div
      class="rounded-2xl border bg-card overflow-hidden h-[calc(100dvh-10rem)] md:h-[calc(100dvh-8rem)] grid grid-rows-[minmax(0,1fr)] grid-cols-1 md:grid-cols-[18rem_minmax(0,1fr)]"
    >
      <div class="h-full overflow-hidden border-r" :class="showMobileDetail ? 'hidden md:block' : ''">
        <ChatConversationList
          :selected-conversation-id="selectedConversation?.id"
          @select="onSelect"
          @new-conversation="onNewConversation"
        />
      </div>
      <div class="h-full min-w-0" :class="showMobileDetail ? 'block' : 'hidden md:block'">
        <ChatPanel
          v-if="selectedConversation"
          :key="selectedConversation.id"
          :account-id="selectedConversation.account_id"
          :subject-order-id="selectedConversation.subject_order_id"
          :thread="selectedConversation"
          mobile-back
          embedded
          @close="onBack"
        />
        <div v-else class="h-full flex items-center justify-center px-6 text-center">
          <div class="space-y-2">
            <p class="text-sm font-semibold">{{ t('chat.selectConv') }}</p>
            <p class="text-xs text-muted-foreground max-w-xs mx-auto">
              {{ t('chat.selectConvHint') }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

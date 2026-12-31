<script setup lang="ts">
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { useMessaging } from '@/composables/chat/messaging'
import { useNotifications } from '@/composables/useNotifications'
import { useI18n } from '@/lib/i18n'
import { Bell, Headphones, ChevronRight } from 'lucide-vue-next'
import { ref } from 'vue'
const props = defineProps<{ chat?: string; notifications: boolean; unread: number }>()
const notif = props.notifications ? useNotifications() : undefined
const count = notif?.unread ?? ref(0)
const messages = useMessaging()
if (props.chat)
  onDeskRefresh(
    async () => {
      await messages.refresh()
      return !messages.failed.value
    },
    { panel: 'chat', ready: () => !messages.failed.value },
  )
if (notif)
  onDeskRefresh(
    async () => {
      await notif.fetchUnreadCount(true)
      return true
    },
    { panel: 'notifications', ready: () => notif.unreadReady.value },
  )
const { t } = useI18n()
</script>
<template>
  <div class="message-list">
    <RouterLink v-if="chat" class="link" to="/chat">
      <Headphones class="size-4" />
      {{ chat }}
      <b class="ml-auto">{{ unread }}</b>
      <ChevronRight class="size-4" />
    </RouterLink>
    <RouterLink v-if="notifications" class="link" to="/notifications">
      <Bell class="size-4" />
      {{ t('notif.title') }}
      <b class="ml-auto">{{ count }}</b>
      <ChevronRight class="size-4" />
    </RouterLink>
  </div>
</template>
<style scoped>
.link {
  @apply flex items-center gap-2 text-sm border-t px-3 py-3 hover:bg-accent;
}
.link b {
  @apply text-primary;
}
@media (max-width: 767px) {
  .message-list {
    @apply grid grid-flow-col auto-cols-fr divide-x px-1 pb-3;
  }
  .link {
    @apply gap-1.5 px-2 py-1 min-h-10 border-t-0 text-xs;
  }
  .link > svg {
    flex-shrink: 0;
  }
  .link b {
    @apply bg-accent px-1.5 rounded-full font-semibold;
  }
}
</style>

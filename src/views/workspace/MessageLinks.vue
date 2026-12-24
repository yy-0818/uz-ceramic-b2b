<script setup lang="ts">
import { useNotifications } from '@/composables/useNotifications'
import { useI18n } from '@/lib/i18n'
import { Bell, Headphones, ChevronRight } from 'lucide-vue-next'
import { ref } from 'vue'
const props = defineProps<{ chat: boolean; notifications: boolean; unread: number }>()
const count = props.notifications ? useNotifications().unread : ref(0)
const { t } = useI18n()
</script>
<template>
  <RouterLink v-if="chat" class="link" to="/chat">
    <Headphones class="size-4" />
    {{ t('chat.workspace') }}
    <b class="ml-auto">{{ unread }}</b>
    <ChevronRight class="size-4" />
  </RouterLink>
  <RouterLink v-if="notifications" class="link" to="/notifications">
    <Bell class="size-4" />
    {{ t('notif.title') }}
    <b class="ml-auto">{{ count }}</b>
    <ChevronRight class="size-4" />
  </RouterLink>
</template>
<style scoped>
.link {
  @apply flex items-center gap-2 text-sm border-t px-3 py-3 hover:bg-accent;
}
.link b {
  @apply text-primary;
}
</style>

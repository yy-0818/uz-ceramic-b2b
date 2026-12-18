<script setup lang="ts">
import ChatDesk from '@/components/chat/ChatDesk.vue'
import { useMessaging } from '@/composables/chat/messaging'
const { owner } = useMessaging()
</script>
<template>
  <ChatDesk
    v-if="owner"
    :key="owner"
    class="max-md:flex-1 max-md:min-h-0 md:h-[calc(100dvh-7rem)] md:min-h-72 rounded-2xl border shadow-sm"
  />
</template>

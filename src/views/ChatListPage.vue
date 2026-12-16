<script setup lang="ts">
import ChatDesk from '@/components/chat/ChatDesk.vue'
import { useMessaging } from '@/composables/chat/messaging'
const { owner } = useMessaging()
</script>
<template>
  <ChatDesk
    v-if="owner"
    :key="owner"
    class="h-[calc(100dvh-10rem)] md:h-[calc(100dvh-7rem)] min-h-72 rounded-2xl border shadow-sm"
  />
</template>

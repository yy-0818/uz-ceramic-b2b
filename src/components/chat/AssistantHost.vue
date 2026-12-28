<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue'
import { useMessaging } from '@/composables/chat/messaging'
const Assistant = defineAsyncComponent(() => import('./PilotAssistant.vue'))
const { assistant } = useMessaging()
// Preserve the live stream, draft and history while moving between the widget and the desk.
// This host is scoped to the signed-in profile. No conversation is persisted to browser storage.
const standby = document.createElement('div')
const started = ref(false)
watch(
  assistant,
  (slot) => {
    if (slot) started.value = true
  },
  { immediate: true },
)
</script>
<template>
  <Teleport v-if="started" :to="assistant?.el ?? standby">
    <Assistant
      customer
      class="text-sm"
      :visible="!!assistant"
      @human="assistant?.human()"
      @dismiss="assistant?.dismiss()"
    />
  </Teleport>
</template>

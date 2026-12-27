<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { useI18n } from '@/lib/i18n'
import ChatDesk from './ChatDesk.vue'
const Assistant = defineAsyncComponent(() => import('./PilotAssistant.vue'))
defineProps<{ compact?: boolean }>()
defineEmits<{ selected: [room: string] }>()
const { appUser } = useAuth()
const { locale, t } = useI18n()
const ai = ref(false)
const enabled = computed(
  () =>
    ['customer', 'fin_customer'].includes(appUser.value?.role ?? '') &&
    allows(appUser.value, 'chat') &&
    allows(appUser.value, 'catalog'),
)
</script>
<template>
  <div class="flex flex-col min-h-0">
    <div v-if="enabled" class="flex p-1 gap-1 border-b text-sm">
      <button
        v-for="v in [false, true]"
        :key="String(v)"
        class="flex-1 rounded-lg p-2"
        :aria-pressed="ai === v"
        :class="ai === v ? 'bg-primary text-primary-foreground' : 'text-primary'"
        @click="ai = v"
      >
        {{
          v ? { zh: 'AI 智能客服', en: 'AI assistant', ru: 'ИИ-помощник', uz: 'AI yordamchi' }[locale] : t('chat.title')
        }}
      </button>
    </div>
    <Assistant v-if="enabled && ai" customer class="text-sm" @human="ai = false" />
    <ChatDesk v-else :compact="compact" class="min-h-0 flex-1" @selected="$emit('selected', $event)" />
  </div>
</template>

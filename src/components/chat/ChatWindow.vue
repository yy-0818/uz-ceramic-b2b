<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { MessageCircle, X, Maximize2 } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { isCartPanelOpen } from '@/composables/useFabState'
import { useMessaging } from '@/composables/chat/messaging'
import ChatDesk from './ChatDesk.vue'
defineProps<{ position?: { bottom?: string; right?: string }; hideMobileTrigger?: boolean; fabSize?: string }>()
const { t } = useI18n()
const { badge, owner } = useMessaging()
const open = ref(false),
  selected = ref('')
const route = useRoute()
watch(
  () => route.fullPath,
  () => {
    open.value = false
    selected.value = ''
  },
)
</script>
<template>
  <template v-if="owner && !isCartPanelOpen">
    <button
      v-if="!open"
      class="chat-fab fixed z-40 right-4 bottom-24 rounded-full bg-primary text-primary-foreground shadow-lg w-12 h-12 place-items-center"
      :class="hideMobileTrigger ? 'hidden md:grid' : 'grid'"
      :style="position"
      :aria-label="t('chat.title')"
      @click="open = true"
    >
      <MessageCircle />
      <span v-if="badge" class="absolute -top-1 -right-1 rounded-full bg-red-600 px-1.5 text-xs text-white">
        {{ badge }}
      </span>
    </button>
    <section
      v-else
      id="global-chat-panel"
      class="fixed inset-0 z-[90] flex flex-col bg-background shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,90dvh)] sm:w-[400px] sm:rounded-3xl sm:border overflow-hidden pt-[env(safe-area-inset-top)]"
      @keydown.esc="open = false"
    >
      <header class="flex items-center px-3 border-b">
        <MessageCircle class="size-4 text-primary" />
        <strong class="mx-2 mr-auto text-sm">{{ t('chat.title') }}</strong>
        <RouterLink
          :to="{ path: '/chat', query: selected ? { room: selected } : {} }"
          class="p-3"
          :title="t('chat.openWorkspace')"
        >
          <Maximize2 class="size-4" />
        </RouterLink>
        <button class="p-3" :aria-label="t('common.close')" @click="open = false"><X class="size-5" /></button>
      </header>
      <ChatDesk compact class="flex-1 min-h-0" @selected="selected = $event" />
    </section>
  </template>
</template>

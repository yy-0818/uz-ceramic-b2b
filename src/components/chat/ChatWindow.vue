<script setup lang="ts">
import { excludePageRefresh } from '@/composables/usePageRefresh'
import { showroomChatDock } from '@/composables/chat/catalogContext'
import { inject, computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { MessageCircleMore, X, Maximize2 } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useMessaging } from '@/composables/chat/messaging'
import ChatDesk from './ChatDesk.vue'
const PilotAssistant = defineAsyncComponent(() => import('./PilotAssistant.vue'))
excludePageRefresh()
const props = defineProps<{
  pilot?: boolean
  position?: { bottom?: string; right?: string }
  fabSize?: string
}>()
const { t } = useI18n()
const { badge, owner } = useMessaging()
const open = ref(false),
  selected = ref('')
const route = useRoute()
const galleryDock = inject(showroomChatDock, null)
const inHeader = computed(
  () => ['/checkout', '/showroom', '/orders'].includes(route.path) || route.name === 'order.detail',
)
watch(
  () => (props.pilot ? route.path : route.fullPath),
  () => {
    open.value = false
    selected.value = ''
  },
)
</script>
<template>
  <template v-if="route.name !== 'workspace' && (pilot || owner)">
    <Teleport
      defer
      v-if="!open && inHeader"
      :to="route.path === '/showroom' && galleryDock ? galleryDock : '#page-chat-slot'"
    >
      <button
        type="button"
        class="chat-fab relative grid size-10 place-items-center rounded-full text-primary hover:bg-muted"
        :aria-label="t('chat.title')"
        :title="t('chat.title')"
        @click="open = true"
      >
        <MessageCircleMore class="size-5" />
        <span v-if="badge" class="absolute -top-1 right-0 rounded-full bg-red-600 px-1.5 text-xs text-white">
          {{ badge }}
        </span>
      </button>
    </Teleport>
    <Transition name="chat-window" mode="out-in">
      <button
        v-if="!open && !inHeader"
        class="chat-fab fixed grid z-[45] right-0 bottom-24 rounded-l-full rounded-r-none bg-primary text-primary-foreground shadow-lg w-12 h-12 place-items-center"
        :style="position"
        :aria-label="t('chat.title')"
        @click="open = true"
      >
        <MessageCircleMore />
        <span v-if="badge" class="absolute -top-1 right-0 rounded-full bg-red-600 px-1.5 text-xs text-white">
          {{ badge }}
        </span>
      </button>
      <section
        v-else-if="open"
        id="global-chat-panel"
        class="fixed inset-0 z-[90] flex flex-col bg-background shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,90dvh)] sm:w-[400px] sm:rounded-3xl sm:border overflow-hidden pt-[env(safe-area-inset-top)]"
        @keydown.esc="open = false"
      >
        <header class="flex items-center px-3 border-b">
          <MessageCircleMore class="size-4 text-primary" />
          <strong class="mx-2 mr-auto text-sm">{{ t('chat.title') }}</strong>
          <RouterLink
            v-if="!pilot"
            :to="{ path: '/chat', query: selected ? { room: selected } : {} }"
            class="p-3"
            :title="t('chat.openWorkspace')"
          >
            <Maximize2 class="size-4" />
          </RouterLink>
          <button class="p-3" :aria-label="t('common.close')" @click="open = false"><X class="size-5" /></button>
        </header>
        <PilotAssistant v-if="pilot" class="text-sm" />
        <ChatDesk v-else compact class="flex-1 min-h-0" @selected="selected = $event" @dismiss="open = false" />
      </section>
    </Transition>
  </template>
</template>

<style scoped>
.chat-window-enter-active,
.chat-window-leave-active {
  transform-origin: right center;
  transition:
    opacity 220ms ease,
    transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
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
}
</style>

<script setup lang="ts">
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Headphones, MessageCircle, Search, ChevronLeft, Users, LockKeyhole } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useAuth } from '@/composables/useAuth'
import { useMessaging, type Room } from '@/composables/chat/messaging'
import CustomerContext from './CustomerContext.vue'
import { useMediaQuery } from '@vueuse/core'
import ChatSkeleton from './ChatSkeleton.vue'
import { useChatViewport } from './useChatViewport'
import PilotAdmin from './PilotAdmin.vue'
import ThreadView from './ThreadView.vue'
const props = defineProps<{ compact?: boolean }>()
const desk = ref<HTMLElement>()
useChatViewport(desk)
const emit = defineEmits<{ selected: [room: string] }>()
const { t, locale } = useI18n()
const { appUser } = useAuth()
const wide = useMediaQuery('(min-width: 1280px)')
const staff = computed(() => appUser.value?.role === 'admin')
const { rooms, failed, busy, refresh, owner } = useMessaging()
const route = useRoute(),
  router = useRouter()
const selected = ref(''),
  group = ref('support'),
  search = ref(''),
  filter = ref('filterAll')
const active = computed(() => rooms.value.find((r) => r.room === selected.value))
const tabs = computed(() =>
  ['support', 'family', 'audit', 'dm', 'archive'].filter((k) => rooms.value.some((r) => r.category === k)),
)
const label = (k: string) =>
  t('chat.' + (k === 'support' ? (staff.value ? 'participants' : 'team') : k === 'dm' ? 'internalIM' : k))
const title = (r: Room) => r.title || label(r.category)
const rows = computed(() =>
  rooms.value.filter(
    (r) =>
      r.category === group.value &&
      (filter.value === 'filterAll' || (filter.value === 'waiting' ? r.waiting : r.unread > 0)) &&
      [title(r), r.company, r.preview].join(' ').toLowerCase().includes(search.value.toLowerCase().trim()),
  ),
)
function tab(k: string) {
  group.value = k
  filter.value = 'filterAll'
  search.value = ''
}
function changeTab(k: string) {
  if (group.value !== k) choose('')
  tab(k)
}
function choose(room: string) {
  selected.value = room
  if (!props.compact) void router.replace({ path: '/chat', query: room ? { room } : {} })
}
let initial = true
watch(
  [rooms, () => route.fullPath],
  () => {
    if (!rooms.value.length) return
    const q = props.compact ? {} : route.query
    const id = q.room || q.conversation
    if (id) {
      const match = rooms.value.find((r) => r.room === id || r.aliases.includes(String(id)))
      selected.value = match?.room ?? String(id)
      if (match && initial) tab(match.category)
    } else if (initial) {
      selected.value =
        (props.compact && !staff.value) || rooms.value.length === 1
          ? (rooms.value.find((r) => r.category === 'support')?.room ?? rooms.value[0].room)
          : ''
    }
    initial = false
  },
  { immediate: true },
)
watch(
  () => route.query.room,
  (id) => {
    if (!props.compact && !id && !route.query.conversation) selected.value = ''
  },
)
watch(selected, (id) => emit('selected', id), { immediate: true })

const contacts = ref<HTMLElement>()
const thread = ref<InstanceType<typeof ThreadView>>()
const pullEnabled = onPageRefresh(
  async () => {
    const current = thread.value
    await refresh(active.value?.room)
    if (failed.value) return false
    await nextTick()
    // Never carry an in-flight pull over to a different conversation.
    if (!current || current !== thread.value) return true
    return current.syncMessages()
  },
  { when: () => !props.compact, busy: () => busy.value },
)
</script>
<template>
  <section ref="desk" class="chat-desk flex min-w-0 overflow-hidden bg-background text-sm">
    <aside
      class="flex-col min-h-0 w-full"
      :class="[selected ? 'hidden' : 'flex', compact ? '' : 'md:flex md:w-[min(34%,350px)] md:min-w-60 md:border-r']"
    >
      <div class="p-3 space-y-3 border-b" :class="{ 'max-md:space-y-1 max-md:pb-1': !compact }">
        <PilotAdmin v-if="staff && appUser?.is_super_admin" />
        <div class="flex flex-wrap gap-1" v-if="tabs.length > 1">
          <button
            v-for="k in tabs"
            :key="k"
            class="flex items-center gap-1 rounded-xl px-2.5 py-2 font-medium text-xs"
            :class="[
              group === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              { 'max-md:min-h-11': !compact },
            ]"
            @click="changeTab(k)"
          >
            <component :is="k === 'support' ? Headphones : k === 'family' ? LockKeyhole : Users" class="size-4" />
            {{ label(k) }}
            <span v-if="rooms.some((r) => r.category === k && r.unread)" class="size-2 rounded-full bg-red-500" />
          </button>
        </div>
        <label class="flex gap-2 items-center bg-muted px-3 rounded-xl">
          <Search class="size-4 text-muted-foreground" />
          <input
            v-model="search"
            type="search"
            class="w-full min-w-0 bg-transparent py-2.5 outline-none"
            :class="{ 'max-md:min-h-11': !compact }"
            :placeholder="t('chat.contacts')"
          />
        </label>
        <div
          v-if="staff && group === 'support'"
          class="flex gap-3 text-xs"
          :class="{ 'max-md:gap-1 max-md:[&>button]:flex-1 max-md:[&>button]:min-h-11': !compact }"
        >
          <button
            v-for="k in ['filterAll', 'waiting', 'unread']"
            :key="k"
            :class="filter === k ? 'text-primary font-semibold underline underline-offset-4' : 'text-muted-foreground'"
            :aria-pressed="filter === k"
            class="rounded-lg"
            @click="filter = k"
          >
            {{ t('chat.' + k) }} {{ k === 'waiting' ? rooms.filter((r) => r.waiting).length : '' }}
          </button>
        </div>
      </div>
      <PagePullPanel v-if="!selected && !compact" :target="contacts" />
      <div ref="contacts" class="overflow-y-auto overscroll-contain flex-1 p-2 space-y-1">
        <p v-if="failed && pullEnabled" role="alert" class="p-3 text-destructive">{{ t('chat.connectError') }}</p>
        <button v-else-if="failed" class="p-3 text-destructive" @click="refresh()">
          {{ t('chat.connectError') }} {{ t('chat.retry') }}
        </button>
        <ChatSkeleton v-else-if="busy && !rooms.length" contacts />
        <p v-else-if="!rows.length" class="p-5 text-center text-muted-foreground">
          {{ t('chat.empty') }}
        </p>
        <button
          v-for="r in rows"
          :key="r.room"
          class="flex items-center gap-3 w-full px-2 py-3 rounded-xl text-left hover:bg-muted"
          :class="{ 'bg-accent ring-1 ring-inset ring-primary/15': selected === r.room }"
          @click="choose(r.room)"
        >
          <span class="size-10 shrink-0 rounded-full grid place-items-center bg-primary/10 text-primary font-semibold">
            {{ title(r).slice(0, 1) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-baseline gap-2">
              <strong class="truncate flex-1">{{ title(r) }}</strong>
              <time v-if="r.stamp" class="text-[11px] text-muted-foreground">
                {{ new Date(r.stamp).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }) }}
                {{ new Date(r.stamp).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }}
              </time>
            </span>
            <span v-if="r.company" class="block text-xs truncate text-muted-foreground">{{ r.company }}</span>
            <span class="flex gap-2 items-center pt-1">
              <span class="truncate flex-1 text-muted-foreground text-xs">{{ r.preview || label(r.category) }}</span>
              <span v-if="r.waiting" class="text-amber-700 text-xs">{{ t('chat.waiting') }}</span>
              <span v-if="r.unread" class="bg-red-600 text-white px-1.5 rounded-full text-xs">{{ r.unread }}</span>
            </span>
          </span>
        </button>
      </div>
    </aside>
    <div
      class="min-w-0 flex-1 flex-col bg-background"
      :class="selected ? 'flex' : compact ? 'hidden' : 'hidden md:flex'"
    >
      <template v-if="active">
        <header class="flex shrink-0 items-center gap-2 border-b px-3 py-2.5 bg-background">
          <button
            v-if="rooms.length > 1 || !compact"
            class="p-2"
            :class="{ 'md:hidden': !compact }"
            :aria-label="t('common.back')"
            @click="choose('')"
          >
            <ChevronLeft class="size-5" />
          </button>
          <div class="min-w-0 pr-10">
            <strong class="truncate block">{{ title(active) }}</strong>
            <p class="text-xs text-muted-foreground">
              {{
                active.category === 'family'
                  ? t('chat.privateRoom')
                  : active.supervised && !staff
                    ? t('chat.supervised')
                    : active.company || label(active.category)
              }}
            </p>
          </div>
        </header>
        <ThreadView
          ref="thread"
          :key="owner + active.room"
          :room="active"
          :order="!compact && route.query.room === active.room ? String(route.query.order || '') : ''"
        />
      </template>
      <ChatSkeleton v-else-if="busy" />
      <div v-else class="m-auto text-center text-muted-foreground p-6">
        <MessageCircle class="mx-auto mb-3 size-10 text-primary" />
        {{ t(selected ? 'chat.noAccess' : 'chat.selectConv') }}
        <button v-if="selected" class="block p-3 mx-auto" @click="choose('')">{{ t('common.back') }}</button>
      </div>
    </div>
    <CustomerContext
      v-if="wide && !compact && staff && active?.category === 'support' && active.room.startsWith('s:')"
      :key="owner + active.room"
      :room="active.room"
    />
  </section>
</template>

<style>
@media (max-width: 767px), (pointer: coarse) {
  .chat-desk input,
  .chat-desk textarea {
    font-size: 16px;
  }
}
.chat-desk[data-chat-keyboard],
#global-chat-panel[data-chat-keyboard] {
  position: fixed;
  inset: var(--chat-top) 0 auto;
  width: 100%;
  height: var(--chat-height);
  min-height: 0;
  border-radius: 0;
  z-index: 90;
}
</style>

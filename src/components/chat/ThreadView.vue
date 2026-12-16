<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowDown, Check, CheckCheck, MoreHorizontal, Package, Search, X } from 'lucide-vue-next'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { useMessaging, rpc, mergeEntries, type Room, type Entry } from '@/composables/chat/messaging'
import ChatComposer from './ChatComposer.vue'
const props = defineProps<{ room: Room; order: string }>()
const { t } = useI18n(),
  route = useRoute(),
  router = useRouter()
const { owner, outbox, submit, failed, refresh } = useMessaging()
const target = props.room.room
const list = ref<HTMLElement>(),
  entries = ref<Entry[]>([]),
  needle = ref(''),
  search = ref(false),
  loading = ref(true),
  error = ref(false),
  older = ref(false)
const pinned = ref(true),
  menu = ref(''),
  quote = ref<Entry>(),
  editing = ref(''),
  text = ref(''),
  picture = ref('')
const links = ref<Record<string, string>>({})
const pending = computed(() =>
  outbox.value.filter((m) => m.target === target && !entries.value.some((e) => e.id === m.nonce)),
)
const archived = props.room.category === 'archive'
let stopped = false,
  read = 0,
  request = 0,
  debounce: number | undefined
function ack() {
  const last = entries.value.at(-1)?.seq
  if (
    loading.value ||
    !last ||
    last <= read ||
    document.hidden ||
    !pinned.value ||
    needle.value ||
    !list.value?.clientHeight ||
    stopped
  )
    return
  read = last
  void rpc('im_ack', { target, position_: last, opened: true }).catch(() => {
    read = 0
    error.value = true
  })
}
function scroll() {
  const el = list.value
  if (!el) return
  pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 36
  ack()
}
function bottom() {
  if (!list.value) return
  list.value.scrollTop = list.value.scrollHeight
  pinned.value = true
  ack()
}
async function image(path: string, legacy: boolean) {
  const { data } = await supabase.storage.from(legacy ? 'chat-attachments' : 'im-images').createSignedUrl(path, 1800)
  if (data && !stopped) links.value[path] = data.signedUrl
}
async function load(mode: 'first' | 'sync' | 'older' = 'sync') {
  const id = ++request
  const before = mode === 'older',
    first = mode === 'first'
  const query = needle.value.trim()
  const after = mode === 'sync' && !query ? entries.value.at(-1)?.seq : undefined
  try {
    const page = await rpc<Entry[]>('im_page', {
      target,
      needle: query,
      newer: after,
      older: before ? entries.value[0]?.seq : undefined,
    })
    if (stopped || id !== request) return
    const el = list.value,
      oldHeight = el?.scrollHeight ?? 0

    const stick = first || pinned.value
    if (first || before || !entries.value.length) older.value = page.length === 60
    let merged = mergeEntries(first ? [] : entries.value, page)
    // Reconnect after a gap larger than one page.
    if (after) {
      let batch = page
      while (batch.length === 60 && batch.at(-1)!.seq < props.room.latest) {
        batch = await rpc<Entry[]>('im_page', { target, newer: batch.at(-1)!.seq })
        if (stopped || id !== request) return
        merged = mergeEntries(merged, batch)
      }
    }
    entries.value = merged
    for (const m of merged)
      for (const path of m.images) if (!links.value[path]) void image(path, path !== m.sender + '/' + m.id)
    error.value = false
    loading.value = false
    await nextTick()
    if (before && el) el.scrollTop += el.scrollHeight - oldHeight
    else if (stick) bottom()
  } catch {
    if (id === request) {
      error.value = true
      loading.value = false
    }
  }
}
watch([() => props.room.latest, () => props.room.edits], ([, edits], [, previous]) => {
  if (edits !== previous) void load('first')
  else if (!needle.value) void load()
})
watch(needle, () => {
  request++
  clearTimeout(debounce)
  loading.value = true
  debounce = window.setTimeout(() => load('first'), 220)
})
function visible() {
  if (!document.hidden) ack()
}
document.addEventListener('visibilitychange', visible)
onBeforeUnmount(() => {
  stopped = true
  clearTimeout(debounce)
  document.removeEventListener('visibilitychange', visible)
})
void load('first')
function unpinOrder() {
  void router.replace({ path: '/chat', query: { room: target } })
}
function send(body: string, file?: File) {
  if (archived) return
  const card = props.order || undefined
  void submit({ target, nonce: crypto.randomUUID(), content: body, file, card, quoted: quote.value?.id })
  if (card) unpinOrder()
  quote.value = undefined
  needle.value = ''
  search.value = false
  pinned.value = true
}
async function change(m: Entry, action: string, value_ = '') {
  menu.value = ''
  try {
    await rpc('im_change', { target, msg: m.id, action, value_ })
    editing.value = ''
    await refresh(target)
  } catch {
    error.value = true
  }
}
const time = (m: Entry) => new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const day = (m: Entry) => new Date(m.created_at).toLocaleDateString()
const description = (m?: Entry) => (m?.removed ? t('chat.deleted') : m?.body || m?.order_no || '…')
</script>
<template>
  <div class="relative flex flex-1 min-h-0 flex-col">
    <button
      v-if="!search"
      class="absolute -top-10 right-3 bg-background p-2 rounded-full"
      :title="t('chat.searchMessages')"
      @click="search = true"
    >
      <Search class="size-4" />
    </button>
    <label v-else class="flex items-center gap-2 bg-background p-2 border-b">
      <input
        v-model="needle"
        class="flex-1 p-2 rounded-lg bg-muted"
        type="search"
        :placeholder="t('chat.searchMessages')"
      />
      <button
        @click="
          () => {
            search = false
            needle = ''
          }
        "
      >
        <X class="size-5" />
      </button>
    </label>
    <button
      v-if="error || failed"
      class="text-destructive py-2"
      @click="
        () => {
          refresh(target)
          load()
        }
      "
    >
      {{ t('chat.connectError') }} {{ t('chat.retry') }}
    </button>
    <div ref="list" class="overflow-y-auto overscroll-contain flex-1 p-3 sm:p-4" role="log" @scroll.passive="scroll">
      <p v-if="loading || !entries.length" class="p-4 text-center text-muted-foreground">
        {{ t(loading ? 'chat.loading' : 'chat.emptyMessages') }}
      </p>
      <button v-if="older" class="block mx-auto p-2 text-primary" @click="load('older')">{{ t('chat.older') }}</button>
      <template v-for="(m, i) in entries" :key="m.id">
        <div v-if="!i || day(entries[i - 1]) !== day(m)" class="text-center my-4 text-xs text-muted-foreground">
          {{ day(m) }}
        </div>
        <article class="chat-row flex flex-col mb-3" :class="m.sender === owner ? 'items-end' : 'items-start'">
          <span v-if="m.sender !== owner" class="text-xs font-medium text-muted-foreground mb-1">
            {{ m.author }} {{ m.staff && room.category === 'support' ? '· ' + t('chat.staff') : '' }}
          </span>
          <div
            class="max-w-[85%] sm:max-w-[min(78%,42rem)] rounded-2xl px-3 py-2 shadow-sm"
            :class="
              m.sender === owner
                ? 'bg-primary text-primary-foreground rounded-br-sm'
                : 'bg-background border rounded-bl-sm'
            "
          >
            <blockquote v-if="m.reply && !m.removed" class="border-l-2 pl-2 text-xs opacity-80 truncate mb-1">
              {{ description(entries.find((x) => x.id === m.reply)) }}
            </blockquote>
            <RouterLink
              v-if="m.order_id"
              :to="'/orders/' + m.order_id"
              class="flex gap-2 items-center border rounded-lg p-2 my-1"
            >
              <Package class="size-4" />
              {{ t('chat.orderBadge') }} #{{ m.order_no }}
            </RouterLink>
            <button v-for="p in m.images" :key="p" class="block" @click="picture = links[p]">
              <img :src="links[p]" class="max-h-56 rounded-lg" :alt="t('chat.replyImage')" @load="pinned && bottom()" />
            </button>
            <p v-if="m.body || m.removed" class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ description(m) }}</p>
            <div class="flex items-center justify-end gap-1 text-[11px] mt-0.5">
              <span v-for="(count, emoji) in m.reactions" :key="emoji">{{ emoji }} {{ count }}</span>
              <time>{{ time(m) }}</time>
              <span
                v-if="m.sender === owner"
                :title="
                  t(
                    m.previously_read || m.seq <= room.seen
                      ? 'chat.read'
                      : m.seq <= room.received
                        ? 'chat.delivered'
                        : 'chat.delivery',
                  )
                "
              >
                <CheckCheck
                  v-if="m.previously_read || m.seq <= room.received"
                  class="size-4"
                  :class="m.previously_read || m.seq <= room.seen ? 'text-emerald-200' : 'opacity-60'"
                />
                <Check v-else class="size-4" />
              </span>
              <button
                v-if="!archived && !m.removed"
                class="px-1"
                :aria-label="t('common.more')"
                @click="menu = menu === m.id ? '' : m.id"
              >
                <MoreHorizontal class="size-4" />
              </button>
            </div>
          </div>
          <div v-if="menu === m.id" class="flex flex-wrap rounded-xl bg-background shadow p-2 gap-3 text-xs">
            <button v-for="emoji in ['👍', '❤️', '😂', '🎉', '🙏']" :key="emoji" @click="change(m, 'react', emoji)">
              {{ emoji }}
            </button>
            <button @click="change(m, 'clear')">{{ t('chat.unreact') }}</button>
            <button
              @click="
                () => {
                  quote = m
                  menu = ''
                }
              "
            >
              {{ t('chat.reply') }}
            </button>
            <template v-if="m.sender === owner">
              <button
                @click="
                  () => {
                    editing = m.id
                    text = m.body
                    menu = ''
                  }
                "
              >
                {{ t('common.edit') }}
              </button>
              <button class="text-destructive" @click="change(m, 'remove')">{{ t('chat.delete') }}</button>
            </template>
          </div>
          <form v-if="editing === m.id" class="flex gap-2 my-2" @submit.prevent="change(m, 'edit', text)">
            <input v-model="text" class="bg-background min-w-0 p-2" />
            <button>{{ t('common.save') }}</button>
            <button type="button" @click="editing = ''">{{ t('common.cancel') }}</button>
          </form>
        </article>
      </template>
    </div>
    <button v-if="!pinned" class="mx-auto flex gap-2 bg-background shadow rounded-full p-2" @click="bottom">
      <ArrowDown class="size-4" />
      {{ room.unread || '' }}
    </button>
    <div v-for="m in pending" :key="m.nonce" class="flex justify-end p-2 gap-2">
      <span class="truncate">{{ m.content || m.file?.name }}</span>
      <button v-if="m.failed" class="text-destructive shrink-0" @click="submit(m)">{{ t('chat.failureSend') }}</button>
      <span v-else>{{ t('chat.sending') }}</span>
    </div>
    <div v-if="quote" class="flex p-2 justify-between">
      <span class="truncate">{{ description(quote) }}</span>
      <button @click="quote = undefined"><X class="size-4" /></button>
    </div>
    <div v-if="order" class="flex p-2 gap-2 items-center">
      <Package class="size-4" />
      {{ t('chat.discussApproval') }} #{{ route.query.no }}
      <button class="ml-auto" @click="unpinOrder"><X class="size-4" /></button>
    </div>
    <ChatComposer
      v-if="!archived"
      class="pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      :draft-key="owner + target"
      @send="send"
      @pick-image="(file) => send('', file)"
    />
    <button v-if="picture" class="fixed inset-0 z-[100] bg-black/80 grid place-items-center" @click="picture = ''">
      <img :src="picture" class="max-h-[95dvh]" alt="" />
    </button>
  </div>
</template>

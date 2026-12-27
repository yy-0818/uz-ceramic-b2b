<script setup lang="ts">
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import { usePagePull } from '@/composables/usePageRefresh'
import { useActionMenu } from '@/composables/useActionMenu'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'radix-vue'
import {
  ChevronRight,
  Reply,
  Pencil,
  Trash2,
  Smile,
  ArrowDown,
  Check,
  CheckCheck,
  MoreHorizontal,
  Package,
  Search,
  X,
} from 'lucide-vue-next'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { useMessaging, rpc, mergeEntries, type Room, type Entry } from '@/composables/chat/messaging'
import ChatSkeleton from './ChatSkeleton.vue'
import { useResizeObserver } from '@vueuse/core'
import ChatComposer from './ChatComposer.vue'
const props = defineProps<{ room: Room; order: string }>()
const { t, locale } = useI18n(),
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
const { constrained, sideways, placement, onCloseAutoFocus } = useActionMenu(
  menu,
  () => list.value?.querySelector('[data-message-more][aria-expanded="true"]'),
  () => (menu.value = ''),
)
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
useResizeObserver(list, () => {
  if (pinned.value && !loading.value) bottom()
})
const isVoice = (path: string) => path.endsWith('.voice')
async function image(path: string, legacy: boolean) {
  const { data } = await supabase.storage.from(legacy ? 'chat-attachments' : 'im-images').createSignedUrl(path, 1800)
  if (data && !stopped) links.value[path] = data.signedUrl
}
type LoadMode = 'first' | 'sync' | 'older'
let pendingRead: Promise<void> | undefined
function load(mode: LoadMode = 'sync') {
  const task = readMessages(mode).finally(() => {
    if (task === pendingRead) pendingRead = undefined
  })
  pendingRead = task
  return task
}
// Refreshing the inbox may already have started a read via the room watcher.
defineExpose({
  async syncMessages() {
    await (pendingRead ?? load())
    return !error.value
  },
})
async function readMessages(mode: LoadMode) {
  const id = ++request
  const before = mode === 'older',
    first = mode === 'first'
  const query = needle.value.trim()
  const after = mode === 'sync' && !query ? entries.value.at(-1)?.seq : undefined
  try {
    const page = await rpc<Entry[]>('im_page_versions', {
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
        batch = await rpc<Entry[]>('im_page_versions', { target, newer: batch.at(-1)!.seq })
        if (stopped || id !== request) return
        merged = mergeEntries(merged, batch)
      }
    }
    entries.value = merged
    for (const m of merged)
      for (const path of m.images)
        if (!links.value[path]) void image(path, !isVoice(path) && path !== m.sender + '/' + m.id)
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
function productLink(body: string) {
  if (!body.startsWith('/catalog?') && !body.startsWith(location.origin + '/catalog?')) return
  const url = new URL(body, location.origin)
  const model = url.searchParams.get('model')
  const product = url.searchParams.get('product')
  if (/\s/.test(body) || !(model || product)) return
  return {
    path: '/catalog',
    query: {
      model: model ?? undefined,
      product: product ?? undefined,
      level: url.searchParams.get('level') ?? undefined,
      color: url.searchParams.get('color') ?? undefined,
    },
  }
}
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
const expanded = ref(new Set<string>())
const now = ref(Date.now())
const clock = window.setInterval(() => {
  now.value = Date.now()
}, 1000)
onBeforeUnmount(() => window.clearInterval(clock))
const expired = ref('')
const removalExpired = ref('')
function canRemove(m: Entry, at: number) {
  const age = at - Date.parse(m.created_at)
  return (
    !archived && !m.removed && m.sender === owner.value && removalExpired.value !== m.id && age >= 0 && age < 3600000
  )
}
function canEdit(m: Entry) {
  return (
    !archived &&
    !m.removed &&
    m.sender === owner.value &&
    !!m.body.trim() &&
    expired.value !== m.id &&
    now.value < Date.parse(m.created_at) + 1800000
  )
}
function author(m: Entry) {
  if (!m.staff && ['support', 'audit', 'family'].includes(props.room.category)) {
    const name = props.room.title?.trim()
    return name && !name.includes('@') && !/^ERP (category|customer) /i.test(name) ? name : t('chat.participants')
  }
  return m.author
}
function versionTime(value: string) {
  return new Date(value).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
async function change(m: Entry, action: string, value_ = '') {
  menu.value = ''
  if (action === 'remove' && !canRemove(m, Date.now())) return
  try {
    await rpc('im_change', { target, msg: m.id, action, value_ })
    editing.value = ''
    await refresh(target)
  } catch (e) {
    if (action === 'remove' && (e as { message?: string }).message === 'REMOVE_EXPIRED') {
      removalExpired.value = m.id
      return
    }
    if (action === 'edit' && (e as { message?: string }).message === 'EDIT_EXPIRED') {
      expired.value = m.id
      return
    }
    error.value = true
  }
}
const time = (m: Entry) =>
  new Date(m.created_at).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
const day = (m: Entry) => new Date(m.created_at).toLocaleDateString(locale.value)
const description = (m?: Entry) =>
  m?.removed ? t('chat.deleted') : m?.body || m?.order_no || (m?.images.some(isVoice) ? t('chat.voice') : '…')
const pullEnabled = usePagePull()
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
    <p v-if="pullEnabled && (error || failed)" role="alert" class="text-destructive py-2">
      {{ t('chat.connectError') }}
    </p>
    <button
      v-else-if="error || failed"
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
    <PagePullPanel :target="list" />
    <div
      ref="list"
      class="min-h-0 overflow-y-auto overscroll-contain flex-1 p-3 sm:p-4"
      role="log"
      @scroll.passive="scroll"
    >
      <ChatSkeleton v-if="loading && !entries.length" />
      <p v-else-if="loading || !entries.length" class="p-4 text-center text-muted-foreground">
        {{ t(loading ? 'chat.loading' : 'chat.emptyMessages') }}
      </p>
      <button v-if="older" data-no-pull class="block mx-auto p-2 text-primary" @click="load('older')">
        {{ t('chat.older') }}
      </button>
      <template v-for="(m, i) in entries" :key="m.id">
        <div v-if="!i || day(entries[i - 1]) !== day(m)" class="text-center my-4 text-xs text-muted-foreground">
          {{ day(m) }}
        </div>
        <article class="chat-row flex flex-col mb-3" :class="m.sender === owner ? 'items-end' : 'items-start'">
          <span v-if="m.sender !== owner" class="text-xs font-medium text-muted-foreground mb-1">
            {{ author(m) }} {{ m.staff && room.category === 'support' ? '· ' + t('chat.staff') : '' }}
          </span>
          <template v-if="expanded.has(m.id) && !m.removed">
            <div
              v-for="(version, index) in m.history"
              :key="index"
              class="max-w-[85%] sm:max-w-[min(78%,42rem)] mb-1 rounded-2xl px-3.5 py-2 text-sm"
              :class="m.sender === owner ? 'bg-primary/10 text-muted-foreground' : 'bg-muted/60 text-muted-foreground'"
            >
              <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ version.body }}</p>
              <time class="block text-right text-[11px] opacity-80">
                {{ versionTime(m.history?.[index - 1]?.edited_at ?? m.created_at) }}
              </time>
            </div>
          </template>
          <div
            class="max-w-[85%] sm:max-w-[min(78%,42rem)] rounded-[20px] px-3.5 py-2 shadow-sm"
            :class="
              m.sender === owner
                ? 'bg-primary/15 text-foreground dark:bg-primary/20 ring-1 ring-inset ring-primary/10 rounded-br-md'
                : 'bg-card text-card-foreground ring-1 ring-inset ring-border rounded-bl-md'
            "
          >
            <blockquote v-if="m.reply && !m.removed" class="border-l-2 pl-2 text-xs opacity-80 truncate mb-1">
              {{ description(entries.find((x) => x.id === m.reply)) }}
            </blockquote>
            <RouterLink
              v-if="m.order_id"
              :to="'/orders/' + m.order_id"
              class="group block w-64 max-w-full py-1 rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div class="flex items-center gap-3 pb-3">
                <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Package class="size-5" />
                </span>
                <div class="min-w-0">
                  <div class="text-xs font-medium text-muted-foreground">{{ t('chat.orderBadge') }}</div>
                  <div class="font-semibold tabular-nums tracking-tight break-all">#{{ m.order_no }}</div>
                </div>
              </div>
              <div
                class="flex items-center justify-between border-t border-current/15 pt-2 text-primary text-xs font-semibold"
              >
                {{ t('chat.viewOrder') }}
                <ChevronRight class="size-4 transition-transform group-hover:translate-x-0.5" />
              </div>
            </RouterLink>
            <audio
              v-for="p in m.images.filter(isVoice)"
              :key="p"
              controls
              preload="metadata"
              :src="links[p]"
              class="w-64 max-w-full h-10 my-1"
            />
            <button v-for="p in m.images.filter((p) => !isVoice(p))" :key="p" class="block" @click="picture = links[p]">
              <img :src="links[p]" class="max-h-56 rounded-lg" :alt="t('chat.replyImage')" @load="pinned && bottom()" />
            </button>
            <RouterLink
              v-if="!m.removed && m.body && productLink(m.body)"
              :to="productLink(m.body)!"
              class="my-1 flex items-center gap-2 rounded-xl bg-card text-primary p-3 font-semibold"
            >
              <Package class="size-5" />
              <span class="min-w-0 break-all">{{ t('workspace.product') }} {{ productLink(m.body)?.query.model }}</span>
              <ChevronRight class="size-4" />
            </RouterLink>
            <p v-else-if="m.body || m.removed" class="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {{ description(m) }}
            </p>
            <div class="flex flex-wrap items-center justify-end gap-1 text-[11px] mt-0.5">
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
                  :class="m.previously_read || m.seq <= room.seen ? 'text-primary' : 'opacity-60'"
                />
                <Check v-else class="size-4" />
              </span>
              <PopoverRoot
                v-if="!archived && !m.removed"
                :open="menu === m.id"
                @update:open="
                  (open) => {
                    if (open) {
                      now = Date.now()
                      menu = m.id
                    } else if (menu === m.id) menu = ''
                  }
                "
              >
                <PopoverTrigger
                  data-message-more
                  class="inline-flex shrink-0 justify-center items-center size-11 -mr-2 -my-1 md:my-0 md:mr-0 md:w-7 md:h-6 rounded-full hover:bg-foreground/10"
                  :aria-label="t('common.more')"
                >
                  <MoreHorizontal class="size-4" />
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent
                    data-message-actions
                    v-bind="constrained ? placement : { collisionPadding: 8 }"
                    :side="sideways ? (m.sender === owner ? 'left' : 'right') : 'top'"
                    :align="sideways ? 'center' : m.sender === owner ? 'end' : 'start'"
                    :side-offset="8"
                    :collision-boundary="constrained ? undefined : list"
                    hide-when-detached
                    @close-auto-focus="onCloseAutoFocus"
                    class="menu-surface w-60 max-h-[var(--radix-popover-content-available-height)] overflow-auto overscroll-contain p-1.5 text-sm [&>button]:min-h-11 [&>button]:flex [&>button]:items-center [&>button]:gap-3 [&>button]:w-full [&>button]:rounded-xl [&>button]:p-2.5 [&>button:hover]:bg-muted [&_svg]:size-4"
                  >
                    <div class="flex justify-between border-b pb-1 mb-1">
                      <button
                        class="size-11 rounded-full text-xl hover:bg-muted focus-visible:bg-muted"
                        v-for="emoji in ['👍', '❤️', '😂', '🎉', '🙏']"
                        :key="emoji"
                        @click="change(m, 'react', emoji)"
                      >
                        {{ emoji }}
                      </button>
                    </div>
                    <button v-if="Object.keys(m.reactions).length" @click="change(m, 'clear')">
                      <Smile />
                      {{ t('chat.unreact') }}
                    </button>
                    <button
                      @click="
                        () => {
                          quote = m
                          menu = ''
                        }
                      "
                    >
                      <Reply />
                      {{ t('chat.reply') }}
                    </button>
                    <template v-if="m.sender === owner">
                      <button
                        v-if="canEdit(m)"
                        @click="
                          () => {
                            editing = m.id
                            text = m.body
                            menu = ''
                          }
                        "
                      >
                        <Pencil />
                        {{ t('common.edit') }}
                      </button>
                      <button v-if="canRemove(m, now)" class="text-destructive" @click="change(m, 'remove')">
                        <Trash2 />
                        {{ t('chat.delete') }}
                      </button>
                    </template>
                  </PopoverContent>
                </PopoverPortal>
              </PopoverRoot>
            </div>
          </div>
          <button
            v-if="!m.removed && m.history?.length"
            type="button"
            class="text-xs text-primary py-1 px-2 hover:underline"
            :aria-expanded="expanded.has(m.id)"
            @click="expanded.has(m.id) ? expanded.delete(m.id) : expanded.add(m.id)"
          >
            {{ t(expanded.has(m.id) ? 'chat.hideHistory' : 'chat.edited') }} ·
            {{ versionTime(m.history[m.history.length - 1].edited_at) }}
          </button>
          <form
            v-if="editing === m.id && !m.removed"
            class="w-full max-w-md rounded-2xl bg-background border p-3 my-2 shadow-sm"
            @submit.prevent="canEdit(m) && text.trim() && text !== m.body && change(m, 'edit', text)"
            @keydown.esc="editing = ''"
          >
            <textarea
              v-model="text"
              rows="3"
              maxlength="8000"
              :aria-label="t('common.edit')"
              class="w-full bg-transparent p-2 rounded-lg border focus:ring-2 focus:ring-ring"
            />
            <div class="flex items-center gap-3 text-sm mt-2">
              <span v-if="!canEdit(m)" class="text-xs text-destructive">{{ t('chat.editExpired') }}</span>
              <button type="button" class="ml-auto" @click="editing = ''">{{ t('common.cancel') }}</button>
              <button
                :disabled="!canEdit(m) || !text.trim() || text === m.body"
                class="rounded-full bg-primary text-primary-foreground px-4 py-1.5 disabled:opacity-40"
              >
                {{ t('common.save') }}
              </button>
            </div>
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
      {{ t(room.category === 'family' ? 'chat.discussApproval' : 'chat.orderBadge') }} #{{ route.query.no }}
      <button class="ml-auto" @click="unpinOrder"><X class="size-4" /></button>
    </div>
    <ChatComposer
      v-if="!archived"
      :class="route.path === '/chat' ? 'max-md:pb-2' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'"
      :draft-key="owner + target"
      @send="send"
      @voice="(file) => send('', file)"
      @pick-image="(file) => send('', file)"
    />
    <button v-if="picture" class="fixed inset-0 z-[100] bg-black/80 grid place-items-center" @click="picture = ''">
      <img :src="picture" class="max-h-[95dvh]" alt="" />
    </button>
  </div>
</template>

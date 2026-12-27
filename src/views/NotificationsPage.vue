<!--
  src/views/NotificationsPage.vue
  Phase 6: 全部通知独立页
  - 全部 / 未读 切换
  - 类型筛选 (chip)
  - 无限加载 (cursor: created_at)
  - 单条点击 → 标记已读 + 跳转 link
  - 全部已读
-->
<script setup lang="ts">
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import Select from '@/components/ui/Select.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import PushSettings from '@/components/chat/PushSettings.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Check, Bell, PackageCheck, MessageCircle, ClipboardList, Users } from 'lucide-vue-next'
import { useNotifications } from '@/composables/useNotifications'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'

const router = useRouter()
const { t, locale } = useI18n()
const notif = useNotifications()

const inbox = ref<HTMLElement>()
const filter = ref<'all' | 'unread'>('all')
const kindFilter = ref('')
const loadingMore = ref(false)

const filtered = computed(() => {
  let arr = notif.list.value
  if (filter.value === 'unread') arr = arr.filter((n) => !n.read_at)
  if (kindFilter.value) arr = arr.filter((n) => n.kind === kindFilter.value)
  return arr
})

const kindOptions = computed(() => [
  { id: '', label: t('notif.filterAll') },
  { id: 'stock_receipt', label: t('notif.kind.stock_receipt') },
  { id: 'chat_message', label: t('notif.kind.chat_message') },
  { id: 'order_status', label: t('notif.kind.order_status') },
  { id: 'system', label: t('notif.kind.system') },
])

const titleOf = (n: any) => notif.renderText(n).title || n.title || ''
const bodyOf = (n: any) => notif.renderText(n).body || n.body || ''

function formatTime(iso: string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return iso
  const now = new Date()
  return date.toLocaleString(locale.value, {
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
function kindIcon(kind: string) {
  switch (kind) {
    case 'stock_receipt':
      return PackageCheck
    case 'order_status':
      return ClipboardList
    case 'chat_message':
      return MessageCircle
    case 'staff_assigned':
    case 'staff_transferred':
      return Users
    default:
      return Bell
  }
}
const onItemClick = async (n: any) => {
  if (!n.read_at) {
    try {
      await notif.markRead(n.id)
    } catch {
      /* ignore */
    }
  }
  if (n.link) {
    try {
      router.push(n.link)
    } catch {
      window.location.href = n.link
    }
  }
}

const onMarkAll = async () => {
  try {
    await notif.markAllRead()
  } catch {
    /* ignore */
  }
}

const onLoadMore = async () => {
  if (loadingMore.value) return
  if (notif.list.value.length < 50) return
  loadingMore.value = true
  try {
    await notif.fetchList(Math.min(notif.list.value.length + 50, 200))
  } finally {
    loadingMore.value = false
  }
}

onMounted(async () => {
  await notif.ensureSubscribed()
  await notif.fetchList(100, false, true)
  await notif.fetchUnreadCount()
})

onPageRefresh(
  async () => {
    const results = await Promise.allSettled([
      notif.fetchList(Math.max(100, notif.list.value.length)),
      notif.fetchUnreadCount(true),
    ])
    return results.every((result) => result.status === 'fulfilled')
  },
  { busy: () => loadingMore.value || notif.loading.value },
)
</script>

<template>
  <div class="w-full min-w-0 md:flex md:min-h-[24rem] md:flex-1 md:flex-col">
    <div
      class="grid min-w-0 gap-3 md:min-h-0 md:flex-1 md:grid-rows-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_clamp(15rem,30%,26rem)]"
    >
      <PushSettings
        class="min-w-0 md:!mb-0 md:col-start-2 md:row-start-1 md:min-h-0 md:overflow-y-auto md:overscroll-contain"
      />
      <section ref="inbox" class="min-w-0 md:col-start-1 md:row-start-1 md:flex md:min-h-0 md:flex-col">
        <!-- 列表 -->
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
          <!-- 筛选 -->
          <div class="flex shrink-0 items-center gap-2 border-b p-2 sm:p-3 flex-wrap">
            <div class="ui-tabs text-sm">
              <button
                class="min-h-10 px-3 rounded-lg font-medium"
                :class="filter === 'all' ? 'bg-background shadow-sm' : 'text-muted-foreground'"
                :aria-pressed="filter === 'all'"
                @click="filter = 'all'"
              >
                {{ t('notif.allTab') }}
              </button>
              <button
                class="min-h-10 px-3 rounded-lg font-medium"
                :class="filter === 'unread' ? 'bg-background shadow-sm' : 'text-muted-foreground'"
                :aria-pressed="filter === 'unread'"
                @click="filter = 'unread'"
              >
                {{ t('notif.unreadTab') }}
                <span
                  v-if="notif.unread.value > 0"
                  class="ml-1 inline-flex min-w-4 justify-center rounded-full bg-destructive/10 px-1 text-xs font-medium tabular-nums text-destructive"
                  aria-hidden="true"
                >
                  {{ notif.unread.value }}
                </span>
              </button>
            </div>
            <Button
              class="ml-auto shrink-0 max-md:size-11 max-md:p-0 xl:order-last"
              :aria-label="t('notif.markAllRead')"
              :title="t('notif.markAllRead')"
              v-if="notif.unread.value > 0"
              size="sm"
              variant="outline"
              @click="onMarkAll"
            >
              <Check class="size-5" />
              <span class="hidden md:inline">{{ t('notif.markAllRead') }}</span>
            </Button>
            <Select
              v-model="kindFilter"
              :aria-label="t('notif.preferences')"
              class="ml-auto flex-1 max-w-36 gap-1 px-2 md:hidden"
              :options="kindOptions.map((k) => ({ value: k.id, label: k.label }))"
            />
            <div
              class="hidden md:flex min-w-0 items-center gap-1 flex-wrap order-last basis-full xl:order-none xl:basis-auto"
            >
              <button
                v-for="k in kindOptions"
                :key="k.id ?? 'all'"
                :aria-pressed="kindFilter === k.id"
                class="min-h-9 px-2.5 rounded-full text-xs border transition"
                :class="
                  kindFilter === k.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'border-border hover:bg-muted'
                "
                @click="kindFilter = k.id"
              >
                {{ k.label }}
              </button>
            </div>
          </div>

          <PagePullPanel :target="inbox" />
          <div
            v-if="notif.loading.value && !notif.list.value.length"
            class="max-h-[60dvh] divide-y overflow-hidden md:min-h-0 md:flex-1"
            role="status"
            :aria-label="t('common.loading')"
          >
            <div v-for="i in 4" :key="i" class="flex gap-3 px-3 py-3 md:px-4">
              <Skeleton class="size-9 shrink-0 rounded-xl" />
              <div class="min-w-0 flex-1 space-y-2.5">
                <div class="flex h-5 items-center justify-between gap-2">
                  <Skeleton class="h-4 w-2/5" />
                  <Skeleton class="h-3 w-1/4" />
                </div>
                <Skeleton class="h-3 w-full" />
                <Skeleton class="h-3 w-3/5" />
              </div>
            </div>
          </div>
          <div v-else-if="filtered.length === 0" class="text-center text-sm text-muted-foreground py-12">
            {{ t('notif.empty') }}
          </div>
          <ul
            v-else
            :key="filter + ':' + kindFilter"
            class="max-h-[60dvh] overflow-y-auto divide-y md:min-h-0 md:max-h-none md:flex-1 md:overscroll-contain"
          >
            <li
              v-for="n in filtered"
              :key="n.id"
              class="relative px-3 md:px-4 py-3 cursor-pointer hover:bg-muted/60 flex gap-3"
              :class="!n.read_at ? 'bg-primary/5' : ''"
              tabindex="0"
              role="button"
              @keydown.enter.prevent="onItemClick(n)"
              @keydown.space.prevent="onItemClick(n)"
              @click="onItemClick(n)"
            >
              <span
                class="grid size-9 shrink-0 place-items-center rounded-xl"
                :class="n.read_at ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary'"
              >
                <component :is="kindIcon(n.kind)" class="size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline gap-2">
                  <span class="min-w-0 text-sm [overflow-wrap:anywhere]" :class="!n.read_at && 'font-semibold'">
                    {{ titleOf(n) }}
                  </span>
                  <span class="ml-auto text-xs text-muted-foreground shrink-0">{{ formatTime(n.created_at) }}</span>
                </div>
                <p
                  v-if="bodyOf(n) && bodyOf(n) !== titleOf(n)"
                  class="text-sm text-muted-foreground mt-1 [overflow-wrap:anywhere]"
                >
                  {{ bodyOf(n) }}
                </p>
                <p class="sr-only">
                  {{ t(`notif.kind.${n.kind}`) }}
                </p>
              </div>
              <span
                v-if="!n.read_at"
                class="h-2 w-2 rounded-full bg-primary shrink-0 mt-2"
                :title="t('notif.unread')"
              />
            </li>
          </ul>

          <!-- 加载更多 -->
          <div v-if="notif.list.value.length >= 50" class="shrink-0 border-t py-1 text-center">
            <Button variant="ghost" size="sm" :disabled="loadingMore" @click="onLoadMore">
              {{ loadingMore ? '…' : t('notif.loadNext') }}
            </Button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

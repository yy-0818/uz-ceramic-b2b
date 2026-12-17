<!--
  NotificationBell —— 顶栏铃铛 + 红点 + dropdown
  - 显示 unread 数 (badge)
  - 点击打开 dropdown 列表
  - 点击单条 → 标记已读 + 跳到 link
  - "全部已读" / 浏览器通知开关
-->
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Bell, Check, BellOff } from 'lucide-vue-next'
import { useNotifications } from '@/composables/useNotifications'
import { useI18n } from '@/lib/i18n'

const router = useRouter()
const { t } = useI18n()
const notif = useNotifications()

const open = ref(false)
const bellRef = ref<HTMLDivElement | null>(null)
const bellBtnRef = ref<HTMLButtonElement | null>(null)
const baseTitle = ref<string>(typeof document !== 'undefined' ? document.title : '')

const badgeText = computed(() => {
  if (notif.unread.value <= 0) return ''
  if (notif.unread.value > 9) return '9+'
  return String(notif.unread.value)
})

const load = async () => {
  await Promise.all([notif.fetchList(50, false, true), notif.fetchUnreadCount()])
}

const onToggle = async () => {
  open.value = !open.value
  if (open.value) await load()
}

const onItemClick = async (n: any) => {
  if (!n.read_at) {
    try {
      await notif.markRead(n.id)
    } catch {
      /* ignore */
    }
  }
  open.value = false
  if (n.link) {
    if (router) {
      try {
        router.push(n.link)
      } catch {
        window.location.href = n.link
      }
    } else {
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

const onDocClick = (e: MouseEvent) => {
  if (!open.value) return
  const target = e.target as HTMLElement
  if (bellRef.value?.contains(target) || bellBtnRef.value?.contains(target)) return
  open.value = false
}

let lastRepair = Date.now()
const repairPush = () => {
  if (document.hidden || (!notif.pushError.value && Date.now() - lastRepair < 300000)) return
  lastRepair = Date.now()
  notif.restorePush()
}
const onVisibility = async () => {
  repairPush()
  // 回到前台时刷新未读
  if (document.visibilityState === 'visible') {
    await notif.fetchUnreadCount()
  }
}

watch(notif.unread, (n) => {
  const base = baseTitle.value
  if (n > 0) {
    document.title = `(${n > 9 ? '9+' : n}) ${base}`
  } else if (document.title !== base) {
    document.title = base
  }
})

const formatTime = (iso: string) => {
  try {
    const d = new Date(iso)
    const diff = Date.now() - d.getTime()
    if (diff < 60_000) return '刚刚'
    if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
    if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
    return d.toLocaleDateString()
  } catch {
    return ''
  }
}

const kindIcon = (k: string) => {
  switch (k) {
    case 'stock_receipt':
      return '📥'
    case 'order_status':
      return '📦'
    case 'chat_message':
      return '💬'
    case 'staff_assigned':
      return '🙋'
    case 'staff_transferred':
      return '🔁'
    default:
      return '🔔'
  }
}

const titleOf = (n: any) => notif.renderText(n).title || n.title || ''
const bodyOf = (n: any) => notif.renderText(n).body || n.body || ''

onMounted(async () => {
  document.addEventListener('click', onDocClick)
  window.addEventListener('online', repairPush)
  document.addEventListener('visibilitychange', onVisibility)
  await notif.ensureSubscribed()
  await load()
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('online', repairPush)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <div ref="bellRef" class="notification-anchor relative">
    <button
      ref="bellBtnRef"
      type="button"
      :aria-expanded="open"
      class="relative h-9 w-9 inline-flex items-center justify-center rounded-full hover:bg-muted transition"
      :title="t('notif.title')"
      @click.stop="onToggle"
    >
      <Bell class="h-5 w-5" :class="{ 'bell-unread': badgeText }" />
      <span
        v-if="badgeText"
        class="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-medium inline-flex items-center justify-center"
      >
        {{ badgeText }}
      </span>
    </button>

    <div
      v-if="open"
      class="absolute right-0 top-full mt-1 z-50 notification-panel w-[400px] max-h-[70vh] overflow-hidden rounded-lg border bg-background shadow-lg flex flex-col"
    >
      <p v-if="notif.pushError.value" role="alert" class="text-xs text-destructive px-3 py-2">
        {{ t('notif.pushError') }}
      </p>
      <!-- 头部 -->
      <div class="flex items-center justify-between px-3 py-2 border-b">
        <h3 class="text-sm font-semibold">{{ t('notif.title') }}</h3>
        <div class="flex items-center gap-1">
          <button
            v-if="notif.pushSupported"
            class="h-7 w-7 rounded-full inline-flex items-center justify-center hover:bg-muted text-muted-foreground"
            :title="notif.pushEnabled.value ? t('notif.browserOn') : t('notif.browserOff')"
            :disabled="notif.pushBusy.value"
            @click.stop="notif.togglePush"
          >
            <Bell v-if="notif.pushEnabled.value" class="h-3.5 w-3.5" />
            <BellOff v-else class="h-3.5 w-3.5" />
          </button>
          <button
            v-if="notif.unread.value > 0"
            class="h-7 px-2 text-xs rounded inline-flex items-center gap-1 hover:bg-muted text-muted-foreground"
            @click.stop="onMarkAll"
          >
            <Check class="h-3 w-3" />
            {{ t('notif.markAllRead') }}
          </button>
        </div>
      </div>

      <!-- 列表 -->
      <div class="flex-1 overflow-y-auto">
        <div
          v-if="notif.loading.value && notif.list.value.length === 0"
          class="p-6 text-center text-xs text-muted-foreground"
        >
          {{ t('notif.loading') }}
        </div>
        <div v-else-if="notif.list.value.length === 0" class="p-6 text-center text-xs text-muted-foreground">
          {{ t('notif.empty') }}
        </div>
        <ul v-else class="divide-y">
          <li
            v-for="n in notif.list.value.slice(0, 20)"
            :key="n.id"
            class="px-3 py-2 cursor-pointer hover:bg-muted/60 flex gap-2"
            :class="!n.read_at ? 'bg-primary/5' : ''"
            @click="onItemClick(n)"
          >
            <div class="text-xl shrink-0 leading-none mt-0.5">{{ kindIcon(n.kind) }}</div>
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline gap-2">
                <span class="text-sm font-medium truncate">{{ titleOf(n) }}</span>
                <span class="ml-auto text-[10px] text-muted-foreground shrink-0">{{ formatTime(n.created_at) }}</span>
              </div>
              <p class="text-xs text-muted-foreground truncate">{{ bodyOf(n) }}</p>
            </div>
            <span
              v-if="!n.read_at"
              class="h-2 w-2 rounded-full bg-primary shrink-0 mt-1.5"
              :title="t('notif.unread')"
            />
          </li>
        </ul>
      </div>

      <!-- 底部 -->
      <div v-if="notif.list.value.length > 0" class="border-t px-3 py-1.5 text-center">
        <RouterLink to="/notifications" class="text-xs text-primary hover:underline" @click="open = false">
          {{ t('notif.pageTitle') }} →
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.notification-panel {
  max-width: calc(100vw - 2rem);
}
@media (max-width: 540px) {
  .notification-anchor {
    position: static;
  }
  .notification-panel {
    right: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .bell-unread {
    transform-origin: 50% 15%;
    animation: bell-ring 3.2s ease-in-out infinite;
  }
}
@keyframes bell-ring {
  0%,
  20%,
  100% {
    transform: rotate(0);
  }
  4%,
  12% {
    transform: rotate(15deg);
  }
  8%,
  16% {
    transform: rotate(-12deg);
  }
}
</style>

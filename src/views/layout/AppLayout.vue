<!--
  src/views/layout/AppLayout.vue
  按角色显示导航；移动端底部精简为 4 个主项 + "更多" 抽屉
-->
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { readCustomerDirectory } from '@/lib/customerDirectory'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import {
  LogOut,
  Factory,
  Package,
  Filter,
  FileText,
  Landmark,
  Truck,
  Database,
  Users,
  Headphones,
  MoreHorizontal,
  ArrowLeft,
  Settings,
  Bell,
} from 'lucide-vue-next'

import RouteContent from '@/components/ui/RouteContent.vue'
import { usePageBack } from '@/composables/usePageBack'
import { useAuth } from '@/composables/useAuth'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'
import ThemeToggle from '@/components/ui/ThemeToggle.vue'
import LocaleMenu from '@/components/ui/LocaleMenu.vue'
import ChatWindow from '@/components/chat/ChatWindow.vue'
import NotificationBell from '@/components/chat/NotificationBell.vue'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const { account, appUser, isAdmin, signOut } = useAuth()

type NavItem = { name: string; to: string; icon: any }

const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = []
  if (appUser.value?.role === 'guest') return items
  if (appUser.value?.role === 'test_customer') return [{ name: t('nav.catalog'), to: '/catalog', icon: Package }]
  if (['customer', 'fin_customer'].includes(appUser.value?.role ?? '') || isAdmin.value) {
    items.push({ name: t('nav.catalog'), to: '/catalog', icon: Package })
    items.push({ name: t('nav.orders'), to: '/orders', icon: FileText })
  }
  if (isAdmin.value) {
    items.push({ name: t('nav.allProducts'), to: '/admin/products', icon: Database })
    items.push({ name: t('nav.assign'), to: '/admin/assign', icon: Filter })
    items.push({ name: t('nav.accounts'), to: '/admin/accounts', icon: Users })
    items.push({ name: t('nav.finance'), to: '/finance', icon: Landmark })
    items.push({ name: t('nav.fulfillment'), to: '/warehouse', icon: Truck })
  }
  if (appUser.value) {
    items.push({ name: t('chat.workspace'), to: '/chat', icon: Headphones })
  }
  items.push({ name: t('notif.title'), to: '/notifications', icon: Bell })
  items.push({ name: t('nav.settings'), to: '/settings', icon: Settings })
  return items
})

// 移动端：底部固定 4 项 = catalog/orders + 当前角色最高频入口 + "更多"
// 这样在 admin 视角下也能露出核心 + 抽屉。
const MOBILE_PRIMARY: Record<string, string[]> = {
  admin: ['/admin/products', '/admin/accounts', '/chat'],
  customer: ['/catalog', '/orders', '/chat'],
  fin_customer: ['/catalog', '/orders', '/chat'],
}

const primaryItems = computed<NavItem[]>(() => {
  const priorities = MOBILE_PRIMARY[appUser.value?.role ?? 'customer'] ?? ['/catalog', '/orders']
  const picked: NavItem[] = []
  for (const to of priorities) {
    const found = navItems.value.find((n) => n.to === to)
    if (found) picked.push(found)
  }
  return picked.slice(0, 4)
})

const overflowItems = computed<NavItem[]>(() => {
  const used = new Set(primaryItems.value.map((n) => n.to))
  return navItems.value.filter((n) => !used.has(n.to))
})

const navigationGroups = computed(() => {
  const groups = [
    {
      key: 'workspace',
      title: t('nav.workspaceSection'),
      items: navItems.value.filter(
        (item) => !item.to.startsWith('/admin/') && !['/chat', '/notifications', '/settings'].includes(item.to),
      ),
    },
    {
      key: 'management',
      title: t('nav.managementSection'),
      items: navItems.value.filter((item) => item.to.startsWith('/admin/')),
    },
    {
      key: 'support',
      title: t('nav.supportSection'),
      items: navItems.value.filter((item) => ['/chat', '/notifications', '/settings'].includes(item.to)),
    },
  ]
  return (isAdmin.value ? [groups[1]!, groups[0]!, groups[2]!] : groups).filter((group) => group.items.length)
})
const isTestCustomer = computed(() => appUser.value?.role === 'test_customer')
const isGuest = computed(() => appUser.value?.role === 'guest')
const roleLabel = computed(() =>
  ['customer', 'fin_customer'].includes(appUser.value?.role ?? '')
    ? t('nav.customerRole')
    : appUser.value
      ? t(`staff.role.${appUser.value.is_super_admin ? 'super_admin' : appUser.value.role}`)
      : '',
)
const moreOpen = ref(false)
const headerScrolled = ref(false)
const updateHeaderScroll = () => {
  headerScrolled.value = window.scrollY > 4
}
const pageContent = ref<HTMLElement | null>(null)
const mobileNav = ref<HTMLElement | null>(null)
const mobileNavOverContent = ref(false)

watch(
  [pageContent, mobileNav],
  ([content, toolbar], _, onCleanup) => {
    if (!content || !toolbar) {
      mobileNavOverContent.value = false
      return
    }

    let frame = 0
    const update = () => {
      frame = 0
      const surface = toolbar.getBoundingClientRect()
      const behind = content.getBoundingClientRect()
      mobileNavOverContent.value =
        surface.height > 0 && behind.height > 0 && behind.top < surface.bottom && behind.bottom > surface.top
    }
    const scheduleUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    const observer = new ResizeObserver(scheduleUpdate)
    observer.observe(content)
    observer.observe(toolbar)
    window.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    scheduleUpdate()

    onCleanup(() => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    })
  },
  { flush: 'post' },
)

const customerReadError = ref<string | null>(null)
const refreshCustomers = async () => {
  if (isGuest.value || isTestCustomer.value || document.hidden || route.path === '/admin/accounts') return
  try {
    await readCustomerDirectory()
    customerReadError.value = null
  } catch (cause) {
    customerReadError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  }
}
let customerTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  updateHeaderScroll()
  window.addEventListener('scroll', updateHeaderScroll, { passive: true })
  void refreshCustomers()
  customerTimer = setInterval(() => void refreshCustomers(), 30_000)
  window.addEventListener('focus', refreshCustomers)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateHeaderScroll)
  clearInterval(customerTimer)
  window.removeEventListener('focus', refreshCustomers)
})

const isActive = (to: string) => route.path === to || route.path.startsWith(to + '/')
const moreActive = computed(() => moreOpen.value || overflowItems.value.some((item) => isActive(item.to)))
const activeMobileIndex = computed(() =>
  moreActive.value ? primaryItems.value.length : primaryItems.value.findIndex((item) => isActive(item.to)),
)

const onLogout = async () => {
  await signOut()
  await router.replace('/login')
}

const goAndClose = (to: string) => {
  moreOpen.value = false
  router.push(to)
}

// Route metadata defines the parent even for pages absent from the main nav.
const parentNavTo = computed(() => route.meta.parent)
const showBack = computed(() => Boolean(parentNavTo.value))
const pageTitle = computed(() => (route.meta.title ? t(route.meta.title) : 'ZP B2B'))
const parentTitle = computed(() => {
  if (!parentNavTo.value) return ''
  const title = router.resolve(parentNavTo.value).meta.title
  return title ? t(title) : ''
})
const onBack = usePageBack()
watch(
  () => route.fullPath,
  () => {
    moreOpen.value = false
  },
)
</script>

<template>
  <div class="min-h-dvh flex flex-col md:flex-row">
    <!-- Desktop navigation uses the same role-aware destinations as mobile. -->
    <aside
      class="app-sidebar hidden md:sticky top-0 md:flex w-64 shrink-0 border-r border-border/60 flex-col h-dvh self-start"
    >
      <div class="flex h-20 shrink-0 items-center gap-3 px-5">
        <div
          class="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm shadow-primary/10"
        >
          <Factory class="h-5 w-5" />
        </div>
        <div>
          <span class="block text-base font-semibold tracking-tight">ZP B2B</span>
          <span class="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            {{ t('nav.platform') }}
          </span>
        </div>
      </div>
      <nav class="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        <div v-for="group in navigationGroups" :key="group.key" class="mt-4 first:mt-1">
          <p class="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
            {{ group.title }}
          </p>
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            class="mb-1 flex items-center gap-3 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-[background-color,color,border-color] duration-150"
            :class="
              isActive(item.to)
                ? 'border-border/40 bg-card text-primary shadow-sm'
                : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            "
          >
            <component :is="item.icon" class="h-[18px] w-[18px] shrink-0" :stroke-width="isActive(item.to) ? 2 : 1.7" />
            <span>{{ item.name }}</span>
            <span v-if="isActive(item.to)" class="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />
          </RouterLink>
        </div>
      </nav>
      <div class="mx-3 mb-3 flex items-center gap-3 rounded-xl border border-border/50 bg-card/70 p-3">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {{ (appUser?.full_name || account?.account_name || 'C').slice(0, 1).toUpperCase() }}
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs font-semibold">
            {{ appUser?.full_name || account?.account_name || 'ZP B2B' }}
          </p>
          <p class="mt-0.5 truncate text-[11px] text-muted-foreground">{{ roleLabel }}</p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          class="h-9 w-9 shrink-0 text-muted-foreground"
          :title="t('common.logout')"
          :aria-label="t('common.logout')"
          @click="onLogout"
        >
          <LogOut class="h-4 w-4" />
        </Button>
      </div>
    </aside>

    <div class="flex-1 flex flex-col min-w-0">
      <header
        :class="{ 'app-header--scrolled': headerScrolled }"
        class="app-header sticky top-0 z-40 min-h-16 shrink-0 border-b border-border/70 flex items-center justify-between gap-2 px-3 md:px-7"
      >
        <div class="flex items-center gap-2 min-w-0">
          <button
            v-if="showBack && !isGuest"
            type="button"
            class="-ml-1 mr-1 h-10 w-10 rounded-xl flex items-center justify-center hover:bg-muted transition shrink-0"
            :aria-label="t('common.back')"
            @click="onBack"
          >
            <ArrowLeft class="h-4 w-4" />
          </button>
          <div
            class="hidden sm:flex md:hidden h-8 w-8 shrink-0 rounded-md bg-primary/10 text-primary items-center justify-center"
          >
            <Factory class="h-4 w-4" />
          </div>
          <span class="text-[15px] font-semibold tracking-tight truncate">{{ pageTitle }}</span>
          <Badge variant="secondary" class="hidden sm:inline-flex text-[10px]">{{ roleLabel }}</Badge>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <NotificationBell v-if="appUser && !isGuest && !isTestCustomer" />
          <LocaleMenu v-if="!isGuest" />
          <ThemeToggle v-if="!isGuest" />
          <Button
            v-if="isGuest"
            size="icon"
            variant="ghost"
            class="h-9 w-9 md:hidden"
            :title="t('common.logout')"
            :aria-label="t('common.logout')"
            @click="onLogout"
          >
            <LogOut class="h-4 w-4" />
          </Button>
        </div>
      </header>

      <main
        class="flex-1 min-w-0 p-3 sm:p-4 md:p-7 max-w-screen-2xl mx-auto w-full md:pb-8"
        :class="
          isGuest
            ? 'pb-4'
            : route.path.startsWith('/admin/accounts')
              ? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]'
              : 'pb-[calc(4.5rem+env(safe-area-inset-bottom))]'
        "
      >
        <div ref="pageContent" class="flow-root">
          <nav
            v-if="parentNavTo"
            :aria-label="t('nav.breadcrumb')"
            class="mb-3 flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RouterLink :to="parentNavTo" class="hover:text-foreground hover:underline">{{ parentTitle }}</RouterLink>
            <span aria-hidden="true">/</span>
            <span aria-current="page" class="text-foreground">{{ pageTitle }}</span>
          </nav>
          <RouteContent />
          <p v-if="customerReadError && route.path !== '/admin/accounts'" role="alert" class="form-error mt-4">
            {{ customerReadError }}
          </p>
        </div>
      </main>

      <!-- 移动端底部 nav：精简 4 个 + "更多" -->
      <nav
        v-if="!isGuest"
        ref="mobileNav"
        aria-label="Mobile navigation"
        class="mobile-nav md:hidden fixed inset-x-2 z-40"
        :class="{ 'mobile-nav--over-content': mobileNavOverContent }"
      >
        <div
          class="mobile-nav-tabs relative grid items-center h-[50px] px-1"
          :style="{ '--tab-count': primaryItems.length + 1, '--tab-index': Math.max(0, activeMobileIndex) }"
        >
          <div class="pointer-events-none absolute inset-x-1 inset-y-0 flex items-center" aria-hidden="true">
            <div class="mobile-nav-selection h-11 rounded-2xl" :class="{ 'opacity-0': activeMobileIndex < 0 }" />
          </div>
          <RouterLink
            v-for="it in primaryItems"
            :key="it.to"
            :to="it.to"
            :aria-current="isActive(it.to) ? 'page' : undefined"
            class="mobile-nav-item relative flex flex-col items-center justify-center gap-0.5 h-11 min-w-0 rounded-2xl text-[11px]"
            :class="isActive(it.to) ? 'mobile-nav-item--active text-primary' : 'text-muted-foreground'"
          >
            <component :is="it.icon" class="h-5 w-5" />
            <span class="max-w-full truncate px-1">{{ it.name }}</span>
          </RouterLink>
          <!-- "更多" 按钮 -->
          <button
            class="mobile-nav-item relative flex flex-col items-center justify-center gap-0.5 h-11 min-w-0 rounded-2xl text-[11px]"
            :class="moreActive ? 'mobile-nav-item--active text-primary' : 'text-muted-foreground'"
            type="button"
            aria-haspopup="dialog"
            :aria-expanded="moreOpen"
            @click="moreOpen = true"
          >
            <MoreHorizontal class="h-5 w-5" />
            <span>{{ t('common.more') }}</span>
          </button>
        </div>
      </nav>
    </div>

    <!-- "更多" 抽屉 -->
    <Dialog v-model:open="moreOpen" size="sm" :title="t('common.allPages')" :description="t('common.allPagesHint')">
      <div v-if="overflowItems.length === 0" class="text-sm text-muted-foreground text-center py-4">
        {{ t('common.allInBar') }}
      </div>
      <ul v-else class="space-y-1">
        <li v-for="it in overflowItems" :key="it.to">
          <button
            class="w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition text-left"
            :class="isActive(it.to) ? 'bg-primary/10 text-primary' : 'hover:bg-muted'"
            @click="goAndClose(it.to)"
          >
            <component :is="it.icon" class="h-4 w-4 shrink-0" />
            <span class="flex-1">{{ it.name }}</span>
          </button>
        </li>
      </ul>
      <div class="mt-4 pt-3 border-t space-y-3">
        <p class="text-xs text-muted-foreground">
          {{ t('common.currentRole') }}
          <strong>{{ roleLabel }}</strong>
          · {{ account?.account_name }}
        </p>
        <div class="flex justify-end md:hidden">
          <Button variant="ghost" @click="onLogout">
            <LogOut class="mr-2 h-4 w-4" />
            {{ t('common.logout') }}
          </Button>
        </div>
      </div>
    </Dialog>

    <!-- 全局聊天浮窗 (OrderDetailPage / 其他页面右下角悬浮) -->
    <ChatWindow
      v-if="appUser && !isGuest && !isTestCustomer"
      fab-size="sm"
      :position="route.path === '/checkout' ? { bottom: 'var(--checkout-chat-bottom)' } : undefined"
    />
  </div>
</template>

<style scoped>
:global(:root) {
  --checkout-chat-bottom: calc(8.5rem + env(safe-area-inset-bottom));
}

@media (min-width: 768px) {
  :global(:root) {
    --checkout-chat-bottom: calc(5.5rem + env(safe-area-inset-bottom));
  }
}

@media (min-width: 1024px) {
  :global(:root) {
    --checkout-chat-bottom: 1.5rem;
  }
}

.app-header {
  padding-top: env(safe-area-inset-top);
  background-color: hsl(var(--background));
}

.app-sidebar {
  background-color: hsl(var(--background));
}

/* Keep the floating surface inside the existing 3.5rem footer allowance. */
.mobile-nav {
  bottom: calc(4px + env(safe-area-inset-bottom));
  border: 1px solid hsl(var(--border) / 0.7);
  border-radius: 1.5rem;
  background-color: hsl(var(--card));
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-float);
}

.mobile-nav-tabs {
  --tab-gap: 0.25rem;
  gap: var(--tab-gap);
  grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
}

.mobile-nav-item {
  -webkit-tap-highlight-color: transparent;
  transition:
    color 180ms ease,
    transform 180ms ease-out;
}

.mobile-nav-item:active {
  transform: scale(0.92);
  transition-duration: 90ms;
}

@media (hover: hover) {
  .mobile-nav-item:hover {
    color: hsl(var(--primary));
  }
}

.mobile-nav-item:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: -2px;
}

.mobile-nav-selection {
  width: calc((100% + var(--tab-gap)) / var(--tab-count) - var(--tab-gap));
  transform: translateX(calc(var(--tab-index) * (100% + var(--tab-gap))));
  transition:
    transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 150ms ease;
  background: hsl(var(--primary) / 0.1);
  box-shadow: inset 0 1px 0 var(--glass-highlight);
}

@supports ((backdrop-filter: blur(2px)) or (-webkit-backdrop-filter: blur(2px))) {
  .app-header--scrolled {
    /* Dot openings reveal the softened page only after scrolling. */
    background-color: transparent;
    background-image: radial-gradient(circle, hsl(var(--card) / 0.25) 0.45px, hsl(var(--card)) 0.8px);
    background-size: 3px 3px;
    -webkit-backdrop-filter: blur(2px) saturate(70%);
    backdrop-filter: blur(2px) saturate(70%);
  }

  .mobile-nav--over-content {
    /* Page colors show through the dot openings while content is underneath. */
    background-color: transparent;
    background-image: radial-gradient(circle, hsl(var(--card) / 0.28) 0.45px, hsl(var(--card) / 0.98) 0.8px);
    background-size: 3px 3px;
    -webkit-backdrop-filter: blur(2px) saturate(120%);
    backdrop-filter: blur(2px) saturate(120%);
  }
}

@media (prefers-reduced-transparency: reduce) {
  .app-header--scrolled,
  .mobile-nav {
    background: hsl(var(--card));
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mobile-nav-item,
  .mobile-nav-selection {
    transition: none;
  }

  .mobile-nav-item:active {
    transform: none;
  }
}

@media (forced-colors: active) {
  .app-header,
  .mobile-nav {
    background: Canvas;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  .mobile-nav-selection {
    visibility: hidden;
  }

  .mobile-nav-item.mobile-nav-item--active {
    background: Canvas;
    color: Highlight;
    outline: 1px solid Highlight;
    outline-offset: -1px;
  }
}
</style>

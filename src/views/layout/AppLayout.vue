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
  ClipboardCheck,
  Landmark,
  Truck,
  Database,
  Users,
  Headphones,
  MoreHorizontal,
  ArrowLeft,
  Settings,
  UserCog,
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
  if (['customer', 'fin_customer', 'checker'].includes(appUser.value?.role ?? '') || isAdmin.value) {
    items.push({ name: t('nav.catalog'), to: '/catalog', icon: Package })
    items.push({ name: t('nav.orders'), to: '/orders', icon: FileText })
  }
  if (isAdmin.value) {
    items.push({ name: t('nav.allProducts'), to: '/admin/products', icon: Database })
    items.push({ name: t('nav.assign'), to: '/admin/assign', icon: Filter })
    items.push({ name: t('nav.accounts'), to: '/admin/accounts', icon: Users })
    items.push({ name: t('staff.title'), to: '/admin/staff', icon: UserCog })
  }
  if (appUser.value?.role === 'checker' || isAdmin.value) {
    items.push({ name: t('nav.audit'), to: '/audit', icon: ClipboardCheck })
  }
  if (appUser.value?.role === 'finance' || isAdmin.value) {
    items.push({ name: t('nav.finance'), to: '/finance', icon: Landmark })
  }
  if (appUser.value?.role === 'warehouse' || isAdmin.value) {
    items.push({ name: t('nav.fulfillment'), to: '/warehouse', icon: Truck })
  }
  if (['finance', 'warehouse'].includes(appUser.value?.role ?? '')) {
    items.push({ name: t('nav.orders'), to: '/orders', icon: FileText })
  }
  // Phase 7: 统一聊天中心 (unified). 客户一对一 / 后台一对多.
  const role = appUser.value?.role
  if (
    role &&
    (role === 'admin' ||
      role === 'checker' ||
      role === 'finance' ||
      role === 'warehouse' ||
      role === 'customer' ||
      role === 'fin_customer')
  ) {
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
  checker: ['/audit', '/chat'],
  finance: ['/finance', '/chat'],
  warehouse: ['/warehouse', '/chat'],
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
const roleLabel = computed(() =>
  ['customer', 'fin_customer'].includes(appUser.value?.role ?? '')
    ? t('nav.customerRole')
    : appUser.value
      ? t(`staff.role.${appUser.value.role}`)
      : '',
)
const moreOpen = ref(false)
const customerReadError = ref<string | null>(null)
const refreshCustomers = async () => {
  if (document.hidden || route.path === '/admin/accounts') return
  try {
    await readCustomerDirectory()
    customerReadError.value = null
  } catch (cause) {
    customerReadError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  }
}
let customerTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void refreshCustomers()
  customerTimer = setInterval(() => void refreshCustomers(), 30_000)
  window.addEventListener('focus', refreshCustomers)
})
onBeforeUnmount(() => {
  clearInterval(customerTimer)
  window.removeEventListener('focus', refreshCustomers)
})

const isActive = (to: string) => route.path === to || route.path.startsWith(to + '/')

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
const pageTitle = computed(() => (route.meta.title ? t(route.meta.title) : 'Ceramic B2B'))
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
      class="hidden md:sticky top-0 md:flex w-64 shrink-0 border-r border-border/70 bg-card flex-col h-dvh self-start"
    >
      <div class="flex h-20 shrink-0 items-center gap-3 px-5">
        <div
          class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/15"
        >
          <Factory class="h-5 w-5" />
        </div>
        <div>
          <span class="block text-base font-semibold tracking-tight">Ceramic B2B</span>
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
            class="mb-1 flex items-center gap-3 rounded-lg border px-3 py-2.5 text-[13px] font-medium transition-[background-color,color,border-color] duration-150"
            :class="
              isActive(item.to)
                ? 'border-primary/10 bg-primary/10 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            "
          >
            <component :is="item.icon" class="h-[18px] w-[18px] shrink-0" :stroke-width="isActive(item.to) ? 2 : 1.7" />
            <span>{{ item.name }}</span>
            <span v-if="isActive(item.to)" class="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />
          </RouterLink>
        </div>
      </nav>
      <div class="mx-3 mb-3 flex items-center gap-3 rounded-xl border border-border/70 bg-muted/35 p-3">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {{ (appUser?.full_name || account?.account_name || 'C').slice(0, 1).toUpperCase() }}
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs font-semibold">
            {{ appUser?.full_name || account?.account_name || 'Ceramic B2B' }}
          </p>
          <p class="mt-0.5 truncate text-[11px] text-muted-foreground">{{ roleLabel }}</p>
        </div>
      </div>
    </aside>

    <div class="flex-1 flex flex-col min-w-0">
      <header
        class="app-header sticky top-0 z-40 min-h-16 shrink-0 border-b border-border/70 flex items-center justify-between gap-2 px-3 md:px-7"
      >
        <div class="flex items-center gap-2 min-w-0">
          <button
            v-if="showBack"
            type="button"
            class="-ml-1 mr-1 h-8 w-8 rounded-md flex items-center justify-center hover:bg-muted transition shrink-0"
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
          <span class="text-sm font-medium truncate">{{ pageTitle }}</span>
          <Badge variant="secondary" class="hidden sm:inline-flex text-[10px]">{{ roleLabel }}</Badge>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <NotificationBell v-if="appUser" />
          <LocaleMenu />
          <div class="hidden items-center gap-1 sm:flex">
            <ThemeToggle />
          </div>
          <Button
            size="sm"
            variant="ghost"
            :title="t('nav.settings')"
            :aria-label="t('nav.settings')"
            @click="router.push('/settings')"
          >
            <Settings class="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            class="hidden h-9 w-9 sm:inline-flex"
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
          route.path === '/admin/accounts'
            ? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]'
            : 'pb-[calc(10rem+env(safe-area-inset-bottom))]'
        "
      >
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
      </main>

      <!-- 移动端底部 nav：精简 4 个 + "更多" -->
      <nav
        aria-label="Mobile navigation"
        class="md:hidden fixed bottom-0 inset-x-0 border-t border-border/70 bg-card/95 z-40 pb-[env(safe-area-inset-bottom)]"
      >
        <div
          class="grid items-center h-14"
          :style="{ gridTemplateColumns: `repeat(${primaryItems.length + 1}, minmax(0, 1fr))` }"
        >
          <RouterLink
            v-for="it in primaryItems"
            :key="it.to"
            :to="it.to"
            :aria-current="isActive(it.to) ? 'page' : undefined"
            class="flex flex-col items-center justify-center gap-0.5 h-full text-[11px]"
            :class="isActive(it.to) ? 'text-primary bg-primary/5' : 'text-muted-foreground hover:bg-muted/50'"
          >
            <component :is="it.icon" class="h-5 w-5" />
            <span class="truncate max-w-[5rem]">{{ it.name }}</span>
          </RouterLink>
          <!-- "更多" 按钮 -->
          <button
            class="flex flex-col items-center justify-center gap-0.5 h-full text-[11px]"
            :class="overflowItems.some((n) => isActive(n.to)) ? 'text-primary' : 'text-muted-foreground'"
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
            class="w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition text-left"
            :class="isActive(it.to) ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'"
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
        <div class="flex items-center justify-between gap-2 md:hidden">
          <ThemeToggle />
          <Button variant="ghost" @click="onLogout">
            <LogOut class="mr-2 h-4 w-4" />
            {{ t('common.logout') }}
          </Button>
        </div>
      </div>
    </Dialog>

    <!-- 全局聊天浮窗 (OrderDetailPage / 其他页面右下角悬浮) -->
    <ChatWindow
      v-if="appUser"
      fab-size="sm"
      :position="route.path === '/checkout' ? { bottom: 'calc(9rem + env(safe-area-inset-bottom))' } : undefined"
    />
  </div>
</template>

<style scoped>
.app-header {
  padding-top: env(safe-area-inset-top);
  background-color: hsl(var(--card));
}

@supports ((backdrop-filter: blur(2px)) or (-webkit-backdrop-filter: blur(2px))) {
  .app-header {
    /* The dot openings reveal the softened page behind the sticky header. */
    background-color: transparent;
    background-image: radial-gradient(circle, transparent 0.85px, hsl(var(--card)) 1.15px);
    background-size: 4px 4px;
    -webkit-backdrop-filter: blur(2px) saturate(70%);
    backdrop-filter: blur(2px) saturate(70%);
  }
}

@media (prefers-reduced-transparency: reduce), (forced-colors: active) {
  .app-header {
    background-color: hsl(var(--card));
    background-image: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
</style>

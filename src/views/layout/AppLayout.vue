<!--
  src/views/layout/AppLayout.vue
  按角色显示导航；移动端底部精简为 4 个主项，工作台直达
-->
<script setup lang="ts">
import { providePageRefresh } from '@/composables/usePageRefresh'
import { brandIcon } from '@/composables/useSeason'
import TilePullRefresh from '@/components/ui/TilePullRefresh.vue'
import QuickSearch from './QuickSearch.vue'
import { provideFields } from './quick'
import { isIOS, refAutoReset, useLocalStorage } from '@vueuse/core'
provideFields()
import { provideSales } from '@/views/trade/access'
import { ShoppingBag, Store, ChevronDown } from 'lucide-vue-next'
const salesEnabled = provideSales()
import { allows, accessible } from '@/lib/staffPermissions'
import { useUsageTracking } from '@/lib/accountUsage'
import { getMobileNav, mobileLabel } from '@/lib/mobileNav'
import { deskKey } from '@/lib/desk'
import { provide, computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { readCustomerDirectory } from '@/lib/customerDirectory'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import {
  LayoutDashboard,
  Armchair,
  LogOut,
  PanelLeft,
  Package,
  PackagePlus,
  Warehouse,
  Tags,
  Filter,
  FileText,
  Landmark,
  Database,
  Users,
  Headphones,
  ArrowLeft,
  Settings,
  Bell,
} from 'lucide-vue-next'

import { provideInventoryAccess } from '@/composables/useInventoryAccess'
import { motionAllowed } from '@/directives/change'
import RouteContent from '@/components/ui/RouteContent.vue'
import { usePageBack } from '@/composables/usePageBack'
import { useAuth } from '@/composables/useAuth'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'

import ThemeToggle from '@/components/ui/ThemeToggle.vue'
import LocaleMenu from '@/components/ui/LocaleMenu.vue'
import { provideMessaging } from '@/composables/chat/messaging'
import { pilotAccess } from '@/lib/pilotAccess'
import { catalogContext, showroomChatDock } from '@/composables/chat/catalogContext'
import ChatWindow from '@/components/chat/ChatWindow.vue'
import AssistantHost from '@/components/chat/AssistantHost.vue'
import PushWelcome from '@/components/chat/PushWelcome.vue'
import LaunchNotice from '@/components/chat/LaunchNotice.vue'
import NotificationBell from '@/components/chat/NotificationBell.vue'

const { t } = useI18n()
const inventoryAccess = provideInventoryAccess()

const router = useRouter()
const route = useRoute()
const refreshTarget = ref<HTMLElement>()
const pull = providePageRefresh()
const chatModel = ref<{ owner: string; model: string; path: string } | null>(null)
provide(catalogContext, chatModel)
provide(showroomChatDock, ref<HTMLElement | null>(null))
const productDetail = computed(() => route.path === '/catalog' && !!(route.query.product || route.query.model))
const catalogPage = computed(() => route.path === '/catalog' && !productDetail.value)
const catalogScrolling = ref(false)
const cartRowHeight = ref(0)
// Only hold the raised dock when a tap on it would blur search before the click fires.
const holdDock = refAutoReset(false, 350)
function onDockPress(event: PointerEvent) {
  if (!isIOS || !catalogPage.value || !document.activeElement?.matches('.catalog-search input')) return
  if (event.target instanceof Element && event.target.closest('.cart-dock, .mobile-nav, .chat-fab, .cart-receipt'))
    holdDock.value = true
}
const { account, appUser, authUser, isAdmin, signOut } = useAuth()
const uiKey = computed(() => ['tp:ui3', appUser.value?.id, account.value?.id, account.value?.parent_id].join(':'))
const preferences = useLocalStorage<Record<string, { compact?: boolean; density?: string }>>('tp:ui3:preferences', {})
const compact = computed({
  get: () => preferences.value[uiKey.value]?.compact === true,
  set: (compact: boolean) => {
    preferences.value[uiKey.value] = { ...preferences.value[uiKey.value], compact }
  },
})
const density = computed({
  get: () => preferences.value[uiKey.value]?.density || 'normal',
  set: (density: string) => {
    preferences.value[uiKey.value] = { ...preferences.value[uiKey.value], density }
  },
})
useUsageTracking(() =>
  ['customer', 'fin_customer'].includes(appUser.value?.role ?? '') ? appUser.value?.id : undefined,
)
const { badge: chatUnread, owner: chatOwner } = provideMessaging(() =>
  allows(appUser.value, 'chat') && ['admin', 'customer', 'fin_customer'].includes(appUser.value?.role ?? '')
    ? appUser.value!.id
    : '',
)

const sidebarName = computed(() => {
  const name = account.value?.account_name?.trim()
  const profile = appUser.value?.full_name?.trim()
  const customer = ['customer', 'fin_customer'].includes(appUser.value?.role ?? '')
  return (customer ? name || profile : profile || name) || 'TilePort'
})

type NavItem = { name: string; to: string; icon: any }

const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = []
  if (appUser.value?.role === 'guest')
    return [
      { name: t('nav.allProducts'), to: '/guest/products', icon: Database },
      { name: t('nav.catalog'), to: '/catalog', icon: Package },
      { name: t('inventory.title'), to: '/inventory', icon: Warehouse },
    ].filter((item) => accessible(appUser.value!, item.to))
  if (appUser.value?.role === 'test_customer') return [{ name: t('nav.catalog'), to: '/catalog', icon: Package }]
  if (['customer', 'fin_customer'].includes(appUser.value?.role ?? '') || isAdmin.value) {
    items.push({ name: t('desk.title'), to: '/workspace', icon: LayoutDashboard })
    items.push({ name: t('nav.catalog'), to: '/catalog', icon: Package })
    items.push({ name: t('tradeBuy'), to: '/purchase', icon: ShoppingBag })
    if (salesEnabled.value) items.push({ name: t('tradeSell'), to: '/sales', icon: Store })
    items.push({ name: t('gallery.title'), to: '/showroom', icon: Armchair })
    if (!account.value?.parent_id || account.value.can_view_prices)
      items.push({ name: t('accountPricing.table'), to: '/prices', icon: Tags })
    if (inventoryAccess.value?.inventory || inventoryAccess.value?.reservations)
      items.push({ name: t('inventory.title'), to: '/inventory', icon: Warehouse })
    items.push({ name: t('share.daily'), to: '/receipts', icon: PackagePlus })
    items.push({ name: t('nav.orders'), to: '/orders', icon: FileText })
    if (!isAdmin.value && (!account.value?.parent_id || account.value.can_view_balance))
      items.push({ name: t('funds.title'), to: '/finance/balances', icon: Landmark })
  }
  if (isAdmin.value) {
    items.push({ name: t('nav.allProducts'), to: '/admin/products', icon: Database })
    items.push({ name: t('nav.assign'), to: '/admin/assign', icon: Filter })
    items.push({ name: t('nav.accounts'), to: '/admin/accounts', icon: Users })
    items.push({ name: t('nav.finance'), to: '/finance', icon: Landmark })
  }
  if (appUser.value) {
    items.push({
      name: t(isAdmin.value ? 'chat.workspace' : 'chat.nav'),
      to: '/chat',
      icon: Headphones,
    })
  }
  items.push({ name: t('notif.title'), to: '/notifications', icon: Bell })
  items.push({ name: t('nav.settings'), to: '/settings', icon: Settings })
  return items.filter((item) => appUser.value && accessible(appUser.value, item.to))
})

const customerTabs = ['/catalog', '/inventory', '/finance/balances']
const MOBILE_PRIMARY: Record<string, string[]> = {
  clerk: ['/catalog', '/orders', '/inventory'],
  guest: ['/guest/products', '/catalog', '/inventory'],
  admin: ['/admin/products', '/admin/accounts', '/chat'],
  customer: customerTabs,
  fin_customer: customerTabs,
}

const mobileDefaults = computed(() =>
  (
    MOBILE_PRIMARY[appUser.value?.is_clerk ? 'clerk' : (appUser.value?.role ?? 'customer')] ?? ['/catalog', '/orders']
  ).filter((path) => navItems.value.some((i) => i.to === path)),
)
const mobile = computed(() =>
  getMobileNav(
    appUser.value?.id ?? '',
    mobileDefaults.value,
    navItems.value.map((i) => i.to),
  ),
)
provide(deskKey, { items: navItems, name: sidebarName, unread: chatUnread, mobile, mobileDefaults })
const primaryItems = computed<NavItem[]>(() => {
  const priorities = mobile.value.paths
  const picked: NavItem[] = []
  for (const to of priorities) {
    const found = navItems.value.find((n) => n.to === to)
    if (found) picked.push(found)
  }
  const desk = navItems.value.find((n) => n.to === '/workspace')
  if (desk) picked.push(desk)
  return (isTestCustomer.value ? navItems.value : picked).map((item) => ({ ...item, name: mobileLabel(item, t) }))
})

const hasRowMenus = computed(
  () => route.path === '/admin/accounts' || route.name === 'settings.staff' || route.name === 'settings.testCustomers',
)

const folded = useLocalStorage<Record<string, string[]>>('tp:ui3:groups', {})
function isExpanded(key: string) {
  return !folded.value[uiKey.value]?.includes(key)
}
function toggleSection(key: string) {
  const list = folded.value[uiKey.value] || []
  folded.value[uiKey.value] = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]
}
const navigationGroups = computed(() => {
  const groups = [
    {
      key: 'workspace',
      title: t('nav.workspaceSection'),
      items: navItems.value.filter((item) => item.to === '/workspace'),
    },
    {
      key: 'supply',
      title: t('navSupply'),
      items: navItems.value.filter((item) =>
        ['/catalog', '/inventory', '/receipts', '/prices', '/showroom', '/guest/products'].includes(item.to),
      ),
    },
    {
      key: 'trade',
      title: t('navTrade'),
      items: navItems.value.filter((item) =>
        ['/purchase', '/sales', '/orders', '/finance', '/finance/balances'].includes(item.to),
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
  return groups.filter((group) => group.items.length)
})
watch(
  () => route.path,
  (path) => {
    const current = navigationGroups.value.find((group) => group.items.some((i) => i.to === path))
    if (current && !isExpanded(current.key)) toggleSection(current.key)
  },
  { immediate: true },
)
const isTestCustomer = computed(() => appUser.value?.role === 'test_customer')
const isGuest = computed(() => appUser.value?.role === 'guest')
const pilotUser = ref('')
watch(
  () => [appUser.value?.id, isTestCustomer.value] as const,
  async ([id, test], _, cleanup) => {
    let current = true
    cleanup(() => {
      current = false
    })
    pilotUser.value = ''
    if (!id || !test) return
    const state = await pilotAccess().catch(() => null)
    if (current && state?.allowed) pilotUser.value = id
  },
  { immediate: true },
)
const canChat = computed(
  () =>
    !!appUser.value &&
    allows(appUser.value, 'chat') &&
    !isGuest.value &&
    !isTestCustomer.value &&
    route.name !== 'chat',
)
const roleLabel = computed(() =>
  ['customer', 'fin_customer'].includes(appUser.value?.role ?? '')
    ? t(
        account.value && !account.value.parent_id && appUser.value?.role === 'customer'
          ? 'child.primary'
          : 'nav.customerRole',
      )
    : appUser.value
      ? t(
          `staff.role.${appUser.value.is_super_admin ? 'super_admin' : appUser.value.is_clerk ? 'clerk' : appUser.value.role}`,
        )
      : '',
)

const headerScrolled = ref(false)
const appHeader = ref<HTMLElement | null>(null)
const toolsCovered = ref(false)
const pageContent = ref<HTMLElement | null>(null)
// Animate content in place after navigation. KeepAlive, scroll anchors and fixed
// action bars must never acquire a new containing block.
const depth = (path: string, product: boolean) => (product || path === '/checkout' ? 2 : path.split('/').length - 1)
watch(
  [() => route.path, productDetail],
  ([path, detail], [oldPath, oldDetail], onCleanup) => {
    if (!motionAllowed() || document.hidden || path === '/chat') return
    const delta = Math.sign(depth(path, detail) - depth(oldPath, oldDetail))
    const animations: Animation[] = []
    const frame = requestAnimationFrame(() => {
      const page = pageContent.value
      if (!page || !page.animate) return
      const targets = page.querySelectorAll<HTMLElement>('[data-page-motion]')
      const nodes = targets.length ? targets : page.children
      for (const node of nodes) {
        if (
          !(node instanceof HTMLElement) ||
          !node.offsetWidth ||
          node.matches('dialog,.sticky,.fixed,.loading-placeholder') ||
          node.querySelector('.loading-placeholder')
        )
          continue
        const move = delta && node.hasAttribute('data-page-motion') && !node.querySelector('.sticky,.fixed,.cart-dock')
        // Keep the moving edge within the layout viewport, including 320px WebKit.
        const bounds = move ? node.getBoundingClientRect() : null
        const gutter = bounds ? (delta > 0 ? document.documentElement.clientWidth - bounds.right : bounds.left) : 0
        const distance = Math.max(0, Math.min(14, Math.floor(gutter)))
        const from = move ? { opacity: 0.55, translate: delta * distance + 'px 0' } : { opacity: 0.68 }
        animations.push(
          node.animate([from, { opacity: 1, ...(move ? { translate: '0 0' } : {}) }], {
            duration: move ? 225 : 175,
            easing: 'cubic-bezier(.2,.75,.26,1)',
          }),
        )
      }
    })
    onCleanup(() => {
      cancelAnimationFrame(frame)
      for (const a of animations) a.cancel()
    })
  },
  { flush: 'post' },
)
const mobileNav = ref<HTMLElement | null>(null)
const mobileNavOverContent = ref(false)

watch(
  [pageContent, mobileNav, appHeader, () => route.fullPath],
  ([content, toolbar, header], _, onCleanup) => {
    if (!content || !header) {
      mobileNavOverContent.value = false
      return
    }

    // The account directory scrolls inside the page. Its viewport stays fixed even
    // when the last row has moved clear of the navigation.
    const directory = content.querySelector('.accounts-workspace')
    const slidingChat = window.matchMedia('(max-width: 767px) and (prefers-reduced-motion: no-preference)')
    let scrollEnd: ReturnType<typeof setTimeout>
    const onScroll = () => {
      scheduleUpdate()
      if (!catalogPage.value || !slidingChat.matches) return
      catalogScrolling.value = true
      clearTimeout(scrollEnd)
      scrollEnd = setTimeout(() => (catalogScrolling.value = false), 550)
    }
    let frame = 0
    const update = () => {
      frame = 0
      const tools = content.querySelector<HTMLElement>('.catalog-tools')
      // Measure sections, never individual product cards.
      const siblings = tools?.parentElement?.children
      const sections: DOMRect[] = []
      let cart: DOMRect | undefined
      if (siblings) {
        for (const el of siblings) {
          if (el === tools || el.classList.contains('cart-receipt')) continue
          if (el.classList.contains('cart-dock')) cart = el.getBoundingClientRect()
          else sections.push(el.getBoundingClientRect())
        }
      } else {
        sections.push(content.getBoundingClientRect())
        if (catalogPage.value) cart = content.querySelector('.cart-dock')?.getBoundingClientRect()
      }
      cartRowHeight.value = cart?.height ?? 0
      const overlaps = (surface: DOMRect, behind: DOMRect) =>
        surface.height > 0 &&
        behind.height > 0 &&
        behind.top < surface.bottom &&
        behind.bottom > surface.top &&
        behind.left < surface.right &&
        behind.right > surface.left
      const top = header.getBoundingClientRect()
      const bar = tools?.getBoundingClientRect()
      headerScrolled.value = sections.some((rect) => overlaps(top, rect))
      toolsCovered.value = !!bar && sections.some((rect) => overlaps(bar, rect))
      const dock = toolbar?.getBoundingClientRect()
      mobileNavOverContent.value =
        !!dock?.height &&
        (directory
          ? overlaps(dock, directory.getBoundingClientRect())
          : sections.some((rect) => overlaps(dock, rect) || (cart && overlaps(cart, rect))))
    }
    const scheduleUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    const observer = new ResizeObserver(scheduleUpdate)
    observer.observe(content)
    observer.observe(header)
    if (toolbar) observer.observe(toolbar)
    if (directory) {
      observer.observe(directory)
      content.addEventListener('scroll', scheduleUpdate, { passive: true, capture: true })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    scheduleUpdate()

    onCleanup(() => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      content.removeEventListener('scroll', scheduleUpdate, true)
      window.removeEventListener('scroll', onScroll)
      clearTimeout(scrollEnd)
      catalogScrolling.value = false
      window.removeEventListener('resize', scheduleUpdate)
    })
  },
  { flush: 'post' },
)

const customerReadError = ref<string | null>(null)
const refreshCustomers = async () => {
  if (
    !authUser.value ||
    !allows(appUser.value, 'accounts') ||
    isGuest.value ||
    isTestCustomer.value ||
    document.hidden ||
    route.path === '/admin/accounts'
  )
    return
  try {
    await readCustomerDirectory(false, false, true)
    customerReadError.value = null
  } catch (cause) {
    customerReadError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  }
}
let customerTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void refreshCustomers()
  customerTimer = setInterval(() => void refreshCustomers(), 120_000)
  window.addEventListener('focus', refreshCustomers)
})
onBeforeUnmount(() => {
  clearInterval(customerTimer)
  window.removeEventListener('focus', refreshCustomers)
})

const isActive = (to: string) => route.path === to || route.path.startsWith(to + '/')
const activeMobileIndex = computed(() => primaryItems.value.findIndex((item) => isActive(item.to)))
const onLogout = async () => {
  await signOut()
  await router.replace('/login')
}

// Route metadata defines the parent even for pages absent from the main nav.
const parentNavTo = computed(() => route.meta.parent)
const showBack = computed(() => Boolean(parentNavTo.value))
const pageTitle = computed(() => {
  if (route.name === 'chat' && !isAdmin.value) return t('chat.nav')
  return route.meta.title ? t(route.meta.title) : 'TilePort'
})
const parentTitle = computed(() => {
  if (!parentNavTo.value) return ''
  const title = router.resolve(parentNavTo.value).meta.title
  return title ? t(title) : ''
})
const onBack = usePageBack()
</script>

<template>
  <div
    :data-density="density"
    class="studio min-h-dvh flex flex-col md:flex-row"
    :class="{
      'product-detail': productDetail,
      'catalog-page': catalogPage,
      'catalog-chat': catalogPage && (canChat || (pilotUser && pilotUser === appUser?.id)),
      'catalog-scrolling': catalogScrolling,
      'catalog-ios': catalogPage && isIOS,
      'hold-dock': holdDock,
      'chat-by-rows': canChat && hasRowMenus,
    }"
    :style="catalogPage && cartRowHeight ? { '--cart-row-height': cartRowHeight + 'px' } : undefined"
    @pointerdown.capture="onDockPress"
  >
    <!-- Desktop navigation uses the same role-aware destinations as mobile. -->
    <aside
      :class="{ compact }"
      class="app-sidebar glass hidden md:sticky top-0 md:flex w-64 shrink-0 border-r border-border/60 flex-col h-dvh self-start"
    >
      <div class="port-brand flex h-16 shrink-0 items-center justify-between px-4">
        <span class="rail-label inline-flex items-center gap-2.5 text-xl font-bold">
          <img :src="brandIcon" width="36" height="36" alt="" />
          <span class="inline-flex">
            Tile
            <span class="wordmark">Port</span>
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon"
          :aria-label="t('nav.sidebar')"
          :title="t('nav.sidebar')"
          :aria-expanded="!compact"
          @click="compact = !compact"
        >
          <PanelLeft class="w-5 h-5" />
        </Button>
      </div>
      <nav class="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        <div v-for="group in navigationGroups" :key="group.key" class="mt-2 first:mt-1">
          <button
            v-if="group.key !== 'workspace' && !compact"
            class="flex items-center w-full justify-between text-xs text-muted-foreground px-3 py-1.5 hover:text-primary"
            :aria-expanded="isExpanded(group.key)"
            @click="toggleSection(group.key)"
          >
            {{ group.title }}
            <ChevronDown class="size-3 shrink-0" :class="{ '-rotate-90': !isExpanded(group.key) }" />
          </button>
          <div v-show="compact || isExpanded(group.key)">
            <RouterLink
              v-for="item in group.items"
              :key="item.to"
              :to="item.to"
              :title="item.name"
              :aria-label="item.name"
              :aria-current="isActive(item.to) ? 'page' : undefined"
              class="mb-0.5 flex items-center gap-3 rounded-lg border px-3 py-2.5 text-[13px] font-medium transition-[background-color,color,border-color] duration-150"
              :class="
                isActive(item.to)
                  ? 'border-transparent bg-primary/10 text-primary'
                  : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              "
            >
              <component
                :is="item.icon"
                class="h-[18px] w-[18px] shrink-0"
                :stroke-width="isActive(item.to) ? 2 : 1.7"
              />
              <span class="rail-label">{{ item.name }}</span>
              <span
                v-if="item.to === '/chat' && chatUnread"
                class="ml-auto rounded-full bg-red-600 px-1.5 text-xs text-white"
              >
                {{ chatUnread }}
              </span>
            </RouterLink>
          </div>
        </div>
      </nav>
      <div :title="sidebarName" class="rail-account mx-3 mb-3 shrink-0 rounded-xl border border-border/50 bg-card/70">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {{ sidebarName.slice(0, 1).toUpperCase() }}
        </div>
        <div class="rail-label min-w-0">
          <p class="truncate text-xs font-semibold">
            {{ sidebarName }}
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

    <div
      class="workspace flex-1 flex flex-col min-w-0"
      :class="{
        'tools-covered': toolsCovered,
        'nav-over-content': mobileNavOverContent,
        'gallery-page': route.name === 'showroom',
        'chat-page': route.path === '/chat',
        'stock-page': route.name === 'inventory',
        'accounts-page': route.path === '/admin/accounts',
        'posted-page': route.name === 'orders' && ['sales', 'returns', 'posted'].includes(String(route.query.tab)),
        'bounded-page':
          route.path === '/admin/accounts' ||
          ['inventory', 'notifications', 'orders', 'prices', 'balances', 'finance'].includes(String(route.name)),
      }"
    >
      <header
        ref="appHeader"
        :class="{ 'app-header--scrolled': headerScrolled }"
        class="app-header glass sticky top-0 z-40 min-h-16 shrink-0 border-b border-border/70 flex items-center justify-between gap-2 px-3 md:px-7"
      >
        <div class="flex items-center gap-2 min-w-0 max-lg:mr-auto">
          <button
            v-if="showBack && !isGuest"
            type="button"
            class="header-action -ml-1 sm:mr-1 max-sm:-mr-2"
            :aria-label="t('common.back')"
            @click="onBack"
          >
            <ArrowLeft />
          </button>
          <nav
            v-if="parentNavTo"
            :aria-label="t('nav.breadcrumb')"
            class="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2"
          >
            <RouterLink
              :to="parentNavTo"
              :title="parentTitle"
              class="truncate text-xs text-muted-foreground hover:text-foreground hover:underline sm:max-w-[45%] sm:text-sm"
            >
              {{ parentTitle }}
            </RouterLink>
            <span aria-hidden="true" class="hidden text-muted-foreground/60 sm:inline">/</span>
            <span
              aria-current="page"
              :title="pageTitle"
              class="line-clamp-2 text-sm font-semibold leading-4 tracking-tight sm:block sm:truncate sm:text-[15px] sm:leading-normal"
            >
              {{ pageTitle }}
            </span>
          </nav>
          <template v-else>
            <img
              :src="brandIcon"
              alt="TilePort"
              class="port-mark size-7 shrink-0 min-[390px]:size-8 md:hidden"
              :class="{ 'max-[359px]:hidden': route.path === '/workspace' }"
            />
            <span
              class="font-semibold tracking-tight"
              :class="
                route.path === '/workspace'
                  ? 'workspace-title text-[15px] leading-4 max-[379px]:text-[14px]'
                  : 'text-[15px] truncate'
              "
            >
              {{ pageTitle }}
            </span>
          </template>
          <Badge
            v-if="isTestCustomer || isGuest"
            variant="secondary"
            :class="
              route.meta.title === 'nav.allProducts'
                ? 'hidden min-[380px]:inline-flex shrink-0 text-[10px]'
                : parentNavTo
                  ? 'hidden sm:inline-flex shrink-0 text-[10px]'
                  : 'hidden min-[390px]:inline-flex shrink-0 text-[10px]'
            "
          >
            {{ roleLabel }}
          </Badge>
        </div>
        <QuickSearch :items="navItems" :density="density" :test-user="isTestCustomer" @density="density = $event" />
        <div class="flex shrink-0 items-center md:gap-1">
          <NotificationBell v-if="appUser && allows(appUser, 'notifications') && !isGuest && !isTestCustomer" />
          <LaunchNotice v-else-if="appUser" :key="appUser.id" />
          <LocaleMenu v-if="!isGuest" />
          <ThemeToggle v-if="!isGuest" />
          <div
            id="page-chat-slot"
            class="empty:hidden"
            :class="{ 'md:-mr-4': route.name === 'showroom' || route.name === 'orders' }"
          />
        </div>
      </header>

      <main
        ref="refreshTarget"
        class="flex-1 min-w-0 p-3 sm:p-4 md:p-4 md:pb-8 max-w-[144rem] mx-auto w-full"
        :class="
          productDetail || route.path === '/checkout'
            ? 'max-md:!pb-[calc(0.75rem+env(safe-area-inset-bottom))]'
            : 'max-md:!pb-[var(--nav-clearance)]'
        "
      >
        <TilePullRefresh
          v-if="pull"
          :key="route.fullPath"
          :target="refreshTarget"
          :context="pull.context"
          :busy="pull.busy"
          :refresh="pull.refresh"
        />
        <div ref="pageContent" class="flow-root" :class="{ 'fill-page': productDetail || route.path === '/chat' }">
          <RouteContent />
          <Button
            v-if="route.name === 'settings' || isGuest || isTestCustomer"
            variant="ghost"
            class="mx-auto mt-4 flex min-h-11 text-muted-foreground md:hidden"
            @click="onLogout"
          >
            <LogOut class="size-4" />
            {{ t('common.logout') }}
          </Button>
          <p v-if="customerReadError && route.path !== '/admin/accounts'" role="alert" class="form-error mt-4">
            {{ customerReadError }}
          </p>
        </div>
      </main>

      <!-- 移动端底部 nav：精简 4 个 + 工作台 -->
      <nav
        v-if="!productDetail && route.path !== '/checkout' && route.name !== 'showroom'"
        ref="mobileNav"
        :aria-label="t('interfaceText.mobileNav')"
        class="mobile-nav md:hidden fixed inset-x-0 mx-auto z-40"
        :class="{ 'mobile-nav--labels': mobile.showLabels }"
        :style="{ '--tab-count': primaryItems.length, '--tab-index': Math.max(0, activeMobileIndex) }"
      >
        <div class="mobile-nav-tabs relative grid items-center h-[var(--nav-height)] px-1">
          <div class="pointer-events-none absolute inset-x-1 inset-y-0 flex items-center" aria-hidden="true">
            <div class="mobile-nav-selection" :class="{ 'opacity-0': activeMobileIndex < 0 }" />
          </div>
          <RouterLink
            v-for="it in primaryItems"
            :key="it.to"
            :to="it.to"
            :aria-label="it.name"
            :aria-description="it.to === '/chat' && chatUnread ? t('chat.unreadCount', { n: chatUnread }) : undefined"
            :title="it.name"
            :aria-current="isActive(it.to) ? 'page' : undefined"
            class="mobile-nav-item relative flex flex-col items-center justify-center gap-0 h-11 min-w-0 rounded-full text-[11px]"
            :class="isActive(it.to) ? 'mobile-nav-item--active text-primary' : 'text-muted-foreground'"
          >
            <component :is="it.icon" :class="mobile.showLabels ? 'size-5' : 'size-[22px]'" aria-hidden="true" />
            <span
              v-if="it.to === '/chat' && chatUnread"
              class="absolute top-0 left-1/2 rounded-full bg-red-600 px-1.5 text-[10px] text-white"
            >
              {{ chatUnread }}
            </span>
            <span v-if="mobile.showLabels" class="max-w-full truncate">{{ it.name }}</span>
          </RouterLink>
        </div>
      </nav>
    </div>

    <!-- 全局聊天浮窗 (OrderDetailPage / 其他页面右下角悬浮) -->
    <PushWelcome
      v-if="appUser && allows(appUser, 'notifications') && ['customer', 'fin_customer', 'admin'].includes(appUser.role)"
      :key="'push-' + appUser.id"
      :owner="appUser.id"
    />
    <ChatWindow v-if="route.name !== 'chat' && pilotUser && pilotUser === appUser?.id" :key="pilotUser" pilot />
    <AssistantHost
      v-if="chatOwner && appUser"
      :key="
        JSON.stringify([
          chatOwner,
          appUser.account_id,
          appUser.role,
          appUser.is_clerk,
          appUser.is_super_admin,
          appUser.staff_permissions,
        ])
      "
    />
    <ChatWindow
      v-if="appUser && canChat"
      :key="appUser.id"
      fab-size="sm"
      :position="
        productDetail
          ? { bottom: 'var(--product-chat-bottom)' }
          : route.path === '/catalog'
            ? { bottom: 'var(--chat-bottom, calc(9rem + env(safe-area-inset-bottom)))' }
            : undefined
      "
    />
  </div>
</template>

<style scoped>
:global(:root) {
  --product-chat-bottom: calc(8.5rem + env(safe-area-inset-bottom));
}

@media (min-width: 768px) {
  :global(:root) {
    --product-chat-bottom: 1.5rem;
  }
  .product-detail .workspace {
    --gutter: clamp(3rem, 3.65vw, 6rem);
  }
}
.product-detail :deep(.chat-fab) {
  width: 2.75rem;
}
.product-detail :deep(.chat-fab:not(:hover, :focus-visible)) {
  opacity: 0.72;
}

.app-header {
  padding-top: env(safe-area-inset-top);
  margin: 0;
  top: 0;
  min-height: calc(52px + env(safe-area-inset-top));
  border-radius: 0;
  padding-inline: 10px;
  gap: 0;
}
@media (min-width: 768px) {
  .app-header {
    min-height: 56px;
    padding-inline: var(--gutter);
    gap: 12px;
  }
}
.app-sidebar {
  --rail-motion: 280ms cubic-bezier(0.2, 0.8, 0.25, 1);
  transition: width var(--rail-motion);
  overflow: clip;
}
.app-sidebar > div:first-child {
  padding-inline: 14px;
  gap: 4px;
}
.app-sidebar > div:first-child button {
  flex: none;
}
.app-sidebar nav {
  overflow-x: hidden;
}
.app-sidebar nav button {
  border-radius: 8px;
  font-weight: 500;
}
.app-sidebar nav button:hover {
  background: hsl(var(--muted) / 0.65);
}
.app-sidebar nav :is(a, button):focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: -2px;
}
@media (prefers-reduced-motion: no-preference) {
  .app-sidebar nav button svg {
    transition: transform 180ms ease;
  }
  .app-sidebar nav a svg {
    transition: scale 160ms ease;
  }
  .app-sidebar nav a:hover svg {
    scale: 1.08;
  }
}
.app-sidebar nav a {
  position: relative;
  min-height: 38px;
  height: auto;
  padding-block: 7px;
  overflow: hidden;
}
.rail-label {
  white-space: nowrap;
  overflow: hidden;
  transition: opacity 110ms 120ms;
}
.compact .rail-label {
  opacity: 0;
  transition-delay: 0ms;
}
.rail-account {
  position: relative;
  height: 62px;
  transition: height var(--rail-motion);
}
.rail-account > div:first-child {
  position: absolute;
  left: 12px;
  top: 12px;
  transition:
    left var(--rail-motion),
    top var(--rail-motion);
}
.rail-account .rail-label {
  position: absolute;
  inset: 12px 54px auto 58px;
}
.rail-account > button {
  position: absolute;
  bottom: 12px;
  right: 12px;
  transition:
    right var(--rail-motion),
    bottom var(--rail-motion),
    background-color 0.15s;
}
.compact .rail-account {
  height: 94px;
}
.compact .rail-account > div:first-child {
  left: calc(0.425rem - 2px);
  top: 6px;
}
.compact .rail-account > button {
  right: calc(0.425rem - 2px);
  bottom: 6px;
}
@media (prefers-reduced-motion: reduce) {
  .app-sidebar {
    --rail-motion: 0s;
  }
  .rail-label {
    transition: none;
  }
}

.workspace.gallery-page {
  height: 100dvh;
  min-height: 0;
}
.gallery-page > main,
.gallery-page > main > .flow-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.gallery-page > main {
  padding-bottom: 0;
}
@media (max-width: 767px) {
  .gallery-page > .app-header {
    display: none;
  }
  .workspace.gallery-page > main {
    padding: 0 !important;
  }
}
.app-sidebar.compact {
  width: 72px;
}
.app-sidebar {
  top: 0;
  margin: 0;
  height: 100dvh;
  border-radius: 0;
  width: clamp(216px, 17vw, 232px);
  background: hsl(var(--card));
  box-shadow: none;
}

@media (max-width: 767px) {
  .studio {
    --nav-bottom: max(2px, calc(var(--safe-bottom) * 0.75));
    --nav-height: 46px;
    /* Two border pixels and a six-pixel gap above the navigation. */
    --nav-clearance: calc(var(--nav-height) + var(--nav-bottom) + 8px);
    --chat-bottom: calc(var(--nav-clearance) + 0.875rem);
  }
  .studio:has(.cart-dock) {
    --chat-bottom: calc(var(--nav-clearance) + var(--cart-row-height, 56px) + 20px);
  }
  .studio :deep(.chat-fab.fixed) {
    bottom: var(--chat-bottom);
  }
  /* Keep the same text column while the chat opens and closes. */
  .catalog-chat {
    --catalog-chat-inset: calc(3rem + 6px);
  }
  /* Only the painted tab slides. Keep the 48px target and unread badge in the viewport. */
  .catalog-page :deep(.chat-fab.fixed) {
    background: transparent;
    color: hsl(var(--primary));
    box-shadow: none;
  }
  .catalog-page :deep(.chat-fab.fixed)::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: hsl(var(--accent));
    border: 1px solid hsl(var(--primary) / 0.22);
    border-right: 0;
    box-shadow: 0 2px 10px rgb(10 50 40 / 0.12);
  }
  .catalog-page :deep(.chat-fab.fixed > svg) {
    width: 22px;
    height: 22px;
  }
  @media (prefers-reduced-motion: no-preference) {
    .catalog-page :deep(.chat-fab.fixed)::before,
    .catalog-page :deep(.chat-fab.fixed > svg) {
      transition: transform 180ms ease-out;
    }
    .catalog-scrolling :deep(.chat-fab.fixed:not(:focus-visible, :active))::before {
      transform: translateX(12px);
    }
    .catalog-scrolling :deep(.chat-fab.fixed:not(:focus-visible, :active) > svg) {
      transform: translateX(6px);
    }
  }
  /* In iOS search the accessory strip can cover the home indicator and the tab icons. */
  .catalog-ios:has(.catalog-search input:focus),
  .catalog-ios.hold-dock {
    --nav-bottom: max(3.75rem, var(--safe-bottom));
  }
  .chat-by-rows :deep(main :is([data-row-menu], .mobile-more)) {
    margin-inline-end: 2rem;
  }
  .workspace {
    --dock-width: min(30rem, calc(100% - 2 * var(--gutter)));
  }
  .catalog-page .workspace::after {
    content: '';
    position: fixed;
    z-index: 29;
    pointer-events: none;
    inset: auto 0 0;
    height: calc(var(--nav-bottom) + 12px);
    background: linear-gradient(transparent, hsl(var(--background)) 12px);
  }
  .accounts-page :deep(.accounts-admin-page) {
    margin-bottom: calc(-1 * var(--nav-clearance));
    padding-bottom: calc(var(--nav-clearance) + 0.5rem);
    scroll-padding-bottom: var(--nav-clearance);
  }
  .workspace:has(.desk.is-editing) > .mobile-nav {
    display: none;
  }
  .workspace:has(.desk.is-editing) {
    --nav-clearance: calc(0.75rem + env(safe-area-inset-bottom));
  }
  /* With a cart, one glass layer behind both rows avoids double blurring. */
  .workspace:has(.cart-dock) > .mobile-nav {
    border-color: transparent;
    border-radius: 0 0 1.375rem 1.375rem;
    background: transparent;
    box-shadow: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .workspace:has(.cart-dock) > .mobile-nav::after {
    content: '';
    position: absolute;
    inset: -5px 0.875rem auto;
    height: 1px;
    pointer-events: none;
    background: hsl(var(--foreground) / 0.08);
  }
  .workspace > main:has(> .fill-page),
  .fill-page {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
  }
  .workspace.chat-page {
    flex: none;
    height: 100dvh;
  }
  .chat-page > main,
  .chat-page .fill-page {
    flex: 1 1 0;
    min-height: 0;
  }
}

.mobile-nav {
  max-width: var(--dock-width);
  bottom: var(--nav-bottom);
  border: 1px solid hsl(var(--border) / 0.7);
  border-radius: 1.5rem;
  background: var(--dock-surface, hsl(var(--card)));
  -webkit-backdrop-filter: var(--dock-blur, none);
  backdrop-filter: var(--dock-blur, none);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-float);
}

.mobile-nav-tabs {
  --tab-gap: 0.125rem;
  margin-inline: auto;
  max-width: calc(0.5rem + var(--tab-count) * 7.5rem);
  gap: var(--tab-gap);
  grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
}
@media (max-width: 359px) {
  .mobile-nav--labels .mobile-nav-item {
    font-size: 10px;
  }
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
  height: 2.5rem;
  border-radius: 999px;
  width: calc((100% + var(--tab-gap)) / var(--tab-count) - var(--tab-gap));
  transform: translateX(calc(var(--tab-index) * (100% + var(--tab-gap))));
  transition:
    transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 150ms ease;
  background: hsl(var(--primary) / 0.1);
  box-shadow: inset 0 1px 0 var(--glass-highlight);
}
.mobile-nav--labels .mobile-nav-selection {
  height: 2.75rem;
  border-radius: 1.25rem;
}

.workspace {
  --gutter: clamp(0.75rem, 3.75vw, 1rem);
}
@media (min-width: 768px) {
  .workspace.bounded-page {
    height: 100dvh;
  }
  .bounded-page > main,
  .bounded-page > main > .flow-root {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .bounded-page > main {
    padding-bottom: 0;
  }
  .workspace {
    --gutter: clamp(16px, 1.4vw, 24px);
  }
}
.workspace > main {
  padding-inline: var(--gutter);
}
.workspace > .app-header {
  margin-inline: 0;
  box-shadow: none;
}

@supports ((backdrop-filter: blur(2px)) or (-webkit-backdrop-filter: blur(2px))) {
  .workspace {
    /* Keep the dots visible even when the blurred content matches the card. */
    --glass-dots: radial-gradient(
      circle,
      hsl(var(--foreground) / 0.085) 0.2px,
      hsl(var(--card) / 0.24) 0.52px,
      hsl(var(--card) / 0.79) 0.97px
    );
  }
  .app-header.glass.app-header--scrolled,
  .workspace.tools-covered :deep(.catalog-tools.glass) {
    background:
      radial-gradient(ellipse 45% 160% at 22% -25%, hsl(var(--card) / 0.64), transparent),
      radial-gradient(ellipse 32% 140% at 86% 115%, hsl(var(--card) / 0.48), transparent), var(--glass-dots);
    background-size:
      auto,
      auto,
      3px 3px;
    -webkit-backdrop-filter: blur(24px) saturate(140%);
    backdrop-filter: blur(24px) saturate(140%);
  }
  .workspace.nav-over-content {
    --dock-surface: var(--glass-dots) 0 0 / 3px 3px hsl(var(--card) / 0.14);
    --dock-blur: blur(18px) saturate(145%);
  }
  @media (max-width: 767px) {
    .catalog-page .workspace {
      --dock-blur: blur(23px) saturate(135%);
      --dock-surface: var(--glass-dots) 0 0 / 3px 3px hsl(var(--card) / 0.2);
      --dock-veil: 0.92;
      --dock-shadow: 0 6px 22px -10px rgb(12 42 36 / 0.16), 0 1px 4px rgb(12 42 36 / 0.04);
    }
    .catalog-page .nav-over-content {
      --dock-veil: 0;
    }
    .catalog-page .workspace:has(.cart-dock) {
      /* Protect totals from high-contrast thumbnails, leaving the icons more translucent. */
      --dock-surface:
        linear-gradient(
          hsl(var(--card) / 0.44) calc(100% - var(--nav-height) - 12px),
          hsl(var(--card) / 0.2) calc(100% - var(--nav-height) + 6px)
        ),
        var(--glass-dots) 0 0 / 3px 3px;
    }
    .catalog-page .workspace:not(:has(.cart-dock)) > .mobile-nav {
      box-shadow: var(--dock-shadow);
    }
    .catalog-page .workspace:not(:has(.cart-dock)) > .mobile-nav::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      background: hsl(var(--card));
      opacity: var(--dock-veil);
      transition: opacity 180ms ease;
    }
  }
}

@media (prefers-reduced-transparency: reduce), (forced-colors: active) {
  .workspace.nav-over-content,
  .catalog-page .workspace,
  .catalog-page .workspace:has(.cart-dock) {
    --dock-surface: hsl(var(--card));
    --dock-blur: none;
    --dock-veil: 0;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .app-header.glass.app-header--scrolled,
  .workspace.tools-covered :deep(.catalog-tools.glass) {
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

.workspace:is(.accounts-page, .posted-page) {
  height: 100dvh;
}
:is(.accounts-page, .posted-page) > main,
:is(.accounts-page, .posted-page) > main > .flow-root {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
}
@media (min-width: 768px) {
  .workspace:is(.accounts-page, .posted-page) > main {
    padding-bottom: var(--ui-gap, 12px);
  }
}
</style>

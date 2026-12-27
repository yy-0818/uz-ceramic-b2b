import { loginHome } from '@/lib/loginHome'
import { accessible, permittedHome } from '@/lib/staffPermissions'
/**
 * 路由配置 —— Phase 3
 */
import { START_LOCATION, createRouter, createWebHistory, type RouteRecordRaw, type RouterHistory } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { ensureAuth, getAuthState, signingOut } from '@/composables/useAuth'
import { homeByRole } from './navigation'
import type { UserRole } from '@/types/database'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    roles?: UserRole[]
    requiresSuperAdmin?: boolean
    title?: string
    parent?: string
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/offer',
    name: 'tradeView',
    meta: { public: true },
    component: () => import('@/views/trade/PublicOffer.vue'),
  },
  {
    path: '/showroom/view',
    name: 'sharedShowroom',
    component: () => import('@/views/SharedShowroomPage.vue'),
    meta: { public: true },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/auth/LoginPage.vue'),
    meta: { public: true },
  },
  {
    path: '/customer-invite',
    name: 'customerInvite',
    component: () => import('@/views/CustomerInvitePage.vue'),
    meta: { public: true },
  },
  {
    path: '/forgot-password',
    name: 'forgotPassword',
    component: () => import('@/views/auth/ForgotPasswordPage.vue'),
    meta: { public: true },
  },
  {
    path: '/reset-password',
    name: 'resetPassword',
    component: () => import('@/views/auth/ResetPasswordPage.vue'),
    meta: { public: true },
  },
  {
    path: '/',
    component: () => import('@/views/layout/AppLayout.vue'),
    children: [
      { path: 'admin', redirect: '/admin/products' },

      {
        path: 'purchase',
        name: 'purchase',
        component: () => import('@/views/trade/TradePage.vue'),
        meta: { title: 'tradeBuy', roles: ['customer', 'fin_customer', 'admin'] },
      },
      {
        path: 'sales',
        name: 'sales',
        component: () => import('@/views/trade/TradePage.vue'),
        meta: { title: 'tradeSell', roles: ['customer', 'fin_customer'] },
      },
      // 客户
      {
        path: 'inventory',
        name: 'inventory',
        component: () => import('@/views/InventoryPage.vue'),
        meta: { title: 'inventory.title', roles: ['guest', 'customer', 'fin_customer', 'admin'] },
      },
      {
        path: 'receipts',
        name: 'receipts',
        component: () => import('@/views/StockSharePage.vue'),
        meta: { title: 'share.daily', roles: ['customer', 'fin_customer', 'admin'] },
      },
      {
        path: 'showroom',
        name: 'showroom',
        component: () => import('@/views/ShowroomPage.vue'),
        meta: { title: 'gallery.title', roles: ['admin', 'customer', 'fin_customer'] },
      },
      {
        path: 'catalog',
        name: 'catalog',
        component: () => import('@/views/customer/ProductBrowsePage.vue'),
        meta: { title: 'nav.catalog', roles: ['guest', 'customer', 'fin_customer', 'test_customer', 'admin'] },
      },
      {
        path: 'prices',
        name: 'prices',
        component: () => import('@/views/customer/PriceListPage.vue'),
        meta: { title: 'accountPricing.table', roles: ['admin', 'customer', 'fin_customer'] },
      },
      {
        path: 'checkout',
        name: 'checkout',
        component: () => import('@/views/customer/CheckoutPage.vue'),
        meta: {
          title: 'nav.checkout',
          parent: '/catalog',
          roles: ['customer', 'fin_customer', 'test_customer', 'admin'],
        },
      },
      {
        path: 'orders',
        name: 'orders',
        component: () => import('@/views/customer/OrderHistoryPage.vue'),
        meta: { title: 'nav.orders', roles: ['customer', 'fin_customer', 'admin'] },
      },
      {
        path: 'orders/:id',
        name: 'order.detail',
        component: () => import('@/views/customer/OrderDetailPage.vue'),
        meta: {
          title: 'nav.orderDetail',
          parent: '/orders',
          roles: ['customer', 'fin_customer', 'admin'],
        },
      },
      {
        path: 'orders/:id/pay',
        name: 'order.pay',
        component: () => import('@/views/customer/OrderPayPage.vue'),
        meta: {
          title: 'nav.orderPay',
          parent: '/orders',
          roles: ['customer', 'fin_customer', 'admin'],
        },
      },

      {
        path: 'guest/products',
        name: 'guest.products',
        component: () => import('@/views/admin/AllProductsPage.vue'),
        meta: { title: 'nav.allProducts', roles: ['guest'] },
      },

      // 后台
      {
        path: 'admin/prices',
        redirect: { name: 'admin.accounts' },
      },
      {
        path: 'admin/products',
        name: 'admin.products',
        component: () => import('@/views/admin/AllProductsPage.vue'),
        meta: { title: 'nav.allProducts', roles: ['admin'] },
      },
      {
        path: 'admin/assign',
        name: 'admin.assign',
        component: () => import('@/views/admin/AssignStockPage.vue'),
        meta: { title: 'nav.assign', roles: ['admin'] },
      },
      {
        path: 'admin/accounts',
        name: 'admin.accounts',
        component: () => import('@/views/admin/AccountsAdminPage.vue'),
        meta: { title: 'nav.accounts', roles: ['admin'] },
      },
      {
        path: 'admin/staff',
        name: 'admin.staff',
        redirect: '/settings/staff',
      },
      {
        path: 'admin/accounts/import',
        name: 'admin.accounts.import',
        redirect: '/admin/accounts',
        meta: { title: 'nav.accountsImport', parent: '/admin/accounts', roles: ['admin'] },
      },

      // 兼容旧书签，审核流程已移除。
      { path: 'audit', redirect: '/orders' },

      // 财务
      {
        path: 'finance/balances',
        name: 'balances',
        component: () => import('@/views/finance/BalancesPage.vue'),
        meta: { title: 'funds.title', roles: ['admin', 'customer', 'fin_customer'] },
      },
      {
        path: 'finance',
        name: 'finance',
        component: () => import('@/views/finance/BalancesPage.vue'),
        meta: { title: 'nav.finance', roles: ['admin'] },
      },

      { path: 'warehouse', redirect: '/orders' },

      // 在线客服聊天 (Phase 1 - 客户 / 员工共用)
      // Phase 7: unified - 按角色自动切客户一对一 / 后台一对多
      {
        path: 'chat',
        name: 'chat',
        component: () => import('@/views/ChatListPage.vue'),
        meta: {
          title: 'chat.workspace',
          roles: ['customer', 'fin_customer', 'admin'],
        },
      },

      {
        path: 'workspace',
        name: 'workspace',
        component: () => import('@/views/WorkspacePage.vue'),
        meta: { title: 'desk.title', roles: ['customer', 'fin_customer', 'admin'] },
      },
      // Phase 6: 通知中心 (所有登录用户可访问)
      {
        path: 'notifications',
        name: 'notifications',
        component: () => import('@/views/NotificationsPage.vue'),
        meta: { title: 'notif.title', roles: ['customer', 'fin_customer', 'admin'] },
      },

      // 通用设置页 (登录用户可访问, 改自己密码 + 未来扩展)
      {
        path: 'settings',
        name: 'settings',
        component: () => import('@/views/SettingsPage.vue'),
        meta: {
          title: 'nav.settings',
          roles: ['customer', 'fin_customer', 'admin'],
        },
      },
      {
        path: 'settings/permissions',
        name: 'settings.permissions',
        component: () => import('@/views/SettingsPage.vue'),
        meta: { title: 'staff.permissions', roles: ['admin'], requiresSuperAdmin: true },
      },
      {
        path: 'settings/staff',
        name: 'settings.staff',
        component: () => import('@/views/SettingsPage.vue'),
        meta: { title: 'nav.settings', roles: ['admin'], requiresSuperAdmin: true },
      },
      {
        path: 'settings/test-customers',
        name: 'settings.testCustomers',
        component: () => import('@/views/SettingsPage.vue'),
        meta: { title: 'nav.settings', roles: ['admin'], requiresSuperAdmin: true },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  const instance = createRouter({
    history,
    routes,
    scrollBehavior(_to, _from, savedPosition) {
      return savedPosition ?? { left: 0, top: 0 }
    },
  })

  instance.beforeEach(async (to, from) => {
    // Custom recovery email templates can land on the Site URL with a token hash.
    // Preserve it until the public reset page verifies it.
    if (to.path !== '/reset-password' && to.query.type === 'recovery' && typeof to.query.token_hash === 'string') {
      return { path: '/reset-password', query: to.query, hash: to.hash, replace: true }
    }
    if (to.name === 'sharedShowroom') {
      await ensureAuth().catch(() => undefined)
      const { authUser, appUser } = getAuthState()
      const user = appUser.value
      if (
        user &&
        user.id === authUser.value?.id &&
        ['admin', 'customer', 'fin_customer'].includes(user.role) &&
        accessible(user, '/showroom') &&
        typeof to.query.plan === 'string'
      )
        return { name: 'showroom', query: { plan: to.query.plan }, replace: true }
      return true
    }
    if (to.meta.public) return true
    const identity = ensureAuth()
    // Overlap JS/CSS downloads with the first profile read. These are lazy view
    // imports only. Vue Router still waits for every permission check before mounting.
    if (from === START_LOCATION) {
      for (const record of to.matched) {
        const load = record.components?.default
        if (typeof load === 'function' && load.length === 0)
          void (load as () => Promise<unknown>)().catch(() => undefined)
      }
    }
    await identity
    const { authUser, appUser } = getAuthState()
    if (!authUser.value || !appUser.value) {
      return { path: '/login', query: { redirect: to.fullPath } }
    }
    if (to.name === 'balances' && appUser.value.role === 'admin') {
      return { name: 'finance', query: to.query, hash: to.hash, replace: true }
    }
    const home = permittedHome(appUser.value, homeByRole(appUser.value.role))
    if (!accessible(appUser.value, to.path)) return { path: home, replace: true }
    if (to.path === '/') return { path: loginHome(appUser.value) || home, replace: true }
    if (to.meta.roles && !to.meta.roles.includes(appUser.value.role)) {
      return { path: home, replace: true }
    }
    if (
      to.meta.requiresSuperAdmin &&
      !appUser.value.is_super_admin &&
      !(to.name === 'settings.staff' && appUser.value.edit_staff)
    )
      return { path: '/settings', replace: true }
    return true
  })
  return instance
}

export const router = createAppRouter()

// A running tab may reference a route chunk replaced by a later deployment.
router.onError((error: unknown, to) => {
  if (
    !(error instanceof Error) ||
    !/dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i.test(
      error.message,
    )
  )
    return
  // Initial loads share one retry budget with script, locale and session failures.
  if (document.getElementById('startup') || !navigator.onLine) return
  const key = 'app:route-chunk-retry'
  try {
    const lastRetry = Number(sessionStorage.getItem(key) ?? 0)
    if (Date.now() - lastRetry < 30_000) return
    sessionStorage.setItem(key, String(Date.now()))
  } catch {
    return
  }
  window.location.replace(router.resolve(to.fullPath).href)
})

// Recovery links may use the Site URL (`/`) instead of the password form.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' && !signingOut) {
    // Leave the SDK auth lock before navigation. A newer login wins over a late sign-out.
    setTimeout(() => {
      const route = router.currentRoute.value
      if (route.meta.public || getAuthState().authUser.value) return
      void router.replace({ path: '/login', query: { reason: 'expired', redirect: route.fullPath } })
    }, 0)
  }
  if (event === 'PASSWORD_RECOVERY') {
    setTimeout(() => void router.replace('/reset-password'), 0)
  }
})

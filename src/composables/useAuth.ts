import { startStages, tracking } from '@/lib/loginStages'
import { translate as msgText } from '@/lib/i18n'
import { allows, grants, type Grant } from '@/lib/staffPermissions'
import { disablePush, markPushLogin } from '@/lib/webPush'
import { beginLoginTrace, loginMetrics } from '@/lib/loginMetrics'
import { resetTeamMembers } from './useTeamMembers'
import { invalidatePages } from '@/lib/pageCache'
/**
 * useAuth —— 全局身份与权限管理
 * 详细职责见 Phase 1，本文件为最终落地版
 */
import { ref, computed, onMounted, onBeforeUnmount, watch, type Ref, type ComputedRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import type { Session, User as AuthUser, Subscription } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { customerDirectory, readCustomerDirectory, invokeCustomerService } from '@/lib/customerDirectory'
import type { AccountType, UserRole } from '@/types/database'
import { resetOrders } from './useOrders'
import { resetProducts, seedCatalog, seedPreview, type CategoryPreview, useProducts } from './useProducts'
import { resetAccountProducts } from './useAccountProducts'
import { resetAccounts } from './useAccounts'
import { resetFinance } from './useFinance'
import { resetCart } from './useCart'
import { resetChat } from './useChat'
import { resetOrderStatusCache } from './useOrderStatusCache'
import { isCartPanelOpen } from './useFabState'
import { setUserContext, reportError } from '@/lib/sentry'

/**
 * 切换账号时，清空所有 composable 模块级单例缓存。
 * 所有身份变化（包括跨标签页登出）都通过同一个入口清理。
 */
function clearAllCaches(keepCart = false) {
  invalidatePages()
  resetTeamMembers()
  resetOrders()
  resetProducts()
  resetAccountProducts()
  resetAccounts()
  resetFinance()
  if (!keepCart) resetCart()
  resetChat()
  resetOrderStatusCache()
  isCartPanelOpen.value = false
}

export interface Account {
  can_view_balance?: boolean
  can_view_prices?: boolean
  id: string
  parent_id: string | null
  account_type: AccountType
  account_name: string
  company_name: string
  address: string
  bank: string
  bank_account: string
  mfo: string
  inn: string
  director: string
  contract_no: string | null
  contract_date: string | null
  balance: number
  status: 'active' | 'inactive'
  is_main: boolean
}

export interface AppUser {
  id: string
  account_id: string
  role: UserRole
  is_clerk?: boolean
  edit_staff?: boolean
  staff_permissions?: string[] | null
  is_super_admin?: boolean
  is_main: boolean
  full_name: string | null
  phone: string | null
}

export type Permission =
  | 'order:create'
  | 'order:ship'
  | 'invoice:accounting'
  | 'finance:view'
  | 'product:import'
  | 'product:assign'
  | 'account:manage'
  | 'user:manage'

const modules: Record<Exclude<Permission, 'user:manage'>, Grant> = {
  'order:create': 'checkout',
  'order:ship': 'warehouse',
  'invoice:accounting': 'finance',
  'finance:view': 'finance',
  'product:import': 'images',
  'product:assign': 'assign',
  'account:manage': 'accounts',
}
const rolePermissionMap: Record<UserRole, Permission[]> = {
  admin: [
    'order:create',
    'order:ship',
    'invoice:accounting',
    'finance:view',
    'product:import',
    'product:assign',
    'account:manage',
  ],
  checker: [],
  warehouse: [],
  finance: [],
  guest: [],
  test_customer: [],
  customer: ['order:create'],
  fin_customer: ['order:create'],
}

// ---------- 模块级单例 ----------
const session: Ref<Session | null> = ref(null)
const authUser: Ref<AuthUser | null> = ref(null)
const appUser: Ref<AppUser | null> = ref(null)
const account: Ref<Account | null> = ref(null)
const loading = ref(true)
const error = ref<string | null>(null)

// The subscription belongs to the application, not to any component using useAuth.
let authSub: Subscription | null = null
let authRevision = 0
let identityKnown = false
let sessionPromise: Promise<void> | null = null
let profilePromise: Promise<void> | null = null

watch(customerDirectory, (directory) => {
  if (!appUser.value || !['customer', 'fin_customer'].includes(appUser.value.role)) return
  const live = directory.find((row) => row.id === appUser.value?.account_id)
  const previous = account.value
  if (
    previous &&
    (!live ||
      previous.status !== live.status ||
      previous.parent_id !== live.parent_id ||
      (previous.parent_id &&
        (previous.can_view_prices !== live.can_view_prices || previous.can_view_balance !== live.can_view_balance)))
  ) {
    invalidatePages('prices', 'balances', 'inventory', 'receipts', 'orders', 'children')
  }
  account.value = live ? (live as unknown as Account) : null
})

let snapshotHit = false
type Sample = Parameters<typeof loginMetrics>[0]
let sample: Sample | undefined
async function reportSample(current: Sample, outcome: Parameters<typeof loginMetrics>[1]) {
  try {
    await (supabase as any).rpc('record_catalog_sample', { p: loginMetrics(current, outcome) })
  } catch {
    /* Monitoring is best effort. */
  }
}
export function catalogPainted(failed = false) {
  const current = sample
  if (!current || !tracking(current.stages)) return
  if (failed) {
    sample = undefined
    void reportSample(current, 'catalog_error')
    return
  }
  const revision = authRevision
  current.stages.ready(() =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (
          sample !== current ||
          !tracking(current.stages) ||
          revision !== authRevision ||
          document.hidden ||
          !document.querySelector(
            'main .tile-card,main button.group p[title],main .sample-panel .photo-card,main .sample-panel .quick-model',
          )
        )
          return
        sample = undefined
        void reportSample(current, 'paint')
      }),
    ),
  )
}

// Never block authentication on this public, data-free scheduling hint.
let hintUntil = 0
let hint: Promise<boolean> | undefined
export function prepareDirectory() {
  hintUntil = performance.now() + 60000
  hint = Promise.resolve((supabase as any).rpc('catalog_refresh_due', { p_max_age: 600 })).then(
    (reply) => reply?.data === true,
    () => false,
  )
  const active = hint
  void active.then((due) => {
    if (hint === active) ready = due
  })
  ready = false
}
let ready = false
async function readLoginAccount() {
  return invokeCustomerService<{ accounts: Account[] }>({ action: 'list', loginOnly: true })
}
async function loadProfile(uid: string, revision: number) {
  try {
    const profileRead = () => {
      if (typeof document !== 'undefined' && revision === authRevision)
        document.getElementById('startup')?.dispatchEvent(new Event('startup-profile-read'))
    }
    const active = performance.now() < hintUntil ? hint : undefined
    const due = !!active && ready
    hint = undefined
    const startRead = () =>
      readLoginAccount().then(
        (result) => ({ result }),
        (error) => ({ error }),
      )
    let pending = due ? startRead() : null
    // A hint can arrive between the token and startup responses on a slow connection.
    let waiting = true
    if (!due)
      void active?.then((live) => {
        if (live && waiting && revision === authRevision) pending = startRead()
      })
    profileRead()
    const { data } = await (supabase as any)
      .rpc('catalog_startup_preview', { p_require_live: due })
      .then((result: { data: unknown; error?: { code: string } }) =>
        result.error?.code === 'PGRST202' ? (supabase as any).rpc('catalog_startup', { p_require_live: due }) : result,
      )
      .finally(() => {
        waiting = false
      })
    if (revision !== authRevision) return
    const boot = data as {
      profile?: AppUser
      account?: Account
      categories?: CategoryPreview[]
      rows?: unknown[][]
    } | null
    const matched = boot?.profile?.id === uid
    if (!matched) profileRead()
    let userRow = matched
      ? boot.profile!
      : ((await supabase.from('users').select('*').eq('id', uid).single()).data as AppUser | null)
    let accountRow: Account | null = null
    if (!userRow) {
      const { data } = await supabase.from('accounts').select('*').eq('user_id', uid).single()
      if (data) {
        accountRow = data as Account
        userRow = {
          id: uid,
          account_id: accountRow.id,
          role: 'customer',
          is_main: true,
          full_name: accountRow.account_name,
          phone: null,
        }
        // Preserve the account-backed customer's users row for chat membership.
        if (revision !== authRevision) return
        try {
          await (supabase.from('users') as any).upsert({
            id: uid,
            account_id: accountRow.id,
            role: 'customer',
            is_main: true,
            full_name: accountRow.account_name,
          })
        } catch {
          /* Existing installations may reject this write through RLS. */
        }
      }
    }
    if (!userRow) throw new Error(msgText('clientErrors.noProfile'))
    const customer = ['customer', 'fin_customer'].includes(userRow.role)
    if (customer) {
      // Only a fresh, caller-bound Ledger snapshot may unblock navigation.
      // AppLayout refreshes the full directory (including finance) in the background.
      if (revision !== authRevision) return
      const cached = matched ? boot.account : null
      let live: Account | undefined
      snapshotHit = !!cached && cached.id === userRow.account_id
      if (cached && snapshotHit) {
        live = cached
        if (Array.isArray(boot?.rows)) await seedCatalog(boot.rows)
      } else if (matched) {
        // Both reads run under this session. Never navigate until Ledger validates the account.
        if (!Array.isArray(boot.rows))
          void useProducts()
            .fetchCatalogSummary()
            .catch(() => undefined)
        const response = await pending
        if (response && 'error' in response) throw response.error
        const result = response?.result ?? (await readLoginAccount())
        live = result.accounts.find((row) => row.id === userRow.account_id)
        if (revision !== authRevision) return
        if (live?.status === 'active' && Array.isArray(boot.rows)) await seedCatalog(boot.rows)
      } else {
        live = (await readCustomerDirectory()).find((row) => row.id === userRow.account_id) as unknown as
          Account | undefined
      }
      if (!live || live.status !== 'active') throw new Error(msgText('clientErrors.inactive'))
      if (matched && Array.isArray(boot.categories)) seedPreview(boot.categories)
      accountRow = live as unknown as Account
    } else if (!accountRow && !['guest', 'test_customer'].includes(userRow.role)) {
      profileRead()
      const result = await supabase.from('accounts').select('*').eq('id', userRow.account_id).single()
      if (result.error) throw result.error
      accountRow = result.data as Account
    }
    // A request from the previous login must never restore that user's profile.
    if (revision !== authRevision) return
    appUser.value = userRow
    account.value = accountRow
    error.value = null
    setUserContext({ id: uid, role: userRow.role })
  } catch (e: unknown) {
    if (revision !== authRevision) return
    error.value = e instanceof Error ? e.message : 'profile load failed'
    reportError(e, { phase: 'loadProfile', uid })
  }
}

export const accessRevision = ref(0)
export async function refreshStaffAccess(id: string, signal: AbortSignal) {
  const revision = authRevision
  const current = () =>
    !signal.aborted && revision === authRevision && authUser.value?.id === id && appUser.value?.id === id
  if (!current()) return
  // A failed token lookup can make the REST client fall back to the anonymous
  // key. An empty anonymous result is not evidence of staff revocation.
  await ensureAuth(true)
  if (!current()) return
  const request = supabase
    .from('users')
    .select('id,role,is_super_admin,is_clerk,edit_staff,full_name,phone,staff_permissions,staff_disabled,account_id')
    .eq('id', id)
  const { data, error: readError } = await request.abortSignal(signal).maybeSingle()
  if (!current()) return
  if (readError) throw readError
  const row = data as
    | (Pick<
        AppUser,
        | 'id'
        | 'role'
        | 'is_super_admin'
        | 'is_clerk'
        | 'edit_staff'
        | 'full_name'
        | 'phone'
        | 'staff_permissions'
        | 'account_id'
      > & {
        staff_disabled?: boolean
      })
    | null
  if (!row || row.staff_disabled || !['admin', 'guest'].includes(row.role)) {
    await syncSession(null)
    await supabase.auth.signOut({ scope: 'local' })
    return
  }
  const old = appUser.value!
  if (row.id !== id) return
  const next = { ...old, ...row }
  const roleChanged = old.role !== next.role || !!old.is_super_admin !== !!next.is_super_admin
  const reduced =
    roleChanged || (!!old.edit_staff && !next.edit_staff) || grants.some((k) => allows(old, k) && !allows(next, k))
  if (
    !reduced &&
    old.edit_staff === next.edit_staff &&
    old.is_clerk === next.is_clerk &&
    old.full_name === next.full_name &&
    old.phone === next.phone &&
    !grants.some((k) => allows(old, k) !== allows(next, k))
  )
    return
  let nextAccount = account.value
  if (next.role === 'guest') nextAccount = null
  else if (old.role === 'guest') {
    const result = await supabase.from('accounts').select('*').eq('id', row.account_id).abortSignal(signal).single()
    if (!current()) return
    if (result.error) throw result.error
    nextAccount = result.data as Account
  }
  if (reduced) {
    clearAllCaches(allows(next, 'checkout'))
    accessRevision.value++
  }
  account.value = nextAccount
  appUser.value = next
  setUserContext({ id, role: next.role })
}

function syncSession(next: Session | null): Promise<void> {
  const uid = next?.user.id ?? null
  if (uid !== (authUser.value?.id ?? null)) {
    sample?.stages.stop()
    sample = undefined
    snapshotHit = false
    authRevision++
    if (identityKnown) clearAllCaches()
    appUser.value = null
    account.value = null
    error.value = null
    profilePromise = null
    sessionPromise = null
    setUserContext(null)
  }
  identityKnown = true
  // Remove the legacy unverified role cache; profiles come from the active session.
  try {
    localStorage.removeItem('appUser')
  } catch {
    /* storage unavailable */
  }
  session.value = next
  authUser.value = next?.user ?? null
  if (!uid) {
    loading.value = false
    return Promise.resolve()
  }
  if (appUser.value?.id === uid) return Promise.resolve()
  if (!profilePromise) {
    loading.value = true
    const revision = authRevision
    // Supabase auth callbacks run under its auth lock. Defer SDK queries until
    // the callback has returned; never await a profile query inside the callback.
    profilePromise = new Promise<void>((resolve) => {
      setTimeout(() => {
        if (revision !== authRevision) {
          resolve()
          return
        }
        void loadProfile(uid, revision).finally(() => {
          if (revision === authRevision) {
            loading.value = false
            profilePromise = null
          }
          resolve()
        })
      }, 0)
    })
  }
  return profilePromise
}

/** Await identity and profile before resolving protected routes. */
export function ensureAuth(recheck = false): Promise<void> {
  // Route changes can use the identity already tracked by the auth listener.
  // Re-entering getSession on every tap needlessly waits on token refresh locks.
  if (
    !recheck &&
    authSub &&
    appUser.value?.id === authUser.value?.id &&
    appUser.value &&
    (session.value?.expires_at ?? 0) > Date.now() / 1000 + 30
  )
    return Promise.resolve()
  if (sessionPromise) return sessionPromise
  if (!authSub) {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // INITIAL_SESSION also carries null when the SDK could not reach Auth.
      // The explicit getSession below distinguishes that case from sign-out.
      if (event === 'INITIAL_SESSION' && !next) return
      void syncSession(next)
    })
    authSub = data.subscription
  }
  const revision = authRevision
  const pending = (async () => {
    const { data, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) throw sessionError
    if (revision === authRevision) await syncSession(data.session)
    else if (profilePromise) await profilePromise
  })().finally(() => {
    if (sessionPromise === pending) sessionPromise = null
  })
  sessionPromise = pending
  return pending
}

/** Read singleton state outside component setup (for example, in route guards). */
export function getAuthState() {
  return { session, authUser, appUser, account, loading, error }
}

export let signingOut = false

/** One set of resume listeners per app, including iOS page-cache restores. */
export function useSessionResume() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  function schedule(retry = false) {
    if (stopped || signingOut || document.hidden || !navigator.onLine || (identityKnown && !authUser.value)) return
    clearTimeout(timer)
    const revision = authRevision
    // Coalesce focus/pageshow/online. The SDK shares any refresh already in
    // progress and caches a failed attempt for 60s. Never rotate a token by hand.
    timer = setTimeout(
      () => {
        if (revision !== authRevision || signingOut || document.hidden || !navigator.onLine) return
        void ensureAuth(true).catch(() => {
          if (!retry && revision === authRevision) schedule(true)
        })
      },
      retry ? 61_000 : 100,
    )
  }
  const resume = () => schedule()
  useEventListener(window, ['focus', 'online', 'pageshow'], resume)
  useEventListener(document, 'visibilitychange', resume)
  onBeforeUnmount(() => {
    stopped = true
    clearTimeout(timer)
  })
}

export function useAuth() {
  const signIn = async (email: string, password: string) => {
    const start = performance.now()
    const stages = startStages(start)
    try {
      const trace = beginLoginTrace()
      const { error: e } = await supabase.auth.signInWithPassword({ email, password })
      const authenticated = performance.now()
      performance.measure?.('login:password', { start, end: authenticated })
      if (e) throw e
      await ensureAuth()
      performance.measure?.('login:profile-ready', { start: authenticated })
      const current = {
        start,
        trace,
        stages,
        auth: Math.round(authenticated - start),
        profile: Math.round(performance.now() - authenticated),
        cached: snapshotHit,
      }
      if (!appUser.value) {
        if (authUser.value) void reportSample(current, 'profile_error')
        throw new Error(error.value ?? msgText('clientErrors.noProfile'))
      }
      markPushLogin(appUser.value.id)
      if (['customer', 'fin_customer'].includes(appUser.value.role)) sample = current
      else stages.stop()
    } catch (err) {
      stages.stop()
      throw err
    }
  }

  const signOut = async () => {
    signingOut = true
    try {
      await Promise.race([disablePush(true).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))])
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
      if (signOutError && authUser.value) throw signOutError
      await syncSession(null)
    } finally {
      signingOut = false
    }
  }

  /** 是否拥有指定权限（支持数组表示 AND 关系） */
  const hasPermission = (perm: Permission | Permission[]): boolean => {
    if (!appUser.value) return false
    const list = Array.isArray(perm) ? perm : [perm]
    const granted = rolePermissionMap[appUser.value.role] ?? []
    return list.every((p) =>
      p === 'user:manage' ? canManageStaff.value : granted.includes(p) && allows(appUser.value, modules[p]),
    )
  }

  const isLoggedIn: ComputedRef<boolean> = computed(() => !!authUser.value)
  const canManageStaff = computed(() => appUser.value?.role === 'admin' && appUser.value.is_super_admin === true)
  const isAdmin: ComputedRef<boolean> = computed(() => appUser.value?.role === 'admin')
  const role: ComputedRef<UserRole | null> = computed(() => appUser.value?.role ?? null)

  onMounted(() => {
    if (!identityKnown || authUser.value) void ensureAuth().catch(() => undefined)
  })

  return {
    session,
    authUser,
    appUser,
    account,
    loading,
    error,
    isLoggedIn,
    isAdmin,
    canManageStaff,
    role,
    signIn,
    signOut,
    hasPermission,
  }
}

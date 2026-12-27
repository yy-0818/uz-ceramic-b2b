<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useActionMenu } from '@/composables/useActionMenu'
import { useResizeObserver } from '@vueuse/core'
import { useField } from '@/views/layout/quick'
import { useRoute, useRouter } from 'vue-router'
import AnalysisPage from './accounts-admin/AnalysisPage.vue'
import UsagePanel from './accounts-admin/UsagePanel.vue'
import { useSummary, summary } from '@/lib/accountUsage'
import { invalidatePages } from '@/lib/pageCache'

import { rankCategories } from '@/lib/categoryActivity'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
} from 'radix-vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  RefreshCw,
  Search,
  Star,
  Link2,
  ArrowLeftRight,
} from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import Skeleton from '@/components/ui/Skeleton.vue'
import { useI18n } from '@/lib/i18n'
import type { AccountPricing, ExchangeRate, UsdExchangeRate } from '@/lib/accountPricing'
import { customerDirectoryUpdatedAt } from '@/lib/customerDirectory'
import { useAccounts, type Account } from '@/composables/useAccounts'
import { useStockGroups, type StockGroup } from '@/composables/useStockGroups'
import { manageAccess, useCustomerAuth } from '@/composables/useCustomerAuth'
import { useCustomerInvites } from '@/composables/useCustomerInvites'
import { confirmAction, notify } from '@/composables/useFeedback'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Badge from '@/components/ui/Badge.vue'
import LedgerSettings from './accounts-admin/LedgerSettings.vue'
import ParentEditDialog from './accounts-admin/ParentEditDialog.vue'
import AssignStockDialog from './accounts-admin/AssignStockDialog.vue'
import InviteDialog from './accounts-admin/InviteDialog.vue'
import Dialog from '@/components/ui/Dialog.vue'
import InventoryInspection from './accounts-admin/InventoryInspection.vue'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import AccountPriceDetails from './accounts-admin/AccountPriceDetails.vue'
import ResetPasswordDialog from './accounts-admin/ResetPasswordDialog.vue'

const { t, locale, numberLocale } = useI18n()
const { appUser } = useAuth()
const inspectTarget = ref<Account | null>(null)
const canInspect = computed(
  () => appUser.value?.role === 'admin' && allows(appUser.value, 'accounts') && allows(appUser.value, 'inventory'),
)
watch([() => appUser.value?.id, canInspect], () => {
  inspectTarget.value = null
})
const route = useRoute(),
  router = useRouter()
const analysis = computed(() => (typeof route.query.activity === 'string' ? route.query.activity : ''))
const tab = ref(analysis.value ? 'usage' : 'manage')
function analyze(id: string, section: string) {
  void router.push({ query: { ...route.query, activity: id, section }, state: { fromDirectory: true } })
}
function closeAnalysis() {
  if (window.history.state?.fromDirectory) router.back()
  else void router.replace({ path: route.path })
}
const { rows, failed, ready, refresh } = useSummary()
function changeTab(key: string) {
  tab.value = key
  void refresh()
}
const accounts = useAccounts()
const stocks = useStockGroups()
const customerAuth = useCustomerAuth()
const invites = useCustomerInvites()
const parents = ref<Account[]>([])
const subs = ref<Account[]>([])
const pricing = ref<AccountPricing | null>(null)
const exchangeRate = ref<UsdExchangeRate | null>(null)
const ratesOpen = ref(false)
const exchangeRates = ref<ExchangeRate[]>([])
const currencyName = (code: string) => t(`accountPricing.${code.toLowerCase()}`)
const fxFormat = computed(
  () => new Intl.NumberFormat(numberLocale.value, { minimumFractionDigits: 2, maximumFractionDigits: 6 }),
)
const signedFx = computed(
  () =>
    new Intl.NumberFormat(numberLocale.value, {
      signDisplay: 'exceptZero',
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    }),
)
const priceAccount = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const initialLoading = computed(() => !loaded.value && !error.value)
let reloadPending = false
const saving = ref(false)
const error = ref<string | null>(null)
const dialogError = ref<string | null>(null)
const search = useField('/admin/accounts')
const includeArchived = ref(false)
const expanded = ref(new Set<string>())
const selected = ref<string[]>([])
const page = ref(1)
const pageSize = ref(12)
const isMobile = ref(typeof window !== 'undefined' && window.innerWidth < 768)
const loginOpen = ref(false)
const stockOpen = ref(false)
const inviteOpen = ref(false)
const resetOpen = ref(false)
const target = ref<Account | null>(null)
const selectedCategory = ref<string | null>(null)
const stockList = ref<StockGroup[]>([])
const stockCodes = ref<string[]>([])
const stockTargets = ref<string[]>([])
const tempPassword = ref<string | null>(null)
const inviteResult = ref<{ url: string; expiresAt: string; token: string; batch?: string[] } | null>(null)
const categoryName = (parent: Account) =>
  parent.source === 'ledger' || parent.source === 'uzi_erp'
    ? parent.account_name
    : parent.uzi_erp_category_key || parent.account_name
const categories = computed(() => {
  const groups = new Map<string, Parameters<typeof rankCategories>[0][number]>()
  for (const parent of parents.value) {
    const name = categoryName(parent)
    const group = groups.get(name) ?? { name, count: 0, last: '', activity: undefined }
    const list = children(parent.id)
    group.count += list.length
    if (!parent.uzi_erp_archived) {
      group.activity ??= parent.activity
      for (const child of list)
        if (!child.uzi_erp_archived && child.last_ship && child.last_ship > group.last) group.last = child.last_ship
    }
    groups.set(name, group)
  }
  const snapshot = Date.parse(customerDirectoryUpdatedAt.value ?? '')
  const today = Math.floor(((Number.isFinite(snapshot) ? snapshot : Date.now()) + 5 * 3600000) / 86400000)
  const rows = rankCategories([...groups.values()])
  const byShipment = rows[0]?.score == null
  return rows.map((row) => {
    const age = today - Date.parse(row.last) / 86400000
    const recent = byShipment && Number.isFinite(age) ? 100 * Math.max(0, 1 - Math.max(0, age) / 90) : 0
    return { ...row, progress: row.score ?? recent }
  })
})
const ranked = computed(() => categories.value[0]?.score != null)
const scopedParents = computed(() =>
  parents.value.filter(
    (p) => !p.uzi_erp_archived && (selectedCategory.value === null || categoryName(p) === selectedCategory.value),
  ),
)
const usageStats = computed(() => {
  const ids = new Map(subs.value.map((a) => [a.id, a.parent_id]))
  const byParent = new Map<string, typeof rows.value>()
  for (const row of rows.value) {
    const key = ids.get(row.account_id) ?? row.account_id
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(row)
  }
  return Object.fromEntries(parents.value.map((p) => [p.id, summary(byParent.get(p.id) ?? [], Date.now())]))
})
watch(inviteOpen, (open) => {
  if (!open) void refresh()
})
const currentStats = computed(() => categories.value.find((c) => c.name === selectedCategory.value)?.activity)
const positions = computed(() => new Map(categories.value.map((c, i) => [c.name, i])))
const allCustomerCount = computed(() => categories.value.reduce((sum, category) => sum + category.count, 0))
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  return [...parents.value]
    .sort((a, b) => positions.value.get(categoryName(a))! - positions.value.get(categoryName(b))!)
    .filter((parent) => {
      if (selectedCategory.value !== null && categoryName(parent) !== selectedCategory.value) return false
      if (!query) return true
      return (
        categoryName(parent).toLowerCase().includes(query) ||
        parent.account_name.toLowerCase().includes(query) ||
        subs.value.some(
          (sub) =>
            sub.parent_id === parent.id &&
            `${sub.account_name} ${sub.inn} ${sub.contract_company ?? ''} ${sub.contract_no ?? ''}`
              .toLowerCase()
              .includes(query),
        )
      )
    })
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)))
const accountPanel = ref<HTMLElement>()
const listEl = ref<HTMLElement>()
const rowMenu = ref('')
const { sideways, placement, onCloseAutoFocus } = useActionMenu(
  rowMenu,
  () => listEl.value?.querySelector('[data-row-menu][aria-expanded="true"]'),
  () => (rowMenu.value = ''),
)
// Keep the first visible group on the current page when the viewport changes.
useResizeObserver(listEl, ([entry]) => {
  if (!entry || isMobile.value || window.innerHeight <= 560 || entry.contentRect.height <= 0) return
  const rowHeight = window.innerWidth >= 1024 ? 47 : 72
  const size = Math.max(1, Math.min(30, Math.floor(entry.contentRect.height / rowHeight)))
  if (size === pageSize.value) return
  const start = (page.value - 1) * pageSize.value
  pageSize.value = size
  page.value = Math.floor(start / size) + 1
})
const pageLinks = computed(() => {
  const start = Math.max(1, Math.min(page.value - 2, pageCount.value - 4))
  return Array.from({ length: Math.min(5, pageCount.value) }, (_, i) => start + i)
})
watch(
  [page, search, selectedCategory, includeArchived],
  () => {
    if (listEl.value) listEl.value.scrollTop = 0
  },
  { flush: 'post' },
)
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const visibleParents = computed(() => (isMobile.value ? filtered.value : paged.value))
const children = (id: string) => subs.value.filter((sub) => sub.parent_id === id)
const updatedAt = computed(() =>
  customerDirectoryUpdatedAt.value ? new Date(customerDirectoryUpdatedAt.value).toLocaleTimeString(locale.value) : '—',
)
const toggle = (id: string) => {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}
const load = async (sync = false, reuse = false) => {
  if (loading.value) {
    if (!sync) reloadPending = true
    return
  }
  loading.value = true
  error.value = null
  try {
    const data = await accounts.fetchTree(includeArchived.value, sync, true, reuse)
    parents.value = data.parents.sort((a, b) => a.account_name.localeCompare(b.account_name))
    subs.value = data.subs
    pricing.value = data.pricing
    exchangeRate.value = data.exchangeRate
    exchangeRates.value = data.exchangeRates
    loaded.value = true
    selected.value = selected.value.filter((id) =>
      parents.value.some((parent) => parent.id === id && !parent.uzi_erp_archived),
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    loading.value = false
    if (reloadPending) {
      reloadPending = false
      void load()
    }
  }
}
const begin = (parent: Account | null) => {
  target.value = parent
  dialogError.value = null
}
const editLogin = (parent: Account) => {
  begin(parent)
  loginOpen.value = true
}
const saveLogin = async ({ form }: { form: { login_email: string } }) => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    await accounts.updateParent(target.value.id, { login_email: form.login_email || null })
    loginOpen.value = false
    notify.success(t('feedback.saved'))
    await load()
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const editStock = async (parent: Account | null) => {
  begin(parent)
  stockTargets.value = parent ? [parent.id] : [...selected.value]
  if (!stockTargets.value.length) return
  saving.value = true
  try {
    stockList.value = await stocks.fetchAll()
    stockCodes.value = await stocks.fetchAssignedForParent(stockTargets.value[0]!)
    stockOpen.value = true
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  } finally {
    saving.value = false
  }
}
const saveStock = async ({ codes }: { codes: string[] }) => {
  if (saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    for (const id of stockTargets.value) await stocks.assignForParent(id, codes)
    stockOpen.value = false
    notify.success(t('feedback.saved'))
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
async function resetLogin(row: Account) {
  if (
    saving.value ||
    !(await confirmAction({
      title: row.account_name,
      description: t(row.parent_id ? 'child.confirm' : 'admin.invites.resetAll'),
      destructive: true,
      confirmText: t('child.reset'),
    }))
  )
    return
  saving.value = true
  try {
    await manageAccess(row.id, 'reset')
    await load()
    openInvite({ ...row, user_id: null, login_email: null })
  } catch (e) {
    notify.error(e instanceof Error ? e.message : t('feedback.failed'))
  } finally {
    saving.value = false
  }
}
const openInvite = (parent: Account) => {
  begin(parent)
  inviteOpen.value = true
  void history()
}
const generateInvite = async (quantity = 1) => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    const account = target.value
    if (!account.parent_id) {
      const { data, error } = await supabase.rpc(
        'invite_parent_logins' as never,
        { target: account.id, quantity } as never,
      )
      if (error) throw new Error(error.message)
      if (target.value !== account) return
      const batch = data as unknown as string[]
      const token = batch[0]
      inviteResult.value = {
        batch,
        token,
        url: window.location.origin + '/customer-invite?token=' + token,
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      }
      await invites.fetchForAccount(account.id)
      return
    }
    const { url, token } = await customerAuth.createInvite(account.id)
    if (target.value !== account) return
    invites.invites.value = []
    inviteResult.value = { url, token, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() }
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const history = async () => {
  if (!target.value) return
  const account = target.value
  dialogError.value = null
  inviteResult.value = null
  invites.invites.value = []
  try {
    await invites.fetchForAccount(account.id)
  } catch (cause) {
    if (target.value !== account) return
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  }
}
const revoke = async (id: string) => {
  try {
    await invites.revokeInvite(id)
    notify.success(t('feedback.saved'))
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  }
}
const openReset = (parent: Account) => {
  begin(parent)
  tempPassword.value = null
  resetOpen.value = true
}
const generatePassword = async () => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    tempPassword.value = await customerAuth.resetPassword(target.value.id)
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const setMain = async (parent: string, sub: string) => {
  if (saving.value) return
  saving.value = true
  try {
    await accounts.setMain(parent, sub)
    await load()
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  } finally {
    saving.value = false
  }
}
watch([search, includeArchived, selectedCategory], () => {
  page.value = 1
})
watch(categories, (available) => {
  if (selectedCategory.value !== null && !available.some((category) => category.name === selectedCategory.value)) {
    selectedCategory.value = null
  }
})
watch(includeArchived, () => void load())
watch(pageCount, (count) => {
  page.value = Math.min(page.value, count)
})
let revisionChannel: ReturnType<typeof supabase.channel> | undefined
const syncMobileLayout = () => {
  isMobile.value = window.innerWidth < 768
}
onMounted(() => {
  void load(false, true)
  let connected = false
  syncMobileLayout()
  window.addEventListener('resize', syncMobileLayout)
  revisionChannel = supabase
    .channel('account-directory-revision')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'account_directory_revision' }, () => {
      invalidatePages('directory', 'children', 'prices')
      void load()
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (connected) void load()
        connected = true
      }
    })
})
onBeforeUnmount(() => {
  if (revisionChannel) void supabase.removeChannel(revisionChannel)
  window.removeEventListener('resize', syncMobileLayout)
})

const pullEnabled = onPageRefresh(
  async () => {
    // load(true) also synchronizes customer links. Pull only reads the directory.
    await Promise.all([load(), refresh()])
    return !error.value && !failed.value
  },
  { busy: () => loading.value || saving.value },
)
</script>

<template>
  <AnalysisPage
    v-if="analysis"
    :id="analysis"
    :rows="rows"
    :accounts="[...parents, ...subs]"
    :ready="ready"
    :failed="failed"
    :key="analysis"
    @back="closeAnalysis"
    @refresh="refresh"
  />
  <div v-show="!analysis" class="accounts-admin-page">
    <header class="account-toolbar flex shrink-0 items-center justify-between gap-2">
      <div class="min-w-0 flex flex-wrap items-center gap-x-3">
        <h1 class="sr-only">
          {{ t('admin.accounts.title') }}
        </h1>
        <div v-if="loaded" class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{{ t('externalCustomers.count', { parents: parents.length, customers: subs.length }) }}</span>
          <span class="hidden sm:inline tabular-nums">{{ t('externalCustomers.updated', { time: updatedAt }) }}</span>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <LedgerSettings :parents="parents">
          <Button
            size="icon"
            variant="outline"
            class="sm:w-auto sm:gap-2 sm:px-3"
            :aria-label="t('accountPricing.ratesTitle')"
            :title="t('accountPricing.ratesTitle')"
            @click="ratesOpen = true"
          >
            <ArrowLeftRight class="h-4 w-4 shrink-0" />
            <span class="action-label hidden sm:inline">{{ t('accountPricing.ratesTitle') }}</span>
          </Button>
          <Button
            size="icon"
            variant="outline"
            class="sm:w-auto sm:gap-2 sm:px-3"
            :disabled="loading"
            :aria-label="t('externalCustomers.syncLinks')"
            :title="t('externalCustomers.syncLinks')"
            @click="load(true)"
          >
            <Link2 class="h-4 w-4 shrink-0" />
            <span class="action-label hidden sm:inline">{{ t('externalCustomers.syncLinks') }}</span>
          </Button>
        </LedgerSettings>
        <Button
          v-if="!pullEnabled"
          size="icon"
          variant="outline"
          :disabled="loading"
          :aria-label="t('common.refresh')"
          :title="t('common.refresh')"
          @click="load()"
        >
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
        </Button>
      </div>
    </header>
    <p v-if="error" role="alert" class="form-error">{{ error }} {{ t('externalCustomers.retryHint') }}</p>
    <div class="accounts-workspace min-w-0">
      <aside class="accounts-sidebar min-w-0 rounded-xl border bg-card">
        <div class="hidden lg:flex flex-wrap items-center justify-between gap-1 border-b px-3 py-2">
          <h2 :title="ranked ? t('activity.rule') : undefined" class="text-sm font-semibold">
            {{ t('externalCustomers.categories') }}
          </h2>
          <p v-if="loaded" class="mt-0.5 text-xs text-muted-foreground">
            {{ categories.length }} {{ t('externalCustomers.categoryUnit') }} ·
            {{
              ranked ? t('activity.title') : categories.some((c) => c.last) ? t('activity.recent') : t('activity.name')
            }}
          </p>
        </div>
        <nav
          v-loading-surface
          v-if="initialLoading"
          :aria-label="t('externalCustomers.categories')"
          aria-busy="true"
          class="accounts-category-nav flex gap-0.5 p-1"
        >
          <div v-for="index in 12" :key="index" aria-hidden="true" class="category-item shrink-0">
            <Skeleton class="h-4 w-14 bg-muted-foreground/15" />
            <Skeleton class="h-5 w-6 rounded-full bg-muted-foreground/15" />
          </div>
        </nav>
        <nav v-else class="accounts-category-nav flex gap-0.5 p-1" :aria-label="t('externalCustomers.categories')">
          <button
            type="button"
            class="category-item"
            :class="{ 'category-item-active': selectedCategory === null }"
            :aria-current="selectedCategory === null ? 'page' : undefined"
            @click="selectedCategory = null"
          >
            <span class="truncate">{{ t('externalCustomers.allCustomers') }}</span>
            <span class="category-count">{{ allCustomerCount }}</span>
          </button>
          <button
            v-for="category in categories"
            :key="category.name"
            type="button"
            class="category-item"
            :class="{ 'category-item-active': selectedCategory === category.name }"
            :aria-current="selectedCategory === category.name ? 'page' : undefined"
            @click="selectedCategory = category.name"
          >
            <span class="flex min-w-0 flex-1 items-center gap-2">
              <span class="truncate" :title="category.name">{{ category.name }}</span>
              <span
                v-if="category.score != null || category.last"
                class="activity-meter ml-auto h-1 w-8 shrink-0 overflow-hidden rounded-full bg-primary/15"
                :title="category.score != null ? t('activity.title') + ' ' + category.score : category.last"
                aria-hidden="true"
              >
                <span
                  class="block h-full rounded-full bg-primary motion-safe:transition-[width]"
                  :style="{ width: category.progress + '%' }"
                ></span>
              </span>
              <span class="sr-only" v-if="category.score != null">{{ t('activity.title') }} {{ category.score }}</span>
              <span class="sr-only" v-else-if="category.last">{{ t('activity.recent') }} {{ category.last }}</span>
            </span>
            <span class="category-count">{{ category.count }}</span>
          </button>
          <p v-if="!categories.length && !loading" class="px-3 py-4 text-xs text-muted-foreground">
            {{ t('externalCustomers.empty') }}
          </p>
        </nav>
      </aside>

      <div ref="accountPanel" class="accounts-main min-w-0">
        <nav class="account-tabs flex shrink-0 rounded-xl border bg-card p-1 text-xs font-medium sm:text-sm">
          <button
            v-for="key in ['manage', 'usage', 'history']"
            :key="key"
            class="min-h-10 lg:min-h-8 min-w-0 flex-1 rounded-lg px-1 [overflow-wrap:anywhere]"
            :class="tab === key ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'"
            :aria-pressed="tab === key"
            @click="changeTab(key)"
          >
            {{ t('usage.' + key) }}
          </button>
        </nav>
        <PagePullPanel v-if="!analysis && tab !== 'manage'" :key="tab" :target="accountPanel" class="-mb-[6px]" />
        <UsagePanel
          v-if="tab !== 'manage'"
          :key="tab"
          :history="tab === 'history'"
          :rows="rows"
          :parents="scopedParents"
          :subs="subs"
          :failed="failed"
          :ready="ready"
          @refresh="refresh"
          @manage="openInvite"
          @analyze="analyze"
        />
        <template v-else>
          <section class="account-filter rounded-xl border bg-card px-3 py-2">
            <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div class="flex min-w-0 items-center gap-2 max-md:max-w-full max-md:flex-[1_0_11rem]">
                <h2 class="truncate text-base font-semibold tracking-tight">
                  {{ selectedCategory ?? t('externalCustomers.allCustomers') }}
                </h2>
                <Skeleton v-if="initialLoading" class="h-3 w-20 md:hidden" />
                <p v-else-if="loaded" class="mt-0.5 text-xs text-muted-foreground">
                  {{ filtered.length }} {{ t('externalCustomers.customerGroupUnit') }}
                </p>
              </div>
              <div v-if="currentStats && ranked" class="flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
                <span>{{ t('activity.days') }} · {{ currentStats.sale_days }}</span>
                <span>{{ t('activity.sales') }} · {{ currentStats.sales_usd.toLocaleString(numberLocale) }} USD</span>
                <span>{{ t('activity.paid') }} · {{ currentStats.receipts_usd.toLocaleString(numberLocale) }} USD</span>
                <span>{{ t('activity.recent') }} · {{ currentStats.last_sale ?? '—' }}</span>
              </div>
              <label class="flex min-h-7 items-center gap-2 text-xs text-muted-foreground sm:ml-auto">
                <input v-model="includeArchived" type="checkbox" />
                {{ t('externalCustomers.showUnavailable') }}
              </label>
            </div>
            <div class="mt-1 flex flex-col gap-2 sm:flex-row">
              <div class="relative min-w-0 flex-1">
                <Search
                  class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                />
                <Input
                  type="search"
                  v-model="search"
                  class="pl-9"
                  :placeholder="t('externalCustomers.search')"
                  :aria-label="t('externalCustomers.search')"
                />
              </div>
              <div v-if="selected.length" class="flex justify-end">
                <Button variant="outline" :disabled="saving" @click="editStock(null)">
                  {{ t('externalCustomers.batchStock', { n: selected.length }) }}
                </Button>
              </div>
            </div>
          </section>

          <PagePullPanel v-if="!analysis" :target="listEl ?? accountPanel" class="-mb-[6px]" />
          <div v-loading-surface v-if="initialLoading" role="status" class="divide-y rounded-xl border bg-card">
            <span class="sr-only">{{ t('common.loading') }}</span>
            <div v-for="index in 6" :key="index" aria-hidden="true" class="account-row flex items-center gap-2">
              <Skeleton class="h-4 w-4 shrink-0 rounded" />
              <Skeleton class="size-4 shrink-0" />
              <div class="flex min-h-10 flex-1 flex-col justify-center gap-1">
                <Skeleton class="h-4 w-2/5 max-w-44" />
                <Skeleton class="h-3 w-1/4 max-w-24" />
                <Skeleton v-if="!failed" class="my-0.5 h-3 w-3/5 lg:hidden" />
              </div>
              <Skeleton class="h-6 w-14 rounded-full" />
              <div class="grid size-11 place-items-center lg:hidden"><Skeleton class="h-2 w-5" /></div>
            </div>
          </div>
          <div
            v-else-if="!filtered.length && !error"
            class="accounts-list rounded-xl border border-dashed bg-card p-8 text-center text-muted-foreground"
          >
            {{ search ? t('externalCustomers.noResults') : t('externalCustomers.empty') }}
          </div>
          <div v-else-if="filtered.length" ref="listEl" class="accounts-list overflow-hidden rounded-xl border bg-card">
            <section v-for="parent in visibleParents" :key="parent.id" class="border-b last:border-b-0">
              <div
                class="account-row group flex items-center gap-2"
                :class="{ 'row-open': expanded.has(parent.id), 'row-selected': selected.includes(parent.id) }"
              >
                <input
                  v-if="!parent.uzi_erp_archived"
                  v-model="selected"
                  type="checkbox"
                  class="h-4 w-4 shrink-0 accent-primary"
                  :value="parent.id"
                  :aria-label="parent.account_name"
                />
                <button
                  class="account-toggle flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
                  :aria-expanded="expanded.has(parent.id)"
                  @click="toggle(parent.id)"
                >
                  <ChevronDown
                    class="h-4 w-4 shrink-0 transition-transform"
                    :class="{ '-rotate-90': !expanded.has(parent.id) }"
                  />
                  <span class="min-w-0">
                    <span class="block break-words text-sm font-semibold">{{ parent.account_name }}</span>
                    <span class="block text-xs text-muted-foreground">
                      <template v-if="categoryName(parent) !== parent.account_name">
                        {{ categoryName(parent) }} ·
                      </template>
                      {{ children(parent.id).length }} {{ t('admin.accounts.subsUnit') }}
                    </span>
                    <span v-if="!ready && !failed && !parent.uzi_erp_archived" class="block py-0.5 lg:hidden">
                      <Skeleton class="h-3 w-24 max-w-full" />
                    </span>
                    <span
                      v-else-if="ready && !failed && !parent.uzi_erp_archived"
                      class="block text-xs text-primary lg:hidden"
                    >
                      {{ t('usage.online') }} {{ usageStats[parent.id].online }} · {{ t('usage.week') }}
                      {{ usageStats[parent.id].active }}/{{ usageStats[parent.id].total }}
                    </span>
                  </span>
                  <span
                    v-if="ready && !failed && !parent.uzi_erp_archived"
                    class="account-metrics ml-auto hidden min-w-0 flex-wrap justify-end gap-x-4 text-xs text-muted-foreground lg:flex"
                  >
                    <span>
                      {{ t('usage.total') }}
                      <b>{{ usageStats[parent.id].total }}</b>
                    </span>
                    <span class="text-primary">{{ t('usage.online') }} {{ usageStats[parent.id].online }}</span>
                    <span>
                      {{ t('usage.week') }} {{ usageStats[parent.id].active }} · {{ usageStats[parent.id].rate }}%
                    </span>
                    <span>
                      {{
                        usageStats[parent.id].last
                          ? new Date(usageStats[parent.id].last!).toLocaleString(numberLocale, {
                              dateStyle: 'short',
                              timeStyle: 'short',
                              timeZone: 'Asia/Tashkent',
                            })
                          : '—'
                      }}
                    </span>
                  </span>
                </button>
                <Badge :variant="parent.status === 'active' ? 'secondary' : 'outline'">
                  {{ parent.status === 'active' ? t('usage.enabled') : t('admin.accounts.inactive') }}
                </Badge>
                <DropdownMenuRoot
                  v-if="!parent.uzi_erp_archived"
                  :open="rowMenu === parent.id"
                  @update:open="rowMenu = $event ? parent.id : ''"
                >
                  <DropdownMenuTrigger
                    data-row-menu
                    :aria-label="t('externalCustomers.actions', { name: parent.account_name })"
                    class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted"
                  >
                    <MoreHorizontal class="h-5 w-5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent
                      v-bind="placement"
                      :side="sideways ? 'left' : 'bottom'"
                      :align="sideways ? 'center' : 'end'"
                      :side-offset="5"
                      @close-auto-focus="onCloseAutoFocus"
                      class="menu-surface max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain min-w-44 p-1"
                    >
                      <DropdownMenuItem class="menu-option md:min-h-11" @select="editLogin(parent)">
                        {{ t('externalCustomers.loginSettings') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        v-if="canInspect && parent.status === 'active'"
                        class="menu-option md:min-h-11"
                        @select="inspectTarget = parent"
                      >
                        {{ t('inspection.title') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem class="menu-option md:min-h-11" @select="editStock(parent)">
                        {{ t('admin.accounts.menuAssign') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem class="menu-option md:min-h-11" @select="resetLogin(parent)">
                        {{ t('child.reset') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem class="menu-option md:min-h-11" @select="openInvite(parent)">
                        {{ t('admin.accounts.menuInvite') }}
                      </DropdownMenuItem>
                      <DropdownMenuItem class="menu-option md:min-h-11" @select="openReset(parent)">
                        {{ t('admin.accounts.menuReset') }}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenuRoot>
              </div>
              <div v-if="expanded.has(parent.id)" class="account-children border-t bg-muted/10 px-3 sm:px-4">
                <div class="ml-4 divide-y border-l border-border/80 pl-3 sm:ml-6 sm:pl-4">
                  <div
                    v-for="sub in children(parent.id)"
                    :key="sub.id"
                    class="child-account flex flex-wrap items-center gap-2 py-3"
                  >
                    <div class="min-w-0 flex-1 basis-40">
                      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span class="min-w-0 break-words text-sm font-medium">{{ sub.account_name }}</span>
                        <span v-if="sub.inn && sub.inn !== '-'" class="whitespace-nowrap text-xs text-muted-foreground">
                          {{ t('admin.accounts.subInnLabel') }} {{ sub.inn }}
                        </span>
                      </div>
                      <div
                        v-if="sub.account_type !== '2_cash' && !sub.uzi_erp_archived"
                        class="mt-1 space-y-1 text-xs leading-relaxed break-words"
                      >
                        <p>
                          <span class="text-muted-foreground">{{ t('funds.company') }} ·</span>
                          {{ sub.contract_company || '—' }}
                        </p>
                        <p>
                          <span class="text-muted-foreground">{{ t('funds.contract') }} ·</span>
                          {{ sub.contract_no || '—' }}
                          <span v-if="sub.contract_no && sub.contract_date" class="text-muted-foreground">
                            · {{ sub.contract_date }}
                          </span>
                        </p>
                      </div>
                    </div>
                    <Button
                      v-if="!sub.uzi_erp_archived && sub.status === 'active'"
                      variant="outline"
                      size="sm"
                      @click="openInvite(sub)"
                    >
                      {{ t('admin.accounts.menuInvite') }}
                    </Button>
                    <Button
                      v-if="canInspect && sub.status === 'active' && !sub.uzi_erp_archived"
                      size="sm"
                      variant="outline"
                      @click="inspectTarget = sub"
                    >
                      {{ t('inspection.title') }}
                    </Button>
                    <Button v-if="sub.user_id" size="sm" variant="outline" @click="resetLogin(sub)">
                      {{ t('child.reset') }}
                    </Button>
                    <Badge class="child-state" :variant="sub.status === 'active' ? 'secondary' : 'outline'">
                      {{ sub.status === 'active' ? t('admin.accounts.active') : t('admin.accounts.inactive') }}
                    </Badge>
                    <Button
                      v-if="!sub.uzi_erp_archived && sub.status === 'active'"
                      size="sm"
                      variant="outline"
                      :aria-expanded="priceAccount === sub.id"
                      :aria-controls="`account-price-${sub.id}`"
                      @click="priceAccount = priceAccount === sub.id ? null : sub.id"
                    >
                      {{ t('pricing.mappingTitle') }}
                    </Button>
                    <Button
                      v-if="!sub.uzi_erp_archived"
                      size="icon"
                      variant="ghost"
                      :disabled="saving"
                      class="child-main"
                      :aria-pressed="sub.is_main"
                      :aria-label="t('admin.accounts.setMain')"
                      @click="setMain(parent.id, sub.id)"
                    >
                      <Star class="h-4 w-4" :class="{ 'fill-amber-400 text-amber-500': sub.is_main }" />
                    </Button>
                    <div
                      v-if="priceAccount === sub.id && !sub.uzi_erp_archived && sub.status === 'active'"
                      :id="`account-price-${sub.id}`"
                      class="w-full rounded-lg border bg-background p-3 sm:p-4"
                    >
                      <AccountPriceDetails
                        :key="sub.id"
                        :data="pricing"
                        :account-id="sub.id"
                        :exchange-rate="exchangeRate"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <nav
            v-if="!isMobile && pageCount > 1"
            class="accounts-pagination flex items-center justify-center gap-1"
            :aria-label="t('externalCustomers.pagination')"
          >
            <Button
              variant="outline"
              size="icon"
              :disabled="page <= 1"
              :aria-label="t('externalCustomers.previous')"
              @click="page--"
            >
              <ChevronLeft class="h-4 w-4" />
            </Button>
            <button
              v-for="n in pageLinks"
              :key="n"
              class="page-number"
              :aria-current="n === page ? 'page' : undefined"
              @click="page = n"
            >
              {{ n }}
            </button>
            <span class="text-xs text-muted-foreground tabular-nums px-2" aria-live="polite">
              {{ page }} / {{ pageCount }}
            </span>
            <Button
              variant="outline"
              size="icon"
              :disabled="page >= pageCount"
              :aria-label="t('externalCustomers.next')"
              @click="page++"
            >
              <ChevronRight class="h-4 w-4" />
            </Button>
          </nav>
        </template>
      </div>
    </div>
    <Dialog
      v-model:open="ratesOpen"
      :title="t('accountPricing.ratesTitle')"
      :description="t('accountPricing.ratesDescription')"
    >
      <table v-if="exchangeRates.length" class="w-full text-sm">
        <thead class="border-b text-muted-foreground">
          <tr>
            <th scope="col" class="py-2 text-left">{{ t('accountPricing.currency') }}</th>
            <th scope="col" class="px-2 text-right">{{ t('accountPricing.rate') }}</th>
            <th scope="col" class="pr-2 text-right">{{ t('accountPricing.change') }}</th>
            <th scope="col" class="text-right">{{ t('accountPricing.effectiveDate') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="rate in exchangeRates" :key="rate.currency">
            <th scope="row" class="py-3 text-left font-medium">
              {{ currencyName(rate.currency) }}
              <span class="text-xs text-muted-foreground">{{ rate.currency }}</span>
            </th>
            <td class="px-2 text-right tabular-nums">{{ fxFormat.format(rate.uzsPerUnit) }}</td>
            <td
              class="whitespace-nowrap pr-2 text-right tabular-nums"
              :class="{
                'text-green-700 dark:text-green-400': (rate.change ?? 0) > 0,
                'text-red-700 dark:text-red-400': (rate.change ?? 0) < 0,
              }"
            >
              {{ rate.change == null ? '—' : signedFx.format(rate.change) }}
            </td>
            <td class="whitespace-nowrap text-right tabular-nums">
              <time :datetime="rate.effectiveDate">{{ rate.effectiveDate }}</time>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else role="status" class="text-sm text-muted-foreground">
        {{ t(loading ? 'accountPricing.ratesLoading' : 'accountPricing.ratesUnavailable') }}
      </p>
      <div class="dialog-actions mt-4">
        <a
          class="mr-auto self-center text-sm text-muted-foreground underline"
          href="https://cbu.uz/en/arkhiv-kursov-valyut/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t('accountPricing.rateSource') }}
        </a>
        <Button variant="outline" @click="ratesOpen = false">{{ t('common.close') }}</Button>
      </div>
    </Dialog>
    <ParentEditDialog
      v-model:open="loginOpen"
      :target="target"
      :loading="saving"
      :server-error="dialogError"
      @submit="saveLogin"
    />
    <InventoryInspection
      v-if="canInspect && inspectTarget"
      :key="inspectTarget.id"
      :target="inspectTarget"
      @close="inspectTarget = null"
    />
    <AssignStockDialog
      v-model:open="stockOpen"
      :target="target"
      :stock-groups="stockList"
      :initial-codes="stockCodes"
      :apply-count="stockTargets.length"
      :loading="saving"
      :server-error="dialogError"
      @submit="saveStock"
    />
    <InviteDialog
      v-model:open="inviteOpen"
      :target="target"
      :inv-mgr="invites"
      :invite-result="inviteResult"
      :loading="saving"
      :server-error="dialogError"
      @generate="generateInvite"
      @fetch-history="history"
      @revoke="revoke"
    />
    <ResetPasswordDialog
      v-model:open="resetOpen"
      :target="target"
      :loading="saving"
      :temp-password="tempPassword"
      :server-error="dialogError"
      @generate="generatePassword"
    />
  </div>
</template>

<style scoped>
.accounts-admin-page {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  flex-direction: column;
  gap: 0.5rem;
  overflow: hidden;
}
.accounts-admin-page > header,
.accounts-admin-page > .form-error {
  flex: none;
}
.accounts-workspace {
  display: grid;
  min-height: 0;
  flex: 1 1 0%;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 0.5rem;
  overflow: hidden;
}
.accounts-sidebar {
  display: flex;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
}
.accounts-sidebar > div {
  flex: none;
}
.accounts-category-nav {
  min-height: 0;
  flex: 1 1 0%;
  flex-direction: row;
  overflow-x: auto;
  overflow-y: hidden;
}
.accounts-main {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 0.5rem;
  overflow: hidden;
}
.accounts-main > section,
.accounts-pagination {
  flex: none;
}
.accounts-list {
  min-height: 0;
  flex: 1 1 0%;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}
@media (min-width: 1024px) {
  .accounts-workspace {
    grid-template-columns: clamp(12rem, 15vw, 16rem) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .accounts-category-nav {
    flex-direction: column;
    overflow-x: hidden;
    overflow-y: auto;
  }
}
.category-item {
  flex-shrink: 0;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  min-height: 2.75rem;
  min-width: max-content;
  padding: 0.5rem 0.75rem;
  border-radius: 0.625rem;
  color: hsl(var(--muted-foreground));
  text-align: left;
  font-size: 0.875rem;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}
.category-item:not(.category-item-active):hover {
  background: hsl(var(--muted) / 0.65);
  color: hsl(var(--foreground));
}
.category-item-active {
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  font-weight: 600;
}
.category-item:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 1px;
}
.category-count {
  flex: none;
  min-width: 1.5rem;
  border-radius: 9999px;
  background: hsl(var(--muted) / 0.75);
  padding: 0.125rem 0.375rem;
  color: hsl(var(--muted-foreground));
  text-align: center;
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}
.category-item-active .category-count {
  background: hsl(var(--primary-foreground) / 0.16);
  color: inherit;
}
@media (min-width: 1024px) {
  .category-item {
    min-height: 2.125rem;
    padding: 0.25rem 0.5rem;
    width: 100%;
    min-width: 0;
  }
}

@media (max-width: 767px), (max-height: 560px) {
  .accounts-admin-page {
    overflow-y: auto;
    padding-bottom: 0.5rem;
  }
  .accounts-workspace {
    flex: none;
    grid-template-rows: auto;
  }
  .accounts-list {
    flex: none;
    /* Let gestures over rows scroll the outer page, including at list boundaries. */
    overflow: clip;
    overscroll-behavior: auto;
  }
}

.account-toolbar {
  padding: 0 2px;
  flex-wrap: wrap;
}
.account-toolbar > div:last-child {
  margin-left: auto;
  flex-wrap: wrap;
}
.account-tabs button[aria-pressed='true'] {
  font-weight: 650;
  background: hsl(var(--primary) / 0.11);
  color: hsl(var(--primary));
}
.account-tabs button[aria-pressed='false']:hover,
.page-number:hover {
  background: hsl(var(--muted));
  color: hsl(var(--foreground));
}
.accounts-admin-page input[type='checkbox'] {
  accent-color: hsl(var(--primary));
  cursor: pointer;
  border-radius: 4px;
}
.accounts-category-nav,
.accounts-list {
  scrollbar-width: thin;
  scroll-padding: 6px;
}
.category-item-active .activity-meter {
  background: hsl(var(--primary-foreground) / 0.25);
}
.category-item-active .activity-meter span {
  background: currentColor;
}
.account-row {
  padding: 3px 10px;
  border-inline-start: 3px solid transparent;
}
.account-row:hover,
.account-row:focus-within {
  background: hsl(var(--muted) / 0.65);
}
.account-row.row-open {
  background: hsl(var(--primary) / 0.06);
  border-inline-start-color: hsl(var(--primary) / 0.55);
}
.account-row.row-selected {
  background: hsl(var(--primary) / 0.12);
  border-inline-start-color: hsl(var(--primary));
}
.account-row:is(.row-open, .row-selected) .account-toggle > svg,
.account-row:is(.row-open, .row-selected) .account-toggle > span:first-of-type > span:first-child {
  color: hsl(var(--primary));
}
.account-children {
  background: hsl(var(--muted) / 0.3);
}
.account-metrics {
  font-variant-numeric: tabular-nums;
  align-items: center;
}
.account-row [data-row-menu][data-state='open'] {
  color: hsl(var(--primary));
  background: hsl(var(--primary) / 0.12);
}
.page-number {
  min-width: 34px;
  height: 34px;
  border-radius: 8px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.page-number[aria-current] {
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  font-weight: 600;
}
@media (prefers-reduced-motion: no-preference) {
  .account-tabs button,
  .account-row,
  .page-number,
  .account-row [data-row-menu] {
    transition:
      color 0.15s,
      background-color 0.15s,
      border-color 0.15s;
  }
  .account-children {
    animation: show-accounts 0.16s ease-out;
  }
  .category-item:active,
  .page-number:active {
    transform: scale(0.98);
  }
}
@keyframes show-accounts {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
}
@media (min-width: 1024px) {
  .accounts-sidebar > div:first-child {
    min-height: 42px;
  }
  .account-filter {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .account-filter > div:first-child {
    display: contents;
  }
  .account-filter > div:last-child {
    flex: 1 1 250px;
    margin: 0;
    order: 1;
  }
  .account-filter > div > label {
    order: 2;
  }
  .account-filter > div > div.tabular-nums {
    order: 3;
    width: 100%;
  }
  .account-row .account-toggle,
  .account-row [data-row-menu] {
    min-height: 40px;
  }
  .account-row [data-row-menu] {
    width: 36px;
    height: 36px;
  }
  .accounts-pagination button {
    height: 34px;
    min-height: 34px;
  }
}
@media (min-width: 1350px) {
  .account-metrics {
    display: grid;
    grid-template-columns: minmax(7rem, auto) minmax(5rem, auto) minmax(10rem, auto) 9rem;
    text-align: end;
  }
}
@media (max-width: 1023px) {
  .activity-meter {
    display: none;
  }
  .accounts-category-nav {
    scroll-snap-type: x proximity;
  }
  .category-item {
    scroll-snap-align: start;
    min-height: 40px;
    padding: 5px 10px;
    font-size: 13px;
  }
  .accounts-sidebar {
    min-height: 50px;
  }
}
@media (max-width: 767px) {
  .account-toolbar {
    gap: 4px;
  }
  .account-toolbar > div:first-child {
    flex: 1 1 80px;
  }
  .account-toolbar > div:last-child {
    gap: 2px;
  }
  .account-row {
    padding: 6px 5px;
    gap: 5px;
  }
  .account-toggle {
    gap: 4px;
  }
  .account-filter {
    padding: 6px 9px;
  }
  .account-filter > div:first-child {
    gap: 2px 8px;
  }
  .accounts-main,
  .accounts-workspace,
  .accounts-admin-page {
    gap: 6px;
  }
}

@media (max-width: 767px) {
  .account-children {
    padding-inline: 8px;
  }
  .account-children > div {
    margin-left: 6px;
    padding-left: 8px;
  }
  .child-account {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    position: relative;
  }
  .child-account > div {
    grid-column: 1/-1;
    overflow-wrap: anywhere;
  }
  .child-account > div:first-child {
    padding-right: 66px;
    min-height: 62px;
  }
  .child-account .child-state,
  .child-account .child-main {
    position: absolute;
    right: 0;
  }
  .child-account .child-state {
    top: 10px;
    max-width: 66px;
    white-space: normal;
    text-align: center;
  }
  .child-account .child-main {
    top: 32px;
  }
  .child-account > button:not(.child-main) {
    width: 100%;
    height: auto;
    min-height: 40px;
    padding: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
</style>

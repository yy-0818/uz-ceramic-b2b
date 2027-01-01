<script setup lang="ts">
import { pageSection } from '@/components/ui/pageSection'
import ReviewInbox from './finance/ReviewInbox.vue'
import TradeSummary from './trade/TradeSummary.vue'
import { computed, h, inject, ref, watch, onBeforeUnmount } from 'vue'
import { useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useMediaQuery, useElementSize, useTimeoutFn } from '@vueuse/core'
import {
  UserRound,
  Loader2,
  Pin,
  LayoutGrid,
  Check,
  SlidersHorizontal,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  FileText,
  Star,
  ChartColumn,
  Landmark,
  MessagesSquare,
  Warehouse,
  ListChecks,
  Truck,
  Smartphone,
  House,
} from 'lucide-vue-next'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { provideDeskRefresh } from '@/composables/useDeskRefresh'
import { useDeskUpdates } from '@/composables/useDeskUpdates'
import { confirmAction } from '@/composables/useFeedback'
import { homeOptions, loginHome, saveLoginHome } from '@/lib/loginHome'
import { MOBILE_NAV_SLOTS, saveMobileNav } from '@/lib/mobileNav'
import { allows, permittedHome } from '@/lib/staffPermissions'
import { homeByRole } from '@/router/navigation'
import { supabase } from '@/lib/supabase'
import { deskKey } from '@/lib/desk'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import QueuePanel from './workspace/QueuePanel.vue'
import WorkspaceSkeleton from './workspace/WorkspaceSkeleton.vue'
import WorkspaceOrders from './WorkspaceOrders.vue'
import { labels, layoutFor, usePreferences, type Block, type Layout, type Module } from './workspace/preferences'
import { effectiveSplit } from './workspace/layoutEditor'
const LayoutPreview = pageSection(() => import('./workspace/LayoutPreview.vue'))
const ShortcutPicker = pageSection(() => import('./workspace/ShortcutPicker.vue'))
const LayoutEditor = pageSection(() => import('./workspace/LayoutEditor.vue'))
const CustomerBookmarks = pageSection(
  () => import('./CustomerBookmarks.vue'),
  () => h(WorkspaceSkeleton, { panel: 'bookmarks' }),
)
const MessageLinks = pageSection(
  () => import('./workspace/MessageLinks.vue'),
  () => h(WorkspaceSkeleton, { panel: 'messages', links: has('/chat') && has('/notifications') ? 2 : 1 }),
)
const OrderExceptions = pageSection(
  () => import('./workspace/OrderExceptions.vue'),
  () => h(WorkspaceSkeleton, { panel: 'header' }),
)
const icons = {
  recent: FileText,
  pins: Pin,
  analysis: ChartColumn,
  balance: Landmark,
  messages: MessagesSquare,
  tools: Warehouse,
  favorites: Star,
  finder: LayoutGrid,
  tasks: ListChecks,
  progress: Truck,
}
const { items, name, unread, mobile, mobileDefaults } = inject(deskKey)!
const { appUser, account, canManageStaff } = useAuth()
const { t, locale } = useI18n()
const route = useRoute()
const narrow = useMediaQuery('(max-width: 767px)')
const device = computed(() => (narrow.value ? 'mobile' : 'desktop'))
// The draft belongs to the layout that was opened, even if a rotation crosses the breakpoint.
const editingDevice = ref<'mobile' | 'desktop' | null>(null)
const editing = computed(() => editingDevice.value !== null)
const editMobile = computed(() => (editingDevice.value ?? device.value) === 'mobile')
const el = ref<HTMLElement>()
const { width } = useElementSize(el)
const uid = computed(() => appUser.value?.id ?? '')
const { value: settings, busy, problem, localError, load, save, retry } = usePreferences(uid)
const admin = computed(() => appUser.value?.role === 'admin')
const child = computed(() => appUser.value?.role === 'customer' && !!account.value?.parent_id)
const parent = computed(() => appUser.value?.role === 'customer' && !!account.value && !child.value)
const customer = computed(() => ['customer', 'fin_customer'].includes(appUser.value?.role ?? '') && !!account.value)
const available = computed(() => items.value.filter((i) => i.to !== '/workspace'))
const has = (path: string) => available.value.some((i) => i.to === path)
const tools = computed(() => available.value.filter((i) => ['/inventory', '/receipts', '/prices'].includes(i.to)))
const ids = computed<Module[]>(() => {
  const orders = has('/orders')
  const out: Module[] = []
  if (orders && (admin.value || parent.value)) out.push('tasks')
  if (appUser.value?.role === 'fin_customer' && has('/finance/balances')) out.push('balance')
  if (editMobile.value && parent.value) out.unshift('pins')
  else out.push('pins')
  if (orders && customer.value) out.push('progress')
  if (orders) out.push('recent')
  if (customer.value && has('/catalog')) out.push('favorites')
  if (has('/chat') || has('/notifications')) out.push('messages')
  if (tools.value.length) out.push('tools')
  if (has('/finance/balances') && !out.includes('balance')) out.push('balance')
  if (orders && customer.value) out.push('analysis')
  if (has('/catalog')) out.push('finder')
  return out
})
const identity = computed(() =>
  JSON.stringify([
    uid.value,
    appUser.value?.role,
    appUser.value?.is_clerk,
    appUser.value?.is_super_admin,
    appUser.value?.staff_permissions,
    account.value?.id,
    account.value?.parent_id,
    account.value?.can_view_prices,
    account.value?.can_view_balance,
  ]),
)
const layout = computed(() => layoutFor(ids.value, narrow.value, settings.value[device.value]))
const home = ref(''),
  homeError = ref(false),
  storageError = ref(false)
const draft = ref<string[]>(),
  navDraft = ref<string[] | null>(),
  navLabels = ref(false),
  work = ref<Layout>(layout.value)
const navSelection = computed(() =>
  navDraft.value === null ? mobileDefaults.value : (navDraft.value ?? mobile.value.paths),
)
function toggleNav(path: string) {
  const list = navSelection.value
  navDraft.value = list.includes(path) ? list.filter((p) => p !== path) : [...list, path].slice(0, MOBILE_NAV_SLOTS)
}
function resetNav() {
  navDraft.value = null
  navLabels.value = false
}
const defaultPins = computed(() =>
  appUser.value?.is_clerk
    ? ['/catalog', '/inventory', '/prices', '/orders']
    : admin.value
      ? ['/orders', '/admin/accounts', '/inventory', '/finance']
      : appUser.value?.role === 'fin_customer'
        ? ['/finance/balances', '/orders', '/prices', '/chat']
        : parent.value
          ? ['/catalog', '/orders', '/inventory', '/finance/balances']
          : ['/catalog', '/orders', '/receipts', '/chat'],
)
const pinPaths = computed(() => (editing.value ? draft.value : settings.value.pins) ?? defaultPins.value)
const pins = computed(() =>
  available.value
    .filter((i) => pinPaths.value.includes(i.to))
    .sort((a, b) => pinPaths.value.indexOf(a.to) - pinPaths.value.indexOf(b.to)),
)
const pinMore = ref(false)
const homes = computed(() => (appUser.value ? homeOptions(appUser.value) : []))
const defaultHome = computed(() => {
  const user = appUser.value
  const path = user ? permittedHome(user, homeByRole(user.role)) : ''
  return items.value.find((item) => item.to === path)?.name
})
const editPanels = computed(() => [
  { id: 'pins', label: 'desk.pins', icon: Pin },
  ...(editMobile.value ? [{ id: 'nav', label: 'desk.bottomNav', icon: Smartphone }] : []),
  { id: 'blocks', label: 'desk.layout', icon: LayoutGrid },
  ...(homes.value.length ? [{ id: 'home', label: 'desk.startPage', icon: House }] : []),
])
const panel = ref('pins')
const showPreview = computed(() => !editMobile.value && !narrow.value)
const pinBlock = computed(() => work.value.blocks.find((b) => b.id === 'pins'))
const navLinks = computed(() =>
  navSelection.value.flatMap((path) => available.value.filter((item) => item.to === path)),
)

function toggle(path: string) {
  const paths = pinPaths.value
  draft.value = paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path]
}
function movePin(i: number, j: number) {
  const paths = pins.value.map((p) => p.to)
  if (!paths[i] || !paths[j]) return
  paths.splice(j, 0, ...paths.splice(i, 1))
  draft.value = [...paths, ...pinPaths.value.filter((p) => !has(p))]
}
const directory = computed(() => {
  const links = [...available.value]
  if (canManageStaff.value || appUser.value?.edit_staff)
    links.push({ name: t('staff.title'), to: '/settings/staff', icon: UserRound })
  if (canManageStaff.value)
    links.push(
      { name: t('staff.permissions'), to: '/settings/permissions', icon: SlidersHorizontal },
      { name: t('testCustomer.title'), to: '/settings/test-customers', icon: Check },
    )
  const groups = [
    ['staff.stockGroup', ['/catalog', '/showroom', '/inventory', '/receipts', '/prices', '/admin/products']],
    ['navTrade', ['/purchase', '/sales', '/orders', '/finance', '/finance/balances']],
    ['staff.teamGroup', ['/admin/accounts', '/admin/assign', '/chat', '/notifications']],
    ['nav.settings', []],
  ] as [string, string[]][]
  return groups
    .map(([title, paths]) => ({
      title,
      links: links.filter((i) => (paths.length ? paths.includes(i.to) : i.to.startsWith('/settings'))),
    }))
    .filter((g) => g.links.length)
})
const taskCount = ref<number | null>(null),
  updated = ref(''),
  pulling = ref(false)
const { tick, cancel: cancelUpdates, orderChanged } = useDeskUpdates(pulling, editing)
const updatedLabel = computed(() => {
  if (!updated.value) return ''
  const time = new Date(updated.value).toLocaleTimeString(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Tashkent',
  })
  return t('desk.updated') + ' ' + time
})
function summary(n: number | null, at: string) {
  taskCount.value = n
  if (!pulling.value || !at) updated.value = at
}
const full = computed(() =>
  route.query.view === 'tasks' && ids.value.includes('tasks')
    ? 'tasks'
    : route.query.view === 'progress' && ids.value.includes('progress')
      ? 'progress'
      : '',
)
const collapsed = ref<Partial<Record<Module, boolean>>>({})
const fold = (id: Module) => collapsed.value[id] ?? layout.value.blocks.find((b) => b.id === id)?.fold ?? false
const taskHidden = computed(() => layout.value.blocks.find((b) => b.id === 'tasks')?.hidden)
const teamNewest = ref(false)
watch(
  [full, () => route.query.newest],
  ([view, newest]) => {
    if (view === 'tasks' && admin.value) teamNewest.value = newest === '1'
  },
  { immediate: true },
)
const directoryOpen = ref(false)
const shownPins = computed(() => pins.value.slice(0, pinMore.value ? undefined : 4))
const shownTools = computed(() => {
  if (!narrow.value || fold('pins') || layout.value.blocks.find((b) => b.id === 'pins')?.hidden) return tools.value
  return tools.value.filter((item) => !shownPins.value.includes(item))
})
function visibleBlocks(blocks: Block[], hasTools: boolean) {
  return blocks.filter((b) => !b.hidden && (b.id !== 'pins' || pins.value.length) && (b.id !== 'tools' || hasTools))
}
const visible = computed(() => visibleBlocks(layout.value.blocks, !!shownTools.value.length))
const previewBlocks = computed(() => {
  const compactTools = editMobile.value && !pinBlock.value?.hidden && !pinBlock.value?.fold
  const firstRow = pins.value.slice(0, 4)
  return visibleBlocks(
    work.value.blocks,
    tools.value.some((item) => !compactTools || !firstRow.includes(item)),
  )
})
const groupTasks = computed(
  () => admin.value && visible.value.some((b) => b.id === 'tasks' && (narrow.value || !b.right)),
)
const canFoldDirectory = computed(() => narrow.value && visible.value.length > 0)
const split = computed(() => (narrow.value ? 1 : effectiveSplit(layout.value.split, width.value, visible.value)))
const columns = computed(() =>
  split.value === 1 ? [visible.value] : [visible.value.filter((b) => !b.right), visible.value.filter((b) => b.right)],
)
const queueProps = computed(() => ({
  admin: admin.value,
  child: child.value,
  ship: allows(appUser.value, 'warehouse'),
  tick: tick.value,
  mobile: narrow.value,
  compact: layout.value.compact,
}))
const snapshot = () => ({
  layout: JSON.stringify(work.value),
  pins: JSON.stringify(draft.value),
  nav: JSON.stringify(navDraft.value),
  navLabels: navLabels.value,
  home: home.value,
})
const initial = ref(snapshot())
const dirty = computed(() => editing.value && JSON.stringify(snapshot()) !== JSON.stringify(initial.value))
function startEditing() {
  panel.value = 'pins'
  work.value = layoutFor(ids.value, narrow.value, layout.value)
  home.value = appUser.value ? loginHome(appUser.value) : ''
  homeError.value = storageError.value = false
  draft.value = settings.value.pins?.slice()
  navDraft.value = undefined
  navLabels.value = mobile.value.showLabels
  initial.value = snapshot()
  editingDevice.value = device.value
}
function closeEditor() {
  editingDevice.value = null
  draft.value = undefined
  navDraft.value = undefined
  navLabels.value = false
  home.value = ''
  homeError.value = storageError.value = false
  work.value = layoutFor(ids.value, narrow.value)
  initial.value = snapshot()
}
function commitEditing() {
  const target = editingDevice.value
  if (!appUser.value || !target) return
  const now = snapshot()
  homeError.value = now.home !== initial.value.home && !saveLoginHome(appUser.value, home.value)
  if (homeError.value) return
  try {
    if (target === 'mobile' && (navDraft.value !== undefined || now.navLabels !== initial.value.navLabels))
      saveMobileNav(uid.value, navDraft.value, navLabels.value)
  } catch {
    storageError.value = true
    return
  }
  if (now.layout !== initial.value.layout || now.pins !== initial.value.pins) void save(target, work.value, draft.value)
  closeEditor()
  collapsed.value = {}
  pinMore.value = false
}
function mayDiscard() {
  return (
    !dirty.value ||
    confirmAction({
      title: t('desk.discard'),
      description: t('desk.unsaved'),
      confirmText: t('desk.dropChanges'),
      cancelText: t('desk.continueEditing'),
      hideHint: true,
      destructive: true,
    })
  )
}
async function cancelEditing() {
  const owner = identity.value
  if ((await mayDiscard()) && owner === identity.value) closeEditor()
}
onBeforeRouteLeave(() => mayDiscard())
onBeforeRouteUpdate((to, from) => to.query.view === from.query.view || mayDiscard())
watch(dirty, (active, _, cleanup) => {
  if (!active) return
  function warn(event: BeforeUnloadEvent) {
    event.preventDefault()
    event.returnValue = true
  }
  window.addEventListener('beforeunload', warn)
  cleanup(() => window.removeEventListener('beforeunload', warn))
})
watch(
  identity,
  () => {
    teamNewest.value = false
    closeEditor()
  },
  { flush: 'sync' },
)
watch([identity, device], () => {
  collapsed.value = {}
  pinMore.value = false
  directoryOpen.value = false
  summary(null, '')
})
watch(full, () => {
  closeEditor()
  window.scrollTo(0, 0)
})
watch([identity, device, full], cancelUpdates, { flush: 'sync' })
const { refreshPanels, hasPanelFailures } = provideDeskRefresh(narrow)
async function manualRefresh() {
  if (pulling.value || editing.value) return false
  const user = identity.value
  const view = full.value
  pulling.value = true
  try {
    // Never write a pending layout or resolve an editing conflict on a pull.
    if (!view && problem.value === 'syncError' && !settings.value.pending && !busy.value) await load()
    if (identity.value !== user || full.value !== view || editing.value) return false
    const ok = await refreshPanels()
    if (!ok || identity.value !== user || full.value !== view || (!view && problem.value)) return false
    updated.value = new Date().toISOString()
    return true
  } finally {
    pulling.value = false
  }
}
const feedback = ref<'refreshing' | 'done' | 'failed'>()
const slow = ref(false)
const waiting = useTimeoutFn(() => (slow.value = true), 2500, { immediate: false })
const feedbackText = computed(() => {
  if (!feedback.value) return ''
  if (feedback.value === 'refreshing' && slow.value) return t('desk.refreshSlow')
  return t('desk.pullRefresh.' + feedback.value)
})
const refreshLabel = computed(() => t(feedback.value === 'failed' ? 'desk.retryRefresh' : 'common.refresh'))
const incomplete = computed(() => hasPanelFailures.value || !!problem.value)
watch(incomplete, (pending) => {
  if (!pending && feedback.value === 'failed') clearFeedback()
})
const dismiss = useTimeoutFn(() => (feedback.value = undefined), 1800, { immediate: false })
function clearFeedback() {
  dismiss.stop()
  waiting.stop()
  slow.value = false
  feedback.value = undefined
}
watch([identity, device, editing, full], clearFeedback)
onBeforeUnmount(clearFeedback)
async function refreshDesktop() {
  if (busy.value || pulling.value) return
  clearFeedback()
  feedback.value = 'refreshing'
  waiting.start()
  const success = await manualRefresh().catch(() => undefined)
  waiting.stop()
  // The result belongs only to the desktop view that requested it.
  if (feedback.value !== 'refreshing') return
  // A panel can recover independently while a slower read is still in flight.
  feedback.value = success ? 'done' : incomplete.value || success === undefined ? 'failed' : undefined
  if (success) dismiss.start()
}
watch(
  [identity, () => has('/orders')],
  (_, __, cleanup) => {
    if (!uid.value || !has('/orders')) return
    let active = true
    const stream = supabase
      .channel('desk-orders-' + uid.value)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        if (active) orderChanged()
      })
      .subscribe()
    cleanup(() => {
      active = false
      void stream.unsubscribe()
    })
  },
  { immediate: true },
)

onPageRefresh(manualRefresh, { context: 'desk', when: () => !editing.value })
</script>
<template>
  <div
    ref="el"
    class="desk mx-auto max-w-[1480px] space-y-3 pb-5 [overflow-wrap:anywhere]"
    :class="{ dense: !editing && layout.compact, 'is-editing': editing }"
    :key="identity"
  >
    <QueuePanel v-if="full" :key="full" v-bind="queueProps" full :progress="full === 'progress'" />
    <template v-else>
      <ReviewInbox
        v-if="has('/finance') || has('/finance/balances')"
        :key="identity"
        :path="admin ? '/finance' : '/finance/balances'"
      />
      <div v-if="editing" class="edit-bar sticky z-20 bg-background py-1 flex items-center gap-2">
        <h1 class="mr-auto min-w-0 font-semibold leading-tight">
          {{ t('desk.customize') }}
          <span v-if="editingDevice !== device" class="block text-xs text-muted-foreground">
            {{ t(editMobile ? 'desk.mobile' : 'desk.desktop') }}
          </span>
        </h1>
        <Button variant="ghost" class="px-2" @click="cancelEditing">{{ t('common.cancel') }}</Button>
        <Button class="px-3" @click="commitEditing">
          <Check class="size-4" />
          {{ t('common.done') }}
        </Button>
      </div>
      <div v-else class="desk-header flex items-center gap-2 max-md:flex-wrap md:gap-3">
        <UserRound class="size-9 shrink-0 rounded-xl p-2 bg-accent text-primary max-[359px]:hidden" />
        <div class="flex-1 min-w-20 md:min-w-0">
          <h1 class="font-semibold md:text-lg md:leading-6">{{ name }}</h1>
          <p v-if="narrow && updated" class="text-xs text-muted-foreground">{{ updatedLabel }}</p>
        </div>
        <RouterLink
          v-if="ids.includes('tasks') && taskHidden"
          to="/workspace?view=tasks"
          class="desk-tasks text-primary bg-accent rounded-xl p-2 text-sm"
        >
          {{ t(parent ? 'desk.mine' : 'desk.tasks') }} · {{ taskCount ?? '—' }}
        </RouterLink>
        <div v-if="!narrow" class="desk-feedback text-xs lg:w-56 lg:shrink-0 lg:text-right">
          <span
            role="status"
            aria-atomic="true"
            class="font-medium"
            :class="feedback === 'failed' ? 'text-destructive' : 'text-primary'"
          >
            {{ feedbackText }}
          </span>
          <p v-if="updated && !feedback" class="text-muted-foreground tabular-nums">{{ updatedLabel }}</p>
        </div>
        <Button
          v-if="!narrow"
          variant="ghost"
          size="icon"
          class="desk-refresh shrink-0 aria-busy:cursor-wait"
          :class="
            feedback === 'failed'
              ? 'text-destructive bg-destructive/10'
              : feedback
                ? 'text-primary'
                : 'text-muted-foreground'
          "
          :aria-label="refreshLabel"
          :title="refreshLabel"
          :aria-busy="pulling || undefined"
          :aria-disabled="pulling || undefined"
          :disabled="busy && !pulling"
          @click="refreshDesktop"
        >
          <Loader2 v-if="pulling" class="size-4 motion-safe:animate-spin" aria-hidden="true" />
          <Check v-else-if="feedback === 'done'" class="size-4" aria-hidden="true" />
          <RefreshCw v-else class="size-4" aria-hidden="true" />
        </Button>
        <Button
          :variant="narrow ? 'ghost' : 'outline'"
          class="min-h-11 max-md:px-2 max-md:text-primary"
          :disabled="busy || pulling || !!(settings.pending && settings.pending !== device)"
          @click="startEditing"
        >
          <SlidersHorizontal class="size-4" />
          {{ t('common.edit') }}
        </Button>
      </div>
      <div
        v-if="problem || localError || storageError || homeError"
        role="alert"
        class="flex items-center flex-wrap gap-2 text-sm bg-muted rounded-xl p-3"
      >
        <span>{{ t(problem ? 'desk.' + problem : 'desk.storage') }}</span>
        <template v-if="problem && !editing">
          <Button v-if="problem === 'conflict'" variant="outline" :disabled="busy" @click="load">
            {{ t('desk.cloud') }}
          </Button>
          <Button v-if="!narrow || settings.pending" variant="outline" :disabled="busy" @click="retry">
            {{ t(problem === 'conflict' ? 'desk.overwrite' : narrow ? 'common.save' : 'common.refresh') }}
          </Button>
        </template>
      </div>
      <div
        v-if="editing"
        class="edit grid gap-4 items-start"
        :class="showPreview ? 'with-preview' : 'max-w-3xl mx-auto w-full'"
      >
        <div class="min-w-0 space-y-3">
          <div
            class="edit-sections grid gap-1.5"
            :class="{ 'phone-sections': editMobile }"
            role="group"
            :aria-label="t('desk.customize')"
          >
            <button
              v-for="entry in editPanels"
              :key="entry.id"
              :data-editor="entry.id"
              class="flex gap-2 items-center justify-center min-h-11 rounded-xl px-2 py-1.5 text-sm font-medium bg-card border text-muted-foreground hover:border-primary/50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              :aria-pressed="panel === entry.id"
              @click="panel = entry.id"
            >
              <component :is="entry.icon" class="size-4 shrink-0" />
              <span class="min-w-0">{{ t(entry.label) }}</span>
            </button>
          </div>
          <Card v-if="panel === 'pins'" class="px-3 pb-3 md:px-5 md:pb-5">
            <div v-if="pinBlock?.hidden" class="flex items-center justify-between gap-2 text-sm pt-2">
              {{ t('desk.pinHidden') }}
              <Button variant="outline" size="sm" @click="pinBlock.hidden = false">{{ t('desk.show') }}</Button>
            </div>
            <ShortcutPicker
              :available="available"
              :selected="pins"
              :navigation="false"
              @toggle="toggle"
              @move="movePin"
              @reset="draft = undefined"
            />
          </Card>
          <Card v-else-if="panel === 'nav' && editMobile" class="px-3 pb-3">
            <ShortcutPicker
              v-model:show-labels="navLabels"
              :available="available"
              :selected="navLinks"
              navigation
              @toggle="toggleNav"
              @set-navigation="navDraft = $event"
              @reset="resetNav"
              @clear="navDraft = []"
            />
          </Card>
          <KeepAlive>
            <Card v-if="panel === 'blocks'" id="desk-blocks" class="p-3 md:p-5">
              <LayoutEditor
                v-model:layout="work"
                :mobile="editMobile"
                :customer="customer"
                :parent="parent"
                :width="width"
                :visible="previewBlocks"
                @reset="work = layoutFor(ids, editMobile)"
              />
            </Card>
          </KeepAlive>
          <Card v-if="panel === 'home' && homes.length" id="desk-home" class="p-3 md:p-5 space-y-3">
            <h2 class="text-sm font-semibold">{{ t('gallery.home') }}</h2>
            <div class="grid gap-2" role="group" :aria-label="t('gallery.home')">
              <button
                v-for="path in ['', ...homes]"
                :key="path"
                class="min-h-12 flex items-center gap-3 border rounded-xl p-3 text-sm text-left aria-pressed:bg-accent aria-pressed:text-primary aria-pressed:border-primary/40"
                :aria-pressed="home === path"
                @click="home = path"
              >
                <component :is="items.find((item) => item.to === path)?.icon ?? House" class="size-5 shrink-0" />
                <span>
                  {{ t(path === '/workspace' ? 'desk.title' : path ? 'nav.catalog' : 'gallery.default') }}
                  <span v-if="!path && defaultHome" class="text-muted-foreground">· {{ defaultHome }}</span>
                </span>
                <Check v-if="home === path" class="size-4 ml-auto" />
              </button>
            </div>
          </Card>
        </div>
        <LayoutPreview
          v-if="showPreview && panel !== 'home'"
          v-model:layout="work"
          :visible="previewBlocks"
          :width="width"
          :parent="parent"
          :icons="icons"
          :pins="pins.slice(0, 4)"
        />
      </div>
      <template v-else>
        <OrderExceptions v-if="admin && has('/orders') && !groupTasks" :tick="tick" />
        <QueuePanel
          v-if="ids.includes('tasks') && taskHidden"
          v-bind="queueProps"
          summary-only
          :full="false"
          :progress="false"
          @summary="summary"
        />
        <div
          v-if="visible.length"
          class="grid gap-3 items-start md:gap-4"
          :class="
            split === 1
              ? 'grid-cols-1'
              : split === 2
                ? 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'
                : 'grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
          "
        >
          <div v-for="(column, index) in columns" :key="index" class="desk-column space-y-3 min-w-0 md:space-y-4">
            <section
              v-for="b in column"
              :key="b.id"
              :class="[
                b.id,
                {
                  'task-pair': b.id === 'tasks' && groupTasks,
                  secondary: !['tasks', 'pins', 'recent', 'progress'].includes(b.id),
                },
              ]"
            >
              <OrderExceptions v-if="b.id === 'tasks' && groupTasks" :tick="tick" />
              <QueuePanel
                v-if="b.id === 'tasks' || (b.id === 'progress' && !fold(b.id))"
                v-bind="queueProps"
                v-model:team-newest="teamNewest"
                :folded="fold(b.id)"
                :progress="b.id === 'progress'"
                :full="false"
                @toggle="collapsed[b.id] = !fold(b.id)"
                @summary="
                  (n, at) => {
                    if (b.id === 'tasks') summary(n, at)
                    else if (!ids.includes('tasks') && !pulling) updated = at
                  }
                "
              />
              <Card v-else class="overflow-hidden">
                <div class="flex items-center gap-2 pr-3">
                  <button
                    class="heading min-w-0 flex-1 flex items-center gap-2 px-3 py-3 text-left font-semibold text-sm"
                    :aria-expanded="!fold(b.id)"
                    @click="collapsed[b.id] = !fold(b.id)"
                  >
                    <component :is="icons[b.id]" class="size-4 text-primary" />
                    {{ t(labels[b.id]) }}
                    <component
                      :is="fold(b.id) ? ChevronDown : ChevronUp"
                      class="size-4 ml-auto shrink-0 text-muted-foreground"
                    />
                  </button>
                  <button
                    v-if="b.id === 'pins' && !fold(b.id) && pins.length > 4"
                    class="text-xs text-primary font-semibold shrink-0 max-w-[44%] min-h-11"
                    :aria-expanded="pinMore"
                    @click="pinMore = !pinMore"
                  >
                    {{ pinMore ? t('desk.fold') : t('desk.morePins', { n: pins.length - 4 }) }}
                  </button>
                  <RouterLink
                    v-if="b.id === 'recent'"
                    to="/orders"
                    class="text-xs text-primary font-semibold shrink-0 max-w-[44%] py-2"
                  >
                    {{ t('desk.all') }} ›
                  </RouterLink>
                </div>
                <template v-if="!fold(b.id)">
                  <div v-if="b.id === 'pins' || b.id === 'tools'" class="links grid gap-2 p-2 pt-0">
                    <RouterLink
                      v-for="item in b.id === 'pins' ? shownPins : shownTools"
                      :key="item.to"
                      :to="item.to"
                      class="shortcut"
                    >
                      <component :is="item.icon" class="size-5 shrink-0 text-primary" />
                      {{ item.name }}
                      <b v-if="item.to === '/chat' && unread" class="text-primary">{{ unread }}</b>
                    </RouterLink>
                  </div>
                  <WorkspaceOrders
                    v-else-if="b.id === 'recent' || b.id === 'analysis'"
                    :analysis="b.id === 'analysis'"
                    :count="layout.count"
                    :admin="admin"
                    :child="child"
                    :compact="layout.compact"
                    :tick="tick"
                  />
                  <div
                    v-else-if="b.id === 'finder'"
                    class="p-2 flex flex-wrap gap-1 text-sm text-primary [&_a]:rounded-xl [&_a]:p-3 [&_a:hover]:bg-muted"
                  >
                    <TradeSummary v-if="has('/purchase')" kind="buy" />
                    <TradeSummary v-if="has('/sales')" kind="sell" />
                    <RouterLink to="/catalog?hub=find">{{ t('nav.catalog') }} ›</RouterLink>
                    <RouterLink to="/catalog?hub=area">{{ t('orderingUi.targetArea') }} ›</RouterLink>
                    <RouterLink to="/catalog?hub=recent">{{ t('finderRecent') }} ›</RouterLink>
                    <RouterLink v-if="customer" to="/catalog?hub=fav">{{ t('desk.saved') }} ›</RouterLink>
                  </div>
                  <div v-else-if="b.id === 'favorites'">
                    <RouterLink class="inline-block p-2 text-sm text-primary" to="/catalog?hub=fav">
                      {{ t('nav.catalog') }} · ★ ›
                    </RouterLink>
                    <CustomerBookmarks :user="uid" embedded />
                  </div>
                  <MessageLinks
                    v-else-if="b.id === 'messages'"
                    :chat="available.find((item) => item.to === '/chat')?.name"
                    :notifications="has('/notifications')"
                    :unread="unread"
                  />
                  <RouterLink
                    v-else-if="b.id === 'balance'"
                    to="/finance/balances"
                    class="block text-sm text-primary mx-3 mb-3"
                  >
                    {{ t('funds.title') }} →
                  </RouterLink>
                </template>
              </Card>
            </section>
          </div>
        </div>
        <Card class="px-3 md:p-4">
          <component
            :is="canFoldDirectory ? 'button' : 'h2'"
            class="flex w-full items-center gap-2 text-sm font-semibold max-md:min-h-12"
            :aria-expanded="canFoldDirectory ? directoryOpen : undefined"
            @click="canFoldDirectory && (directoryOpen = !directoryOpen)"
          >
            <LayoutGrid class="size-4 text-primary" />
            {{ t('desk.directory') }}
            <ChevronDown
              v-if="canFoldDirectory"
              class="ml-auto size-4 text-muted-foreground motion-safe:transition-transform"
              :class="{ 'rotate-180': directoryOpen }"
            />
          </component>
          <div
            v-if="!canFoldDirectory || directoryOpen"
            class="grid md:grid-cols-2 xl:grid-cols-4 gap-3 max-md:pb-3 md:pt-3"
          >
            <div v-for="g in directory" :key="g.title" class="md:bg-muted/40 md:rounded-xl md:p-2">
              <h3 class="text-xs font-medium text-muted-foreground px-1 mb-1 md:px-2 md:mt-1">{{ t(g.title) }}</h3>
              <div class="grid grid-cols-2 md:grid-cols-1">
                <RouterLink
                  v-for="item in g.links"
                  :key="item.to"
                  :to="item.to"
                  class="flex gap-2 items-center p-2 text-sm min-h-11 hover:bg-accent rounded-xl"
                >
                  <component :is="item.icon" class="size-4 shrink-0 text-primary" />
                  {{ item.name }}
                  <Pin v-if="pins.includes(item)" class="size-3 text-muted-foreground shrink-0" />
                </RouterLink>
              </div>
            </div>
          </div>
        </Card>
      </template>
    </template>
  </div>
</template>
<style scoped>
/* The name, optional task shortcut and feedback keep the same slots during a retry. */
@media (min-width: 768px) and (max-width: 1023px) {
  .desk-header {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto auto;
    row-gap: 0;
  }
  .desk-header > svg,
  .desk-header > button {
    grid-row: 1 / 3;
  }
  .desk-header > svg {
    grid-column: 1;
  }
  .desk-tasks {
    grid-column: 3;
  }
  .desk-feedback {
    grid-area: 2 / 2 / 3 / 4;
    min-height: 1rem;
  }
  .desk-refresh {
    grid-column: 4;
  }
  .desk-header > button:last-child {
    grid-column: 5;
  }
}
.desk-header .desk-refresh:enabled:is(:hover, :active) {
  translate: none;
  scale: none;
}
.edit-bar {
  top: calc(52px + env(safe-area-inset-top));
}
.edit-sections {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.desk.is-editing {
  container-type: inline-size;
}
@container (min-width: 790px) {
  .edit.with-preview {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  }
}
@container (max-width: 789px) {
  .edit.with-preview {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (min-width: 768px) {
  .edit-bar {
    top: 56px;
  }
  .edit-sections:not(.phone-sections) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .pins .links,
  .tools .links {
    @apply px-3 pb-3;
  }
  .pins .shortcut {
    @apply bg-accent/50 border-transparent hover:border-primary/30 hover:bg-accent gap-2.5 min-h-14;
  }
  .pins .shortcut > svg {
    @apply size-8 p-1.5 bg-card rounded-lg;
  }
  .tools .links {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
  }
  .tools .shortcut {
    @apply min-w-0;
  }
  .favorites :deep(.task-state) {
    @apply py-4 gap-2;
  }
  .desk-column {
    container-type: inline-size;
  }
  @container (min-width: 570px) {
    .pins .links {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
}
.links {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.shortcut {
  @apply flex items-center gap-2 rounded-xl border bg-muted/30 px-2.5 min-h-12 py-2 text-left text-sm font-medium hover:bg-accent hover:border-primary/40;
}
.dense .shortcut,
.dense .heading {
  min-height: 42px;
  padding-block: 6px;
}
.dense .space-y-3 > * + * {
  margin-top: 0.5rem;
}
.task-pair {
  @apply overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm;
}
.task-pair > .surface-card {
  border: 0;
  box-shadow: none;
  border-radius: 0;
}
.task-pair > .surface-card + .surface-card {
  border-top: 1px solid hsl(var(--border) / 0.65);
}
@media (max-width: 767px) {
  .desk:not(.dense) .space-y-3 > section + section {
    margin-top: 0.625rem;
  }
  .secondary:has(+ .secondary) > .surface-card {
    @apply rounded-b-none border-b-0;
  }
  .desk-column > .secondary + .secondary {
    margin-top: 0 !important;
  }
  .secondary + .secondary > .surface-card {
    @apply rounded-t-none;
  }
  .pins .links {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    @apply gap-x-1 gap-y-3 pb-3;
  }
  .pins .shortcut {
    @apply relative flex-col justify-start text-center gap-1.5 min-w-0 p-0 border-0 bg-transparent text-xs;
  }
  .pins .shortcut > svg {
    @apply rounded-xl bg-accent size-10 p-2.5 motion-safe:transition-transform;
  }
  .pins .shortcut:active > svg {
    transform: scale(0.92);
  }
  .pins .shortcut b {
    @apply absolute top-0 right-1 bg-primary text-primary-foreground text-xs px-1 rounded-full;
  }
  .tools .links {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
  }
  .tools .shortcut {
    @apply border-0 min-h-11 text-xs;
  }
}
</style>

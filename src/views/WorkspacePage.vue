<script setup lang="ts">
import { pageSection } from '@/components/ui/pageSection'
import ReviewInbox from './finance/ReviewInbox.vue'
import TradeSummary from './trade/TradeSummary.vue'
import { computed, h, inject, ref, watch, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue'
import { useRoute, onBeforeRouteLeave } from 'vue-router'
import { useMediaQuery, useElementSize } from '@vueuse/core'
import {
  UserRound,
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
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-vue-next'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { provideDeskRefresh } from '@/composables/useDeskRefresh'
import { confirmAction } from '@/composables/useFeedback'
import { homeOptions, loginHome, saveLoginHome } from '@/lib/loginHome'
import { saveMobilePaths } from '@/lib/mobileNav'
import { allows } from '@/lib/staffPermissions'
import { supabase } from '@/lib/supabase'
import { deskKey } from '@/lib/desk'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import QueuePanel from './workspace/QueuePanel.vue'
import WorkspaceSkeleton from './workspace/WorkspaceSkeleton.vue'
import WorkspaceOrders from './WorkspaceOrders.vue'
import { labels, layoutFor, usePreferences, type Layout, type Module } from './workspace/preferences'
const LayoutEditor = defineAsyncComponent(() => import('./workspace/LayoutEditor.vue'))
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
  out.push('pins')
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
const device = computed(() => (narrow.value ? 'mobile' : 'desktop'))
const layout = computed(() => layoutFor(ids.value, narrow.value, settings.value[device.value]))
const editing = ref(false),
  home = ref(''),
  homeError = ref(false),
  storageError = ref(false)
const draft = ref<string[]>(),
  navDraft = ref<string[] | null>(),
  work = ref<Layout>(layout.value)
const navSelection = computed(() => (navDraft.value === null ? mobileDefaults.value : (navDraft.value ?? mobile.value)))
function toggleNav(path: string) {
  const list = navSelection.value
  navDraft.value = list.includes(path) ? list.filter((p) => p !== path) : [...list, path].slice(0, 3)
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
const pinMore = ref(false),
  dragPin = ref<number>()
function toggle(path: string) {
  const paths = pinPaths.value
  draft.value = paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path]
}
function dropSide(event: DragEvent, right: boolean) {
  const id = event.dataTransfer?.getData('application/x-tileport-block')
  const block = work.value.blocks.find((b) => b.id === id)
  if (block && work.value.split !== 1) {
    block.right = right
    block.hidden = false
  }
}
function pinTouch(event: PointerEvent, i: number) {
  if (event.pointerType === 'mouse') return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  dragPin.value = i
}
function pinDrop(event: PointerEvent) {
  if (event.pointerType === 'mouse' || dragPin.value === undefined) return
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-pin]')
  if (row) movePin(dragPin.value, Number(row.dataset.pin))
  dragPin.value = undefined
}
function movePin(i: number, j: number) {
  const paths = pins.value.map((p) => p.to)
  if (!paths[i] || !paths[j]) return
  paths.splice(j, 0, ...paths.splice(i, 1))
  draft.value = [...paths, ...pinPaths.value.filter((p) => !has(p))]
}
function jump(section: string) {
  document.getElementById('desk-' + section)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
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
    ['staff.orderGroup', ['/orders', '/finance', '/finance/balances']],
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
  pulling = ref(false),
  tick = ref(0)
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
const visible = computed(() =>
  layout.value.blocks.filter(
    (b) => !b.hidden && (b.id !== 'pins' || pins.value.length) && (b.id !== 'tools' || shownTools.value.length),
  ),
)
const groupTasks = computed(() => narrow.value && admin.value && visible.value.some((b) => b.id === 'tasks'))
const canFoldDirectory = computed(() => narrow.value && visible.value.length > 0)
const columns = computed(() => {
  const blocks = visible.value
  if (
    width.value < 720 ||
    narrow.value ||
    layout.value.split === 1 ||
    !blocks.some((b) => b.right) ||
    !blocks.some((b) => !b.right)
  )
    return [blocks]
  return [blocks.filter((b) => !b.right), blocks.filter((b) => b.right)]
})
const queueProps = computed(() => ({
  admin: admin.value,
  child: child.value,
  ship: allows(appUser.value, 'warehouse'),
  tick: tick.value,
  mobile: narrow.value,
  compact: layout.value.compact,
}))
const initial = ref('')
const snapshot = () => JSON.stringify([work.value, home.value, draft.value, navDraft.value])
function edit() {
  if (!editing.value) {
    work.value = layoutFor(ids.value, narrow.value, layout.value)
    home.value = appUser.value ? loginHome(appUser.value) : ''
    homeError.value = storageError.value = false
    draft.value = settings.value.pins?.slice()
    navDraft.value = undefined
    initial.value = snapshot()
    editing.value = true
    return
  }
  if (!appUser.value) return
  homeError.value = !saveLoginHome(appUser.value, home.value)
  if (homeError.value) return
  try {
    if (navDraft.value !== undefined) saveMobilePaths(uid.value, navDraft.value ?? undefined)
  } catch {
    storageError.value = true
    return
  }
  if (
    JSON.stringify(work.value) !== JSON.stringify(layout.value) ||
    JSON.stringify(draft.value) !== JSON.stringify(settings.value.pins)
  )
    void save(device.value, work.value, draft.value)
  editing.value = false
  collapsed.value = {}
  pinMore.value = false
}
onBeforeRouteLeave(() => !editing.value || snapshot() === initial.value || confirmAction({ title: t('desk.discard') }))
watch(identity, () => {
  teamNewest.value = false
})
watch([identity, device], () => {
  editing.value = false
  collapsed.value = {}
  pinMore.value = false
  directoryOpen.value = false
  summary(null, '')
})
watch(full, () => {
  editing.value = false
  window.scrollTo(0, 0)
})
let interval: ReturnType<typeof setInterval>, debounce: ReturnType<typeof setTimeout>
const refreshPanels = provideDeskRefresh(narrow)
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
function refresh() {
  if (!document.hidden && !editing.value && !pulling.value) tick.value++
}
onMounted(() => {
  interval = setInterval(refresh, 60000)
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('online', refresh)
})
onBeforeUnmount(() => {
  clearInterval(interval)
  clearTimeout(debounce)
  document.removeEventListener('visibilitychange', refresh)
  window.removeEventListener('online', refresh)
})
watch(
  [identity, () => has('/orders')],
  (_, __, cleanup) => {
    if (!uid.value || !has('/orders')) return
    const stream = supabase
      .channel('desk-orders-' + uid.value)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        clearTimeout(debounce)
        debounce = setTimeout(refresh, 400)
      })
      .subscribe()
    cleanup(() => {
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
    :class="{ dense: layout.compact }"
    :key="identity"
  >
    <QueuePanel v-if="full" :key="full" v-bind="queueProps" full :progress="full === 'progress'" />
    <template v-else>
      <ReviewInbox
        v-if="has('/finance') || has('/finance/balances')"
        :key="identity"
        :path="admin ? '/finance' : '/finance/balances'"
      />
      <div class="flex items-center gap-2 flex-wrap">
        <UserRound class="size-9 rounded-xl p-2 bg-accent text-primary max-[359px]:hidden" />
        <div class="flex-1 min-w-20">
          <h1 class="font-semibold">{{ name }}</h1>
          <p v-if="updated && !editing" class="text-xs text-muted-foreground">
            {{ t('desk.updated') }}
            {{
              new Date(updated).toLocaleTimeString(locale, {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
                timeZone: 'Asia/Tashkent',
              })
            }}
          </p>
        </div>
        <RouterLink
          v-if="!editing && ids.includes('tasks') && taskHidden"
          to="/workspace?view=tasks"
          class="text-primary bg-accent rounded-xl p-2 text-sm"
        >
          {{ t('desk.tasks') }} · {{ taskCount ?? '—' }}
        </RouterLink>
        <button
          v-if="!editing && !narrow"
          class="text-muted-foreground p-3 max-[359px]:p-2"
          :aria-label="t('common.refresh')"
          @click="refresh"
        >
          <RefreshCw class="size-4" />
        </button>
        <Button
          v-if="!editing"
          :variant="narrow ? 'ghost' : 'outline'"
          class="min-h-11 max-md:px-2 max-md:text-primary"
          :disabled="busy || pulling || !!(settings.pending && settings.pending !== device)"
          @click="edit"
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
      <div v-if="editing" class="flex flex-wrap gap-1 md:hidden">
        <button
          v-for="entry in [
            ['blocks', 'desk.layout'],
            ['pins', 'desk.pins'],
            ['nav', 'interfaceText.mobileNav'],
            ['home', 'gallery.home'],
          ] as const"
          :key="entry[0]"
          class="text-xs font-medium rounded-xl bg-accent text-primary px-2 min-h-10"
          @click="jump(entry[0])"
        >
          {{ t(entry[1]) }}
        </button>
      </div>
      <div v-if="editing" class="edit grid gap-3 items-start xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div class="space-y-3 min-w-0">
          <Card id="desk-blocks" class="p-3 space-y-3">
            <h2 class="font-semibold flex items-center gap-2">
              <LayoutGrid class="size-4 text-primary" />
              {{ t('desk.layout') }} · {{ t(narrow ? 'desk.mobile' : 'desk.desktop') }}
            </h2>
            <LayoutEditor
              v-model:layout="work"
              :mobile="narrow"
              :customer="customer"
              @reset="work = layoutFor(ids, narrow)"
            />
          </Card>
          <section id="desk-pins">
            <Card class="p-3 space-y-3">
              <div class="flex items-center justify-between flex-wrap">
                <h2 class="font-semibold">{{ t('desk.pins') }}</h2>
                <Button variant="outline" size="sm" @click="draft = undefined">{{ t('desk.reset') }}</Button>
              </div>
              <p class="text-xs text-muted-foreground">{{ t('desk.hint') }}</p>
              <div
                v-for="(item, i) in pins"
                :key="item.to"
                class="flex gap-1 items-center text-sm"
                draggable="true"
                :data-pin="i"
                @dragstart="dragPin = i"
                @dragover.prevent
                @drop.prevent="dragPin !== undefined && movePin(dragPin, i)"
                @dragend="dragPin = undefined"
              >
                <span
                  class="touch-none cursor-grab p-2"
                  @pointerdown="pinTouch($event, i)"
                  @pointerup="pinDrop"
                  @pointercancel="dragPin = undefined"
                >
                  <GripVertical class="size-4" />
                </span>
                <span class="flex-1">{{ item.name }}</span>
                <button
                  :aria-label="t('desk.up') + item.name"
                  :disabled="!i"
                  class="p-3 disabled:opacity-30"
                  @click="movePin(i, i - 1)"
                >
                  <ArrowUp class="size-4" />
                </button>
                <button
                  :aria-label="t('desk.down') + item.name"
                  :disabled="i === pins.length - 1"
                  class="p-3 disabled:opacity-30"
                  @click="movePin(i, i + 1)"
                >
                  <ArrowDown class="size-4" />
                </button>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="item in available"
                  :key="item.to"
                  class="shortcut aria-pressed:bg-accent aria-pressed:border-primary/50"
                  :aria-pressed="pins.includes(item)"
                  @click="toggle(item.to)"
                >
                  <component :is="item.icon" class="size-4 shrink-0" />
                  {{ item.name }}
                  <Check v-if="pins.includes(item)" class="size-4 shrink-0 ml-auto" />
                </button>
              </div>
            </Card>
          </section>
        </div>
        <div class="space-y-3 min-w-0 xl:sticky xl:top-4">
          <Card
            id="desk-home"
            v-if="appUser && homeOptions(appUser).length && editing"
            class="p-2 space-y-1 md:p-3 md:space-y-2"
          >
            <h2 class="px-1 text-xs font-medium text-muted-foreground md:text-sm">{{ t('gallery.home') }}</h2>
            <div class="flex gap-1 rounded-xl bg-muted/60 md:p-1" role="group" :aria-label="t('gallery.home')">
              <Button
                v-for="path in ['', ...homeOptions(appUser)]"
                :key="path"
                :variant="home === path ? 'default' : 'ghost'"
                class="flex-1 min-w-0 h-auto min-h-11 whitespace-normal px-1 text-xs [overflow-wrap:anywhere]"
                :aria-pressed="home === path"
                @click="home = path"
              >
                {{ t(path === '/workspace' ? 'desk.title' : path ? 'nav.catalog' : 'gallery.default') }}
              </Button>
            </div>
            <p v-if="homeError" role="alert">{{ t('feedback.failed') }}</p>
          </Card>

          <Card id="desk-nav" v-if="editing" class="md:hidden p-3 space-y-2">
            <div class="flex flex-wrap items-center justify-between">
              <h2 class="text-sm font-semibold">{{ t('interfaceText.mobileNav') }} · {{ navSelection.length }}/3</h2>
              <Button variant="ghost" size="sm" @click="navDraft = null">{{ t('gallery.default') }}</Button>
              <Button variant="ghost" size="sm" @click="navDraft = []">{{ t('common.clear') }}</Button>
            </div>
            <p class="text-xs text-muted-foreground">{{ t('desk.navHint') }}</p>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="item in available"
                :key="item.to"
                type="button"
                class="flex items-center gap-2 rounded-xl border px-2 py-2 min-h-11 text-left text-sm disabled:opacity-50 aria-pressed:bg-accent aria-pressed:text-primary"
                :aria-pressed="navSelection.includes(item.to)"
                :disabled="navSelection.length >= 3 && !navSelection.includes(item.to)"
                @click="toggleNav(item.to)"
              >
                <span class="shrink-0 text-center w-5 font-semibold">
                  {{ navSelection.includes(item.to) ? navSelection.indexOf(item.to) + 1 : '+' }}
                </span>
                {{ item.name }}
              </button>
            </div>
          </Card>
          <Card class="hidden xl:block p-3">
            <h2 class="text-sm font-semibold mb-2">{{ t('desk.preview') }}</h2>
            <div
              class="grid gap-2"
              :class="work.split === 2 ? 'grid-cols-[2fr_1fr]' : work.split === 3 ? 'grid-cols-[7fr_5fr]' : ''"
            >
              <div
                v-for="side in work.split === 1 ? [false] : [false, true]"
                :key="String(side)"
                class="space-y-2 min-h-20"
                @dragover.prevent
                @drop.prevent="dropSide($event, side)"
              >
                <span v-if="work.split !== 1" class="text-muted-foreground text-xs">
                  {{ t(side ? 'desk.right' : 'desk.left') }}
                </span>
                <div
                  v-for="b in work.blocks.filter((b) => !b.hidden && (work.split === 1 || b.right === side))"
                  :key="b.id"
                  class="rounded-xl bg-muted text-sm px-3 flex gap-2 items-center"
                  :class="b.fold || work.compact ? 'py-2' : 'py-4'"
                >
                  <component :is="icons[b.id]" class="size-4 text-primary shrink-0" />
                  {{ t(labels[b.id]) }}
                  <ChevronDown v-if="b.fold" class="size-4" />
                </div>
              </div>
            </div>
          </Card>
        </div>
        <div
          class="sticky z-20 bottom-[var(--nav-clearance)] md:bottom-2 col-span-full rounded-xl bg-card border shadow-md p-2 flex gap-3 justify-end"
        >
          <Button variant="outline" @click="editing = false">{{ t('common.cancel') }}</Button>
          <Button @click="edit">
            <Check class="size-4" />
            {{ t('common.done') }}
          </Button>
        </div>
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
          class="grid gap-3 items-start"
          :class="
            columns.length === 1
              ? 'grid-cols-1'
              : layout.split === 2 && width >= 960
                ? 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'
                : 'grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
          "
        >
          <div v-for="(column, index) in columns" :key="index" class="space-y-3 min-w-0">
            <section v-for="b in column" :key="b.id" :class="[b.id, { 'task-pair': b.id === 'tasks' && groupTasks }]">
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
                    class="heading w-full flex items-center gap-2 px-3 py-3 text-left font-semibold text-sm"
                    :aria-expanded="!fold(b.id)"
                    @click="collapsed[b.id] = !fold(b.id)"
                  >
                    <component :is="icons[b.id]" class="size-4 text-primary" />
                    {{ t(labels[b.id]) }}
                    <component
                      :is="fold(b.id) ? ChevronDown : ChevronUp"
                      class="size-4 ml-auto text-muted-foreground"
                    />
                  </button>
                  <button
                    v-if="b.id === 'pins' && !fold(b.id) && pins.length > 4"
                    class="text-xs text-primary font-semibold shrink-0 max-w-[44%] min-h-11"
                    :aria-expanded="pinMore"
                    @click="pinMore = !pinMore"
                  >
                    {{ t(pinMore ? 'desk.fold' : 'desk.unfold') }} · {{ pins.length }}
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
                  <div
                    v-if="b.id === 'pins' || b.id === 'tools'"
                    class="links grid gap-2 p-2 pt-0"
                    :class="{ wide: columns.length === 1 && width > 650 }"
                  >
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
                    :chat="has('/chat')"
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
        <Card class="px-3 md:pt-3">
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
          <div v-if="!canFoldDirectory || directoryOpen" class="grid md:grid-cols-2 xl:grid-cols-4 gap-3 pb-3 md:pt-3">
            <div v-for="g in directory" :key="g.title">
              <h3 class="text-xs font-medium text-muted-foreground px-1 mb-1">{{ t(g.title) }}</h3>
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
.edit [id^='desk-'] {
  scroll-margin-top: 5rem;
}
.links {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.links.wide {
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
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

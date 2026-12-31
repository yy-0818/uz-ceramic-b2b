<script setup lang="ts">
import { inject } from 'vue'
import { showroomChatDock } from '@/composables/chat/catalogContext'
import TaskState from '@/components/ui/TaskState.vue'
import { pageSection } from '@/components/ui/pageSection'
import MobileActions from '@/components/ui/MobileActions.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useSales } from '@/views/trade/access'
const sales = useSales()
import { fits, demand, useWords } from '@/components/finder/tools'
import { useFavoriteFilter } from '@/components/finder/useFavoriteFilter'
const favorites = useFavoriteFilter()
const fw = useWords()
const inStock = ref(false),
  planArea = ref(0),
  planLoss = ref(5)

import { h, computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { roomSize, spaces, defaults, readPlan, areas, type Plan } from '@/lib/roomPlan'
import { sharedShowroom, type Snapshot } from '@/lib/sharedShowroom'
import RoomEstimate from '@/components/product/RoomEstimate.vue'
import SampleBoard from '@/components/product/SampleBoard.vue'
import RoomPhoto from '@/components/product/RoomPhoto.vue'
import { recommend } from '@/lib/roomMatch'
import { useMediaQuery, useTimeoutFn, useElementSize } from '@vueuse/core'
import { useRouter, useRoute } from 'vue-router'
import {
  Armchair,
  BedDouble,
  CookingPot,
  Bath,
  Store,
  Building2,
  Trees,
  Search,
  Layers,
  ChevronDown,
  Sparkles,
  X,
  SlidersHorizontal,
  ArrowLeftRight,
  ChevronRight,
  Check,
  Bookmark,
  Share2,
  Calculator,
  Images,
  LayoutGrid,
} from 'lucide-vue-next'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import ProductThumbnail from '@/components/product/ProductThumbnail.vue'
import { surface } from '@/lib/tileFinish'
import { tileSpecification, type TileSpecification } from '@/lib/tileSpecification'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import ProductShowroom from '@/components/product/ProductShowroom.vue'
import ShowroomLoading from '@/components/product/ShowroomLoading.vue'
import Select from '@/components/ui/Select.vue'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
const loadingScene = () => h(ShowroomLoading, { label: t('gallery.title') })
const Facade = pageSection(() => import('@/components/product/FacadeShowroom.vue'), loadingScene)
const Preview = pageSection(
  () => import('@/components/product/ProductMaterialPreview.vue'),
  () =>
    h(
      'span',
      { role: 'status', class: 'absolute inset-x-0 top-1/2 text-center pointer-events-none' },
      t('common.loading'),
    ),
)
const { t } = useI18n()
const route = useRoute()
const { fetchCatalogSummary } = useProducts()
const rows = shallowRef<ProductWithColors[]>([])
const loading = ref(true),
  failed = ref(false),
  preview = ref(false)
const query = ref(''),
  target = ref<'floor' | 'wall'>('floor'),
  floor = ref(''),
  wall = ref('')
const image = (p: ProductWithColors) => p.image_url || p.image_urls?.[0] || ''
const primary = computed(() => rows.value.find((p) => p.product_id === floor.value))
const floorLabel = computed(() => primary.value?.model ?? '')
const floorImage = computed(() => (primary.value ? image(primary.value) : ''))
const legacyWall = ref('')
const secondary = computed(() =>
  rows.value.find((p) => p.product_id === (facade.value ? wall.value : legacyWall.value)),
)
function clearGalleryFilters() {
  query.value = ''
  inStock.value = false
  if (favorites.only.value) favorites.toggle()
}
const matches = computed(() =>
  rows.value.filter(
    (p) =>
      (!favorites.only.value || favorites.models.value.has(p.model)) &&
      fits(p, query.value) &&
      (!inStock.value || p.total_boxes_level1 + p.total_boxes_level2 > 0),
  ),
)
const split = ref<ShowroomLayout>({ columns: 0, rows: 0 })
const dimensions = ref<TileSpecification>()
watch(
  floor,
  () => {
    dimensions.value = undefined
    // Use the incoming SKU's physical dimensions, retaining the room's paving.
    if (split.value.settings) split.value = { ...split.value, settings: { ...split.value.settings, size: undefined } }
  },
  { flush: 'sync' },
)
const spec = (p: ProductWithColors) => tileSpecification(p.category, p.model, p.conversion_rate)
const finish = (p: ProductWithColors) => surface(p.category, new Map())
const pair = computed(() => {
  const p = secondary.value
  if (!p) return
  const size = spec(p)
  return { url: image(p), width: size?.width ?? 600, height: size?.height ?? 600, finish: finish(p).finish ?? 'satin' }
})
const roomIcons = {
  living: Armchair,
  bedroom: BedDouble,
  kitchen: CookingPot,
  bath: Bath,
  shop: Store,
  terrace: Trees,
  facade: Building2,
}
const roomChoices = computed(() => spaces.map((value) => ({ value, label: t('plans.' + value) })))
const tools = [
  { id: 'materials', icon: LayoutGrid },
  { id: 'estimate', icon: Calculator },
  { id: 'photo', icon: Images },
] as const
const tool = ref<(typeof tools)[number]['id']>('materials')
const chatDock = inject(showroomChatDock, null)
const mobile = useMediaQuery('(max-width: 767px)')
const sceneBar = ref<InstanceType<typeof Card>>()
const { height: barHeight } = useElementSize(sceneBar, { width: 0, height: 54 }, { box: 'border-box' })
const drawer = ref<HTMLDialogElement>()
const router = useRouter()
function leaveGallery() {
  if (window.history.state?.back) router.back()
  else router.replace('/catalog')
}
watch(
  [drawer, mobile],
  ([el, small]) => {
    if (!el) return
    if (el.open) el.close()
    // A non-modal desktop panel must not steal focus from navigation.
    if (!small) el.open = true
  },
  { flush: 'post' },
)
const handleY = ref(0)
function swipeDrawer(event: TouchEvent) {
  const end = event.changedTouches[0]
  if (end && end.clientY - handleY.value > 48) closeTools()
}
function openTools() {
  if (mobile.value && !drawer.value?.open) drawer.value?.showModal()
}
function closeTools() {
  if (mobile.value) drawer.value?.close()
}
const library = ref<HTMLDetailsElement>()
function selectSurface(slot: 'floor' | 'wall') {
  target.value = slot
  tool.value = 'materials'
  openTools()
}
function pick(id: string) {
  closeTools()
  if (target.value === 'wall') wall.value = id
  else {
    floor.value = id
  }
}
function swap() {
  if (!wall.value) return
  const prior = floor.value
  floor.value = wall.value
  wall.value = prior
}
async function load() {
  loading.value = true
  failed.value = false
  try {
    rows.value = (await fetchCatalogSummary()).filter((p) => image(p))
    floor.value =
      rows.value.find((p) => p.product_id === route.query.product)?.product_id ?? rows.value[0]?.product_id ?? ''
    restoreLink()
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
const { appUser } = useAuth()
const floorSurface = computed(() => primary.value && finish(primary.value))
const primarySpec = computed(() => primary.value && spec(primary.value))
const space = ref<Plan['space']>('living'),
  measure = ref({ ...defaults }),
  version = ref(0)
watch(
  space,
  () => {
    legacyWall.value = ''
  },
  { flush: 'sync' },
)
const patioView = ref<NonNullable<Plan['patioView']>>('garden')
const facade = computed(() => space.value === 'facade')
watch(
  facade,
  () => {
    tool.value = 'materials'
    target.value = 'floor'
  },
  { flush: 'sync' },
)
const size = shallowRef(roomSize(defaults)!)
watch(
  () => [measure.value.length, measure.value.width, measure.value.height],
  () => {
    const next = roomSize(measure.value)
    if (next) size.value = next
  },
)
const previews = shallowRef<Record<string, string>>({})
const planKey = (p: Plan) => JSON.stringify(p)
function previewFor(p: Plan) {
  if (![p.floor, p.wall].every((id) => !id || rows.value.some((x) => x.product_id === id))) return
  const uri = previews.value[planKey(p)]
  return typeof uri === 'string' && uri.startsWith('data:image/jpeg;base64,') ? uri : undefined
}
const saved = ref<Plan[]>([]),
  message = ref(''),
  link = ref('')
const storageKey = computed(() => (appUser.value?.id ? 'tileport:plans:' + appUser.value.id : ''))
watch(
  storageKey,
  (key) => {
    saved.value = []
    previews.value = {}
    if (!key) return
    try {
      const data = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(data)) saved.value = data.map((x) => readPlan(JSON.stringify(x))).filter((x): x is Plan => !!x)
    } catch {
      message.value = 'feedback.failed'
    }
    try {
      previews.value = JSON.parse(localStorage.getItem(key + ':thumbnails') || '{}') ?? {}
    } catch {
      previews.value = {}
    }
  },
  { immediate: true },
)
const current = computed(() =>
  JSON.stringify({
    floor: floor.value,
    wall: facade.value ? wall.value : legacyWall.value,
    patioView: space.value === 'terrace' ? patioView.value : undefined,
    split: split.value,
    space: space.value,
    measure: measure.value,
  }),
)
watch(
  current,
  () => {
    link.value = ''
    message.value = ''
  },
  { flush: 'sync' },
)
function persist(list: Plan[], thumbnail?: string) {
  if (!storageKey.value) return
  try {
    // Reclaim optional previews first so the plan data always has priority.
    localStorage.removeItem(storageKey.value + ':thumbnails')
    localStorage.setItem(storageKey.value, JSON.stringify(list))
    saved.value = list
    message.value = 'plans.saved'
    // Thumbnails are a disposable cache. A full quota must never prevent saving the plan.
    const cache: Record<string, string> = {}
    for (const [i, p] of list.slice(0, 12).entries()) {
      const uri = i === 0 && thumbnail ? thumbnail : previewFor(p)
      if (uri) cache[planKey(p)] = uri
    }
    previews.value = cache
    try {
      localStorage.setItem(storageKey.value + ':thumbnails', JSON.stringify(cache))
    } catch {
      /* Keep only the in-memory previews if storage is full. */
    }
  } catch {
    message.value = 'feedback.failed'
  }
}
function save() {
  const p = readPlan(current.value)
  if (!p) {
    message.value = 'plans.invalid'
    return
  }
  p.light = building.value?.light ?? indoor.value?.light
  persist([p, ...saved.value.filter((x) => JSON.stringify(x) !== JSON.stringify(p))], indoor.value?.thumbnail())
}
const indoor = ref<InstanceType<typeof ProductShowroom>>()
const building = ref<InstanceType<typeof Facade>>()
const preset = ref<Snapshot>()
const savedLight = ref<number>()
watch(
  [floor, wall, space],
  () => {
    preset.value = undefined
    savedLight.value = undefined
  },
  { flush: 'sync' },
)
function restore(p?: Plan, snapshot?: Snapshot) {
  if (!p || ![p.floor, p.wall].every((id) => !id || rows.value.some((x) => x.product_id === id))) {
    message.value = 'plans.missing'
    return
  }
  space.value = p.space
  floor.value = p.floor
  if (p.space === 'facade') wall.value = p.wall
  else legacyWall.value = p.wall
  patioView.value = p.patioView ?? 'garden'
  measure.value = { ...p.measure }
  split.value = { ...p.split, settings: p.split.settings ? { ...p.split.settings } : undefined }
  if (library.value) library.value.open = false
  dimensions.value = split.value.settings?.size
  preset.value = snapshot
  savedLight.value = p.light
  version.value++
  target.value = 'floor'
  query.value = ''
}
function restoreLink() {
  if (route.query.plan !== undefined) restore(readPlan(String(route.query.plan)), sharedShowroom(route.query.plan))
}
watch(() => route.query.plan, restoreLink)
const feedbackTimer = useTimeoutFn(
  () => {
    message.value = ''
  },
  2800,
  { immediate: false },
)
watch(message, (value) => {
  feedbackTimer.stop()
  if (value === 'plans.copied' || value === 'plans.saved') feedbackTimer.start()
})
async function share(forSale = false) {
  if (!readPlan(current.value)) {
    message.value = 'plans.invalid'
    return
  }
  const sample = (item: ProductWithColors) => ({ url: image(item), size: spec(item), finish: finish(item).finish })
  const raw = JSON.stringify({
    ...readPlan(current.value),
    main: primary.value && sample(primary.value),
    accent: secondary.value && sample(secondary.value),
    light: building.value?.light ?? indoor.value?.light ?? 0,
    view: building.value?.view ?? '3D',
  })
  if (indoor.value?.localTexture || !sharedShowroom(raw)) {
    link.value = ''
    message.value = 'plans.unshareable'
    return
  }
  if (forSale) {
    await router.push({
      path: '/sales',
      query: {
        pick: [primary.value?.product_id, secondary.value?.product_id].filter(Boolean).join(','),
        album: '1',
        scene: raw,
      },
    })
    return
  }
  const url = new URL('/showroom/view', location.origin)
  url.searchParams.set('plan', raw)
  message.value = ''
  link.value = url.href
  try {
    await navigator.clipboard.writeText(url.href)
    if (link.value === url.href) message.value = 'plans.copied'
  } catch {
    if (link.value === url.href) message.value = 'plans.share'
  }
}
const suggestions = shallowRef<ProductWithColors[]>([]),
  matching = ref(false)
let revision = 0
watch([floor, wall, target], () => {
  revision++
  suggestions.value = []
  matching.value = false
})
async function match() {
  const base = target.value === 'floor' ? secondary.value : primary.value
  if (!base) return
  const id = ++revision
  matching.value = true
  const result = await recommend(base, rows.value)
  if (revision !== id) return
  matching.value = false
  suggestions.value = result
  if (!result.length) message.value = 'gallery.empty'
}
function closePreview() {
  preview.value = false
  version.value++
}
onMounted(load)

onPageRefresh(
  async () => {
    const products = (await fetchCatalogSummary(true)).filter((p) => image(p))
    rows.value = products
    // Keep the scene, room dimensions and chosen material whenever it is still available.
    if (!primary.value) floor.value = products[0]?.product_id ?? ''
    if (failed.value) restoreLink()
    failed.value = false
    return true
  },
  { busy: () => loading.value },
)
</script>
<template>
  <div class="gallery relative grid flex-1 min-h-0 md:gap-y-2">
    <div
      v-if="mobile && (loading || failed || !primary || !floorSurface)"
      ref="chatDock"
      class="absolute right-2 top-2 z-10 empty:hidden"
    />
    <Card v-if="loading" class="relative row-span-2 md:col-span-2 overflow-hidden flex-1" aria-busy="true">
      <ShowroomLoading :label="t('gallery.title')" />
      <Button
        class="absolute left-3 top-4 md:hidden"
        size="icon"
        variant="ghost"
        :aria-label="t('studio.exit')"
        @click="leaveGallery"
      >
        <X />
      </Button>
    </Card>
    <Card
      v-else-if="failed || !primary || !floorSurface"
      class="row-span-2 flex flex-1 items-center justify-center overflow-auto md:col-span-2"
    >
      <TaskState :kind="failed ? 'error' : 'gallery'" :title="t(failed ? 'feedback.failed' : 'gallery.empty')">
        <Button :variant="failed ? 'outline' : 'default'" @click="leaveGallery">{{ t('studio.exit') }}</Button>
        <Button v-if="failed" @click="load">{{ t('common.refresh') }}</Button>
      </TaskState>
    </Card>
    <template v-else>
      <Card ref="sceneBar" class="scene-bar min-w-0 p-1 md:col-span-2">
        <div class="flex flex-wrap items-center gap-1">
          <Button class="md:hidden" size="icon" variant="ghost" :aria-label="t('studio.exit')" @click="leaveGallery">
            <X class="size-5" />
          </Button>
          <Select
            v-if="mobile"
            v-model="space"
            :options="roomChoices"
            class="flex-1 bg-accent/80 rounded-xl px-2 text-primary font-semibold"
            :aria-label="t('gallery.title')"
          >
            <template #option-extra="{ option }">
              <component :is="roomIcons[option.value]" class="order-first size-4 text-primary" />
            </template>
            <template #selected-extra>
              <component :is="roomIcons[space]" class="order-first size-4 shrink-0" />
            </template>
          </Select>
          <div v-else class="flex flex-1 min-w-0 overflow-auto gap-0.5">
            <button
              v-for="item in spaces"
              :key="item"
              class="room-choice flex gap-1.5 items-center px-2 xl:px-3 min-h-10 rounded-xl text-xs sm:text-sm whitespace-nowrap aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              :aria-pressed="space === item"
              @click="space = item"
            >
              <component :is="roomIcons[item]" class="size-4 hidden xl:block" />
              {{ t('plans.' + item) }}
            </button>
          </div>
          <MobileActions>
            <Button
              variant="ghost"
              size="sm"
              :title="t('plans.save')"
              class="px-2 gap-1"
              :disabled="!storageKey || !areas(measure, space)"
              @click="save"
            >
              <Bookmark class="size-4" />
              <span class="md:max-lg:sr-only">{{ t('plans.save') }}</span>
            </Button>
            <Button
              size="sm"
              :variant="mobile ? 'ghost' : 'default'"
              :title="t('plans.share')"
              class="px-2 gap-1"
              :disabled="!areas(measure, space)"
              @click="share()"
            >
              <Share2 class="size-4" />
              <span class="md:max-lg:sr-only">{{ t('plans.share') }}</span>
            </Button>
          </MobileActions>
          <details
            ref="library"
            v-if="saved.length"
            class="text-xs p-2 max-w-full max-h-64 overflow-auto open:basis-full"
          >
            <summary class="cursor-pointer list-none flex items-center gap-1.5 min-h-7">
              <Layers class="size-4 text-primary" />
              <span class="max-lg:sr-only">{{ t('plans.mine') }} ·</span>
              {{ saved.length }}
              <ChevronDown class="size-3" />
            </summary>
            <div v-for="(p, i) in saved" :key="i" class="flex items-center gap-2 border-t py-1">
              <button class="text-left flex-1 py-2" @click="restore(p)">
                <img
                  v-if="previewFor(p)"
                  :src="previewFor(p)"
                  alt=""
                  width="72"
                  height="48"
                  class="mr-2 inline-block h-12 rounded-lg object-cover"
                />
                {{ t('plans.' + p.space) }} ·
                {{
                  [p.floor, p.wall]
                    .filter(Boolean)
                    .map((id) => rows.find((x) => x.product_id === id)?.model || '—')
                    .join(' / ')
                }}
                <span v-if="p.space !== 'facade'">· {{ p.measure.length }} × {{ p.measure.width }} m</span>
              </button>
              <Button variant="ghost" size="sm" @click="persist(saved.filter((_, j) => j !== i))">
                {{ t('plans.remove') }}
              </Button>
            </div>
          </details>
          <div v-if="mobile" ref="chatDock" class="ml-auto empty:hidden" />
        </div>
        <p role="status" class="scene-feedback text-xs px-2">{{ message ? t(message) : '' }}</p>
        <input
          v-if="link"
          v-show="message === 'plans.share'"
          class="border rounded-lg w-full text-sm p-2 bg-background"
          readonly
          :aria-label="t('plans.share')"
          :value="link"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </Card>
      <Card
        :style="{ '--toolbar-height': barHeight + 'px' }"
        class="scene-card relative flex flex-col overflow-hidden min-w-0 min-h-0"
      >
        <Facade
          ref="building"
          :key="version"
          :initial-light="preset?.light ?? savedLight"
          :initial-view="preset?.view"
          v-if="space === 'facade' && primary"
          :main="{ url: image(primary), size: primarySpec, finish: finish(primary).finish }"
          :accent="secondary && { url: image(secondary), size: spec(secondary), finish: finish(secondary).finish }"
        />
        <ProductShowroom
          ref="indoor"
          :initial-light="preset?.light ?? savedLight"
          v-else-if="space !== 'facade'"
          :key="JSON.stringify([space, version])"
          :space="space"
          :room-size="size"
          @layout="split = $event"
          initial-mode="floor"
          :wall-tile="pair"
          v-model:patio-view="patioView"
          :model="floorLabel"
          :url="floorImage"
          :urls="primary?.image_urls"
          :paused="preview"
          :split="split"
          :spec="primarySpec"
          :finish="floorSurface.finish"
          :span="floorSurface.span"
          v-model:dimensions="dimensions"
          @preview="preview = true"
        />
        <div v-if="!facade" class="surface-strip floor-only absolute">
          <button
            :aria-label="t('gallery.floor') + ' ' + floorLabel"
            class="flex items-center rounded-full text-left"
            @click="selectSurface('floor')"
          >
            <ProductThumbnail :url="floorImage" class="size-8 shrink-0 rounded-full" />
            <span class="truncate text-xs font-semibold">{{ floorLabel }}</span>
            <ChevronRight class="size-3.5 shrink-0 opacity-60" />
          </button>
        </div>
        <div v-else class="surface-strip absolute rounded-2xl p-1 flex items-center gap-1">
          <template v-for="slot in ['floor', 'wall'] as const" :key="slot">
            <Button
              v-if="slot === 'wall'"
              variant="ghost"
              size="icon"
              :disabled="!wall"
              :aria-label="t('gallery.swap')"
              @click="swap"
            >
              <ArrowLeftRight class="size-4" />
            </Button>
            <button
              class="flex-1 rounded-xl border text-left px-2 py-1 min-w-0 flex items-center gap-2 min-h-10 aria-pressed:border-primary aria-pressed:bg-accent"
              :aria-pressed="target === slot"
              @click="selectSurface(slot)"
            >
              <ProductThumbnail
                v-if="slot === 'floor' || secondary"
                :url="slot === 'floor' ? floorImage : image(secondary!)"
                class="size-8 max-[359px]:hidden"
              />
              <span v-else class="size-8 max-[359px]:hidden bg-muted border border-dashed rounded-lg" />
              <span class="min-w-0">
                <span class="block text-xs text-muted-foreground">
                  {{ t((facade ? 'plans.facade_' : 'gallery.') + slot) }}
                </span>
                <strong class="block text-sm truncate">
                  {{
                    slot === 'floor' ? floorLabel : secondary?.model || t(facade ? 'plans.original' : 'gallery.plain')
                  }}
                </strong>
              </span>
            </button>
          </template>
        </div>
        <Button
          v-if="mobile"
          class="floating-tools rounded-full size-14 shadow-lg"
          size="icon"
          :aria-label="t('plans.tools')"
          aria-haspopup="dialog"
          @click="openTools"
        >
          <SlidersHorizontal class="size-5" />
        </Button>
      </Card>
      <div class="tools-host min-h-0 min-w-0 max-md:contents">
        <dialog
          ref="drawer"
          class="tool-drawer surface-card bg-card text-card-foreground border rounded-2xl"
          :aria-label="t('plans.tools')"
          @click.self="closeTools"
          @cancel="mobile || $event.preventDefault()"
        >
          <div
            v-if="mobile"
            aria-hidden="true"
            class="flex justify-center py-2 touch-none shrink-0"
            @touchstart="handleY = $event.touches[0].clientY"
            @touchend="swipeDrawer"
          >
            <span class="w-10 h-1 rounded-full bg-muted-foreground/35" />
          </div>
          <div class="tool-tabs flex p-1 gap-1 shrink-0 bg-muted/70">
            <button
              v-if="mobile"
              autofocus
              class="order-last rounded-full px-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
              :aria-label="t('common.close')"
              @click="closeTools"
            >
              <X class="size-5" />
            </button>
            <button
              v-for="entry in facade ? tools.slice(0, 1) : tools"
              :key="entry.id"
              :aria-pressed="tool === entry.id"
              class="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 min-h-10 text-xs font-medium aria-pressed:bg-accent aria-pressed:text-primary"
              @click="tool = entry.id"
            >
              <component :is="entry.icon" class="size-4 shrink-0" />
              {{ t('plans.' + entry.id) }}
            </button>
          </div>
          <div v-show="tool === 'materials'" class="flex flex-col min-h-0 flex-1">
            <div class="flex flex-wrap items-center gap-1 px-2 pt-2 pb-1.5">
              <strong class="text-xs text-primary">{{ t((facade ? 'plans.facade_' : 'gallery.') + target) }}</strong>

              <div class="relative order-last basis-full">
                <Search
                  class="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
                />
                <Input
                  v-model="query"
                  class="w-full h-10 pl-9 pr-14 rounded-xl bg-muted/40"
                  type="search"
                  :aria-label="t('gallery.search')"
                  :placeholder="t('gallery.search')"
                />
                <span
                  class="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs tabular-nums text-muted-foreground pointer-events-none"
                >
                  {{ matches.length }}
                </span>
              </div>
              <Button v-if="target === 'wall' && wall" variant="ghost" size="sm" @click="wall = ''">
                {{ t(facade ? 'plans.original' : 'gallery.plain') }}
              </Button>
              <RouterLink
                v-if="target === 'floor' || !!wall"
                class="ml-auto shrink-0 text-xs text-primary flex items-center min-h-8"
                :to="{ path: '/catalog', query: { product: target === 'floor' ? floor : wall } }"
              >
                {{ t('gallery.product') }}
                <ChevronRight class="size-4" />
              </RouterLink>
            </div>
            <div class="flex flex-wrap gap-2 items-center text-xs px-2">
              <label class="inline-flex items-center gap-2 min-h-10 cursor-pointer">
                <input class="size-4 accent-primary" type="checkbox" v-model="inStock" />
                {{ fw('stock') }}
              </label>
              <button
                v-if="favorites.allowed.value"
                :aria-pressed="favorites.only.value"
                class="w-fit text-sm rounded-xl px-3 min-h-10 text-primary hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:font-semibold"
                @click="favorites.toggle"
              >
                {{ favorites.only.value ? '★' : '☆' }} {{ fw('fav') }} {{ favorites.error.value ? fw('fail') : '' }}
              </button>
              <SampleBoard :key="appUser?.id" :product="target === 'floor' ? primary : secondary" />
              <template v-for="material in [target === 'floor' ? primary : secondary]" :key="material?.product_id">
                <button v-if="sales && material" @click="share(true)" class="text-primary py-2">
                  {{ t('tradeSell') }} ↗
                </button>
                <details class="min-w-0 rounded-xl bg-muted/50 p-2 tabular-nums" v-if="material">
                  <summary class="cursor-pointer text-primary">
                    {{ fw('plan') }} · L1 {{ material.total_boxes_level1 }} / L2 {{ material.total_boxes_level2 }}
                  </summary>
                  <div class="flex flex-wrap gap-2 items-center py-2">
                    <label>
                      {{ fw('area') }}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        class="w-16 rounded border bg-card p-1"
                        v-model.number="planArea"
                      />
                    </label>
                    <label>
                      {{ fw('loss') }}
                      <input
                        type="number"
                        min="0"
                        max="100"
                        class="w-14 rounded border bg-card p-1"
                        v-model.number="planLoss"
                      />
                    </label>
                    <template v-if="planArea > 0">
                      <template v-for="l in [1, 2]" :key="l">
                        <RouterLink
                          v-if="demand(material, l, planArea, planLoss)"
                          :to="{ path: '/catalog', query: { product: material.product_id, level: l } }"
                          class="inline-flex items-center min-h-10 px-2 rounded-lg bg-primary/10 text-primary font-semibold"
                        >
                          L{{ l }} · {{ demand(material, l, planArea, planLoss) }} {{ t('customer.catalog.box') }} ›
                        </RouterLink>
                        <span v-else class="text-muted-foreground">
                          L{{ l }} · {{ planLoss >= 0 && planLoss <= 100 ? fw('unknown') : fw('invalid') }}
                        </span>
                      </template>
                    </template>
                  </div>
                </details>
              </template>
            </div>
            <div
              v-if="facade && (target === 'wall' || secondary)"
              class="pb-1 px-2 flex flex-wrap gap-1 text-xs items-center"
            >
              <Button variant="outline" size="sm" :disabled="matching" @click="match">
                <Sparkles class="size-4" />
                {{ t(matching ? 'common.loading' : 'plans.match') }}
              </Button>
              <button
                v-for="p in suggestions"
                :key="p.product_id"
                class="text-primary rounded-xl bg-accent p-2"
                @click="pick(p.product_id)"
              >
                {{ p.model }}
              </button>
              <span v-if="suggestions.length">{{ t('plans.reason') }}</span>
            </div>
            <div :key="query" class="samples grid gap-1.5 px-2 pb-2 content-start flex-1 overflow-y-auto">
              <button
                v-for="p in matches"
                :key="p.product_id"
                class="relative min-w-0 rounded-xl overflow-hidden aspect-square"
                :title="p.model"
                :aria-pressed="(target === 'floor' ? floor : wall) === p.product_id"
                @click="pick(p.product_id)"
              >
                <ProductThumbnail :url="image(p)" class="size-full rounded-none border-0" />
                <Check
                  v-if="(target === 'floor' ? floor : wall) === p.product_id"
                  class="absolute right-1 top-1 size-5 p-1 bg-primary text-primary-foreground rounded-full"
                />
                <span
                  class="sample-code absolute inset-x-0 bottom-0 leading-tight font-semibold px-1 pb-1.5 pt-4 [overflow-wrap:anywhere]"
                  :class="p.model.length > 9 ? 'text-[10px] tracking-tight' : 'text-[11px]'"
                >
                  {{ p.model }}
                </span>
              </button>
              <TaskState v-if="!matches.length" class="col-span-full" kind="search" :title="t('gallery.empty')">
                <Button v-if="query || inStock || favorites.only.value" variant="outline" @click="clearGalleryFilters">
                  {{ t('common.clear') }}
                </Button>
              </TaskState>
            </div>
          </div>
          <div v-show="tool === 'estimate'" class="overflow-y-auto">
            <RoomEstimate
              v-if="primary"
              :space="space"
              :portal-target="drawer"
              v-model="measure"
              :floor="primary"
              :wall="secondary"
            />
          </div>
          <div v-show="tool === 'photo'" class="overflow-y-auto">
            <RoomPhoto :portal-target="drawer" :floor="floorImage" />
          </div>
        </dialog>
      </div>
      <Preview
        v-if="preview"
        v-model:split="split"
        v-model:dimensions="dimensions"
        :spec="primarySpec"
        :finish="floorSurface.finish"
        :span="floorSurface.span"
        :url="floorImage"
        :model="floorLabel"
        @close="closePreview"
      />
    </template>
  </div>
</template>
<style scoped>
.samples {
  grid-auto-rows: max-content;
  grid-template-columns: repeat(auto-fill, minmax(min(4.9rem, 23%), 1fr));
}
.samples :deep(.sample-face img) {
  transform: scale(1.1);
  transform-origin: center top;
}

.gallery {
  --tools-width: clamp(18rem, 30vw, 28rem);
  grid-template-columns: minmax(0, 1fr) var(--tools-width);
  grid-template-rows: auto minmax(0, 1fr);
}
.sample-code {
  color: white;
  background: linear-gradient(transparent, rgba(8, 20, 20, 0.74));
  text-shadow: 0 1px 3px #0007;
}
.samples button[aria-pressed='true']::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow:
    inset 0 0 0 2px hsl(var(--primary)),
    inset 0 0 0 3px white;
}
.samples button:hover .sample-code {
  background: linear-gradient(transparent, #063b33dc);
}
.surface-strip,
.tool-drawer {
  background: hsl(var(--card) / 0.86);
  border: 1px solid hsl(var(--card) / 0.68);
  backdrop-filter: none;
  box-shadow:
    0 6px 24px #0c30251a,
    0 1px 4px #0c302514;
}
.tool-tabs {
  margin: 9px 9px 0;
  border-radius: 15px;
}
.tool-tabs button {
  border-radius: 12px;
  font-weight: 600;
  line-height: 1.2;
}
.tool-tabs button[aria-pressed='true'] {
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
}
@media (min-width: 768px) {
  .scene-card {
    grid-area: 2/1/3/-1;
    padding-right: var(--tools-width);
    background: #e7edf0;
  }
  .scene-card:has(.facade) {
    background: linear-gradient(#abcae3, #edf3f6 68%, #d6d4ce);
  }
  .scene-card:has([data-light='1'].facade) {
    background: linear-gradient(#bbccd9, #f5efe5 68%, #d8d4cf);
  }
  .scene-card:has([data-light='2'].facade) {
    background: linear-gradient(#73a6d6, #d6eaff 68%, #afbfcf);
  }
  .tools-host {
    grid-area: 2/2/3/3;
    position: relative;
    margin: 12px 12px 12px 0;
    z-index: 2;
  }
  .surface-strip {
    bottom: 12px;
    left: 12px;
    width: min(25rem, calc(100% - var(--tools-width) - 164px));
    z-index: 3;
  }
  .surface-strip button[aria-pressed] {
    min-height: 46px;
  }
  .tool-drawer {
    border-radius: 20px;
  }
}
@media (min-width: 768px) and (max-width: 1000px) {
  .surface-strip .sample-face,
  .surface-strip span.border-dashed {
    display: none;
  }
}
.scene-bar {
  max-height: 35dvh;
  overflow: auto;
}
.gallery :deep(.showroom-panel) {
  --stage-height: 0px;
  min-height: 0;
}
.gallery :deep(.workbench) {
  min-height: 0;
}
.tool-drawer {
  position: static;
  margin: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  padding: 0;
  overflow: hidden;
}
.tool-drawer[open] {
  display: flex;
  flex-direction: column;
}
.tool-drawer::backdrop {
  background: #071c1944;
}
@media (max-width: 767px) {
  .gallery {
    display: flex;
    flex-direction: column;
  }
  .scene-card {
    flex: 1;
    border-radius: 0;
    border: 0;
  }
  .scene-bar,
  .surface-strip {
    position: absolute;
    inset-inline: 10px;
    z-index: 4;
    border-radius: 1.25rem;
    background: hsl(var(--card) / 0.94);
    box-shadow: 0 4px 22px #122c2426;
  }
  .surface-strip button[aria-pressed] {
    gap: 5px;
    padding-inline: 5px;
  }
  .surface-strip strong {
    font-size: 12px;
  }
  .surface-strip .sample-face,
  .surface-strip span.border-dashed {
    width: 26px;
    height: 30px;
  }
  .tool-drawer {
    background: hsl(var(--card) / 0.96);
  }
  .scene-bar {
    top: max(8px, env(safe-area-inset-top));
  }
  .scene-bar > div:first-child {
    gap: 3px;
  }
  .scene-bar :deep(button:not([role='combobox']):not(details button)),
  .gallery :deep(.zoom button),
  .gallery :deep(.stage-tools button) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    padding: 0;
    border-radius: 50%;
  }
  .scene-bar :deep([role='combobox']) {
    min-width: 0;
    height: 44px;
    width: 0;
  }
  .scene-bar details:not([open]) {
    padding: 0;
  }
  @media (max-width: 360px) {
    .scene-bar :deep([role='combobox']) {
      gap: 2px;
      padding-inline: 4px;
      font-size: 12px;
    }
    .scene-bar :deep([role='combobox'] .order-first) {
      display: none;
    }
    .surface-strip > button {
      padding-inline: 4px;
    }
    .surface-strip strong {
      font-size: 12px;
    }
  }
  .scene-bar summary {
    min-height: 44px;
    min-width: 44px;
    justify-content: center;
  }
  .scene-bar details:not([open]) summary > svg:last-child {
    display: none;
  }
  .scene-feedback:not(:empty) {
    padding: 6px 10px;
    line-height: 1.35;
  }
  .surface-strip button {
    min-width: 44px;
    min-height: 44px;
  }
  .floating-tools {
    min-width: 56px;
    min-height: 56px;
    position: absolute;
    right: 10px;
    bottom: max(11px, calc(env(safe-area-inset-bottom) + 1px));
    z-index: 4;
  }
  .surface-strip {
    right: 74px;
    bottom: max(10px, env(safe-area-inset-bottom));
  }
  .gallery :deep(.comparison-labels),
  .gallery :deep(.restore-tools),
  .gallery :deep(.stage-tools) {
    top: calc(var(--toolbar-height) + 8px + max(8px, env(safe-area-inset-top)));
  }
  .gallery :deep(.stage > .bottom-2) {
    bottom: calc(4.5rem + max(10px, env(safe-area-inset-bottom)));
  }
  .tool-drawer {
    position: fixed;
    inset: auto 0 0;
    height: min(73dvh, 42rem);
    border-radius: 1.5rem 1.5rem 0 0;
    padding-bottom: env(safe-area-inset-bottom);
  }
}

.room-choice,
.tool-tabs button,
.samples button,
.surface-strip button {
  transition:
    background-color 0.18s,
    border-color 0.18s,
    box-shadow 0.18s;
}
.room-choice:not([aria-pressed='true']):hover {
  background: hsl(var(--accent));
}
.room-choice[aria-pressed='true'] {
  box-shadow: 0 3px 8px #073d321c;
}
.tool-tabs button[aria-pressed='true'] {
  box-shadow:
    0 1px 5px #082a211a,
    inset 0 0 0 1px hsl(var(--primary) / 0.18);
}
.samples button[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px hsl(var(--primary));
}
.samples {
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.scene-bar,
.surface-strip {
  backdrop-filter: blur(18px) saturate(130%);
}
@media (prefers-reduced-motion: no-preference) {
  .scene-bar,
  .tool-drawer[open],
  .surface-strip {
    animation: enter-room 0.26s ease-out;
  }
  .tool-drawer[open] > div:not(.tool-tabs) {
    animation: enter-room 0.18s ease-out;
  }
  @keyframes enter-room {
    from {
      opacity: 0;
      transform: translateY(7px);
    }
  }
  @media (max-width: 767px) {
    .tool-drawer[open] {
      animation: rise 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    @keyframes rise {
      from {
        transform: translateY(100%);
      }
    }
  }
}
.surface-strip.floor-only {
  width: fit-content;
  max-width: min(15rem, calc(100% - var(--tools-width) - 156px));
  right: auto;
  border-radius: 999px;
  overflow: hidden;
}
.floor-only button {
  max-width: 100%;
  padding: 5px 10px 5px 5px;
  min-height: 44px;
  gap: 7px;
}
@media (max-width: 767px) {
  .surface-strip.floor-only {
    max-width: calc(100% - 94px);
    bottom: max(16px, calc(env(safe-area-inset-bottom) + 6px));
  }
}
</style>

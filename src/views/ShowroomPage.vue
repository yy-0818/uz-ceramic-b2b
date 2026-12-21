<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch, defineAsyncComponent } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { spaces, defaults, readPlan, areas, type Plan, type Space } from '@/lib/roomPlan'
import RoomEstimate from '@/components/product/RoomEstimate.vue'
import RoomPhoto from '@/components/product/RoomPhoto.vue'
import { recommend } from '@/lib/roomMatch'
import { useRoute } from 'vue-router'
import { ArrowLeftRight, ChevronRight, Check, Bookmark, Share2, Calculator, Images, LayoutGrid } from 'lucide-vue-next'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import ProductThumbnail from '@/components/product/ProductThumbnail.vue'
import { surface } from '@/lib/tileFinish'
import { tileSpecification, type TileSpecification } from '@/lib/tileSpecification'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import ProductShowroom from '@/components/product/ProductShowroom.vue'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
const Preview = defineAsyncComponent(() => import('@/components/product/ProductMaterialPreview.vue'))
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
const secondary = computed(() => rows.value.find((p) => p.product_id === wall.value))
const matches = computed(() =>
  rows.value.filter((p) => p.model.toLowerCase().includes(query.value.trim().toLowerCase())),
)
const split = ref<ShowroomLayout>({ columns: 0, rows: 0 })
const dimensions = ref<TileSpecification>()
watch(
  floor,
  () => {
    dimensions.value = undefined
    split.value = { columns: 0, rows: 0 }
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
const tools = [
  { id: 'materials', icon: LayoutGrid },
  { id: 'estimate', icon: Calculator },
  { id: 'photo', icon: Images },
] as const
const tool = ref<(typeof tools)[number]['id']>('materials')
const toolbar = ref<HTMLElement>()
const library = ref<HTMLDetailsElement>()
function selectSurface(slot: 'floor' | 'wall') {
  target.value = slot
  tool.value = 'materials'
}
function pick(id: string) {
  if (window.matchMedia('(max-width:1023px)').matches) toolbar.value?.scrollIntoView({ block: 'start' })
  if (target.value === 'wall') wall.value = id
  else floor.value = id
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
const primarySpec = computed(() => primary.value && spec(primary.value))
const space = ref<Space>('living'),
  measure = ref({ ...defaults }),
  version = ref(0)
const saved = ref<Plan[]>([]),
  message = ref(''),
  link = ref('')
const storageKey = computed(() => (appUser.value?.id ? 'tileport:plans:' + appUser.value.id : ''))
watch(
  storageKey,
  (key) => {
    saved.value = []
    if (!key) return
    try {
      const data = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(data)) saved.value = data.map((x) => readPlan(JSON.stringify(x))).filter((x): x is Plan => !!x)
    } catch {
      message.value = 'feedback.failed'
    }
  },
  { immediate: true },
)
const current = computed(() =>
  JSON.stringify({
    floor: floor.value,
    wall: wall.value,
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
function persist(list: Plan[]) {
  if (!storageKey.value) return
  try {
    localStorage.setItem(storageKey.value, JSON.stringify(list))
    saved.value = list
    message.value = 'plans.saved'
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
  persist([p, ...saved.value.filter((x) => JSON.stringify(x) !== JSON.stringify(p))])
}
function restore(p?: Plan) {
  if (!p || ![p.floor, p.wall].every((id) => !id || rows.value.some((x) => x.product_id === id))) {
    message.value = 'plans.missing'
    return
  }
  floor.value = p.floor
  wall.value = p.wall
  space.value = p.space
  measure.value = { ...p.measure }
  split.value = { ...p.split, settings: p.split.settings ? { ...p.split.settings } : undefined }
  if (library.value) library.value.open = false
  dimensions.value = split.value.settings?.size
  version.value++
  target.value = 'floor'
  query.value = ''
}
function restoreLink() {
  if (route.query.plan !== undefined) restore(readPlan(String(route.query.plan)))
}
watch(() => route.query.plan, restoreLink)
async function share() {
  if (!readPlan(current.value)) {
    message.value = 'plans.invalid'
    return
  }
  const url = new URL('/showroom', location.origin)
  url.searchParams.set('plan', current.value)
  link.value = url.href
  try {
    await navigator.clipboard.writeText(url.href)
    if (link.value === url.href) message.value = 'plans.copied'
  } catch {
    message.value = 'plans.share'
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
</script>
<template>
  <div class="gallery grid grid-cols-1 items-start gap-2 lg:grid-cols-[minmax(0,1fr)_clamp(21rem,32vw,29rem)]">
    <Card v-if="loading || failed || !primary" class="p-8 text-center lg:col-span-2">
      <Button v-if="failed" @click="load">{{ t('feedback.failed') }} · {{ t('common.refresh') }}</Button>
      <p v-else>{{ t(loading ? 'common.loading' : 'gallery.empty') }}</p>
    </Card>
    <template v-else>
      <Card class="min-w-0 p-1 lg:col-span-2">
        <div ref="toolbar" class="scroll-mt-24 flex flex-wrap items-center gap-1">
          <div class="flex flex-1 min-w-0 overflow-auto gap-0.5">
            <button
              v-for="item in spaces"
              :key="item"
              class="px-1.5 sm:px-3 min-h-10 rounded-xl text-xs sm:text-sm whitespace-nowrap aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              :aria-pressed="space === item"
              @click="space = item"
            >
              {{ t('plans.' + item) }}
            </button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            :title="t('plans.save')"
            class="px-2 gap-1"
            :disabled="!storageKey || !areas(measure)"
            @click="save"
          >
            <Bookmark class="size-4" />
            <span class="max-sm:sr-only">{{ t('plans.save') }}</span>
          </Button>
          <Button size="sm" :title="t('plans.share')" class="px-2 gap-1" :disabled="!areas(measure)" @click="share">
            <Share2 class="size-4" />
            <span class="max-sm:sr-only">{{ t('plans.share') }}</span>
          </Button>
          <details
            ref="library"
            v-if="saved.length"
            class="text-xs p-2 max-w-full max-h-64 overflow-auto open:basis-full"
          >
            <summary class="cursor-pointer">{{ t('plans.mine') }} · {{ saved.length }}</summary>
            <div v-for="(p, i) in saved" :key="i" class="flex items-center gap-2 border-t py-1">
              <button class="text-left flex-1 py-2" @click="restore(p)">
                {{ t('plans.' + p.space) }} ·
                {{
                  [p.floor, p.wall]
                    .filter(Boolean)
                    .map((id) => rows.find((x) => x.product_id === id)?.model || '—')
                    .join(' / ')
                }}
                · {{ p.measure.length }} × {{ p.measure.width }} m
              </button>
              <Button variant="ghost" size="sm" @click="persist(saved.filter((_, j) => j !== i))">
                {{ t('plans.remove') }}
              </Button>
            </div>
          </details>
        </div>
        <p role="status" class="text-xs px-2">{{ message ? t(message) : '' }}</p>
        <input
          v-if="link"
          class="border rounded-lg w-full text-sm p-2 bg-background"
          readonly
          :aria-label="t('plans.share')"
          :value="link"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </Card>
      <Card class="overflow-hidden min-w-0">
        <ProductShowroom
          :key="JSON.stringify([floor, wall, space, version])"
          :space="space"
          @layout="split = $event"
          initial-mode="floor"
          :wall-tile="pair"
          :model="primary.model"
          :url="image(primary)"
          :urls="primary.image_urls"
          :paused="preview"
          :split="split"
          :spec="primarySpec"
          :finish="finish(primary).finish"
          :span="finish(primary).span"
          v-model:dimensions="dimensions"
          @preview="preview = true"
        />
        <div class="border-t p-1.5 flex items-center gap-1">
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
              class="flex-1 rounded-xl border text-left px-2 py-1 min-w-0 sm:flex sm:items-center sm:gap-2 min-h-10 aria-pressed:border-primary aria-pressed:bg-accent"
              :aria-pressed="target === slot"
              @click="selectSurface(slot)"
            >
              <span class="block text-xs text-muted-foreground">{{ t('gallery.' + slot) }}</span>
              <strong class="block text-sm truncate">
                {{ slot === 'floor' ? primary.model : secondary?.model || t('gallery.plain') }}
              </strong>
            </button>
          </template>
        </div>
      </Card>
      <div class="relative min-w-0 lg:self-stretch">
        <Card class="flex flex-col min-w-0 overflow-hidden lg:absolute lg:inset-0">
          <div class="flex p-1 gap-1 border-b">
            <button
              v-for="entry in tools"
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
            <div class="flex items-center gap-1 px-2 py-1.5">
              <Input
                v-model="query"
                class="min-w-0 flex-1 h-10"
                type="search"
                :aria-label="t('gallery.search')"
                :placeholder="t('gallery.search')"
              />
              <Button v-if="target === 'wall' && wall" variant="ghost" size="sm" @click="wall = ''">
                {{ t('gallery.plain') }}
              </Button>
              <RouterLink
                v-if="target === 'floor' || wall"
                class="shrink-0 text-xs text-primary flex items-center min-h-10"
                :to="{ path: '/catalog', query: { product: target === 'floor' ? floor : wall } }"
              >
                {{ t('gallery.product') }}
                <ChevronRight class="size-4" />
              </RouterLink>
            </div>
            <div v-if="target === 'wall' || secondary" class="pb-1 px-2 flex flex-wrap gap-1 text-xs items-center">
              <Button variant="outline" size="sm" :disabled="matching" @click="match">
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
            <div
              :key="query"
              class="samples grid gap-1.5 px-2 pb-2 content-start max-lg:max-h-[clamp(9rem,calc(70svh-26rem),17rem)] lg:flex-1 overflow-y-auto"
            >
              <button
                v-for="p in matches"
                :key="p.product_id"
                class="relative flex flex-col min-w-0 rounded-xl border overflow-hidden aria-pressed:border-primary aria-pressed:bg-accent hover:border-primary"
                :aria-pressed="(target === 'floor' ? floor : wall) === p.product_id"
                @click="pick(p.product_id)"
              >
                <ProductThumbnail :url="image(p)" class="w-full aspect-[3/2] rounded-none border-0" />
                <Check
                  v-if="(target === 'floor' ? floor : wall) === p.product_id"
                  class="absolute right-1 top-1 size-5 p-1 bg-primary text-primary-foreground rounded-full"
                />
                <span
                  class="block w-full leading-tight font-medium px-0.5 py-1 [overflow-wrap:anywhere]"
                  :class="p.model.length > 9 ? 'text-[10px] tracking-tight' : 'text-[11px]'"
                >
                  {{ p.model }}
                </span>
              </button>
              <p v-if="!matches.length" class="col-span-full p-4 text-sm">{{ t('gallery.empty') }}</p>
            </div>
            <p class="hidden lg:block text-[11px] text-muted-foreground px-2 py-1 border-t">{{ t('gallery.note') }}</p>
          </div>
          <div v-show="tool === 'estimate'" class="overflow-y-auto">
            <RoomEstimate v-model="measure" :floor="primary" :wall="secondary" />
          </div>
          <div v-show="tool === 'photo'" class="overflow-y-auto">
            <RoomPhoto :floor="image(primary)" :wall="secondary && image(secondary)" />
          </div>
        </Card>
      </div>
      <Preview
        v-if="preview"
        v-model:split="split"
        v-model:dimensions="dimensions"
        :spec="primarySpec"
        :finish="finish(primary).finish"
        :span="finish(primary).span"
        :url="image(primary)"
        :model="primary.model"
        @close="closePreview"
      />
    </template>
  </div>
</template>
<style scoped>
.samples {
  grid-auto-rows: max-content;
  grid-template-columns: repeat(auto-fill, minmax(4.65rem, 1fr));
}
.samples :deep(.sample-face img) {
  transform: scale(1.1);
  transform-origin: center top;
}
.gallery :deep(.modes) {
  padding: 3px 5px;
}
.gallery :deep(.modes button) {
  min-height: 2.375rem;
}
.gallery :deep(.showroom-panel) {
  --stage-height: clamp(12rem, 30svh, 21rem);
}
@media (min-width: 1024px) {
  .gallery :deep(.showroom-panel) {
    --stage-height: clamp(18rem, calc(100svh - 18rem), 44rem);
  }
}
</style>

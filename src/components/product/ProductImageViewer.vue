<script setup lang="ts">
import { catalogCors, visibleTileFraction } from '@/lib/catalogCaption'
import { sampleStyle, sampleRegion } from '@/lib/catalogSheets'
import { computed, nextTick, ref, watch } from 'vue'
import { ZoomIn, ZoomOut, RotateCcw, Loader2, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { productImageGallery, productImageUrl } from '@/lib/productImages'

const props = defineProps<{
  open: boolean
  url: string
  urls?: string[]
  model: string
  mobileFullscreen?: boolean
  cropBanner?: boolean
}>()
const emit = defineEmits<{ 'update:open': [boolean] }>()
const { t } = useI18n()
const scale = ref(1)
const loading = ref(true)
const aspect = ref(1)
const fraction = ref(1)
function imageLoaded(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  fraction.value = props.cropBanner && !region.value ? visibleTileFraction(image) : 1
  aspect.value = image.naturalWidth / image.naturalHeight
  loading.value = false
}
const failed = ref(false)
const retryCount = ref(0)
const viewport = ref<HTMLElement | null>(null)
const gallery = computed(() => {
  const urls = productImageGallery(null, props.urls)
  return urls.includes(props.url) ? urls : productImageGallery(props.url, urls)
})
const selected = ref(props.url)
const source = computed(() => productImageUrl(selected.value, 'zoom'))
const region = computed(() => (props.cropBanner ? sampleRegion(selected.value) : undefined))
const displayAspect = computed(() => aspect.value / fraction.value)
function step(delta: number) {
  const index = gallery.value.indexOf(selected.value)
  selected.value = gallery.value[(index + delta + gallery.value.length) % gallery.value.length]
}
watch(
  () => props.url,
  (url) => {
    selected.value = url
  },
)
type Point = { x: number; y: number }
const pointers = new Map<number, Point>()
let pinch: { distance: number; scale: number; anchor: Point } | undefined
let zoomRevision = 0
watch(
  () => [props.open, selected.value],
  () => {
    scale.value = 1
    failed.value = false
    loading.value = true
    pointers.clear()
    pinch = undefined
    zoomRevision++
    viewport.value?.scrollTo?.(0, 0)
  },
)
function retry() {
  retryCount.value++
  failed.value = false
  loading.value = true
}
function onImageError() {
  failed.value = true
  loading.value = false
}
function imagePoint(element: HTMLElement, point: Point): Point {
  return {
    x: (element.scrollLeft + point.x) / scale.value,
    y: (element.scrollTop + point.y) / scale.value,
  }
}
function applyZoom(element: HTMLElement, value: number, anchor: Point, point: Point) {
  const revision = ++zoomRevision
  const next = Math.max(1, Math.min(3, value))
  scale.value = next
  // Apply the anchor after the new image dimensions become scrollable.
  void nextTick(() => {
    if (revision !== zoomRevision || viewport.value !== element) return
    element.scrollTo(next === 1 ? 0 : anchor.x * next - point.x, next === 1 ? 0 : anchor.y * next - point.y)
  })
}
function zoom(value: number) {
  const element = viewport.value
  if (!element) return
  const center = { x: element.clientWidth / 2, y: element.clientHeight / 2 }
  applyZoom(element, value, imagePoint(element, center), center)
}
function pinchPosition(element: HTMLElement) {
  const [first, second] = pointers.values()
  const rect = element.getBoundingClientRect()
  return {
    center: { x: (first.x + second.x) / 2 - rect.left, y: (first.y + second.y) / 2 - rect.top },
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
  }
}
function start(event: PointerEvent) {
  const element = viewport.value
  if (!element || loading.value || event.button !== 0 || pointers.size >= 2) return
  if (event.pointerType !== 'touch' && (scale.value === 1 || pointers.size)) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  element.setPointerCapture(event.pointerId)
  if (pointers.size === 2) {
    const { center, distance } = pinchPosition(element)
    pinch = { distance, scale: scale.value, anchor: imagePoint(element, center) }
  }
}
function move(event: PointerEvent) {
  const element = viewport.value
  const previous = pointers.get(event.pointerId)
  if (!element || !previous) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pinch) {
    const { center, distance } = pinchPosition(element)
    applyZoom(element, (pinch.scale * distance) / pinch.distance, pinch.anchor, center)
  } else if (scale.value > 1) {
    element.scrollLeft -= event.clientX - previous.x
    element.scrollTop -= event.clientY - previous.y
  }
}
function end(event: PointerEvent) {
  if (pointers.delete(event.pointerId)) pinch = undefined
}
</script>

<template>
  <Dialog
    :open="open"
    :title="model"
    size="xl"
    focus-content
    lightbox
    :mobile-fullscreen="mobileFullscreen"
    :class="`max-w-screen-2xl [&>header]:min-h-[3.5rem] [&>header]:py-3 [&_.dialog-body]:flex [&_.dialog-body]:flex-col [&_.dialog-body]:overflow-hidden [&_.dialog-body]:p-2 sm:[&_.dialog-body]:p-3 [&_.dialog-footer]:px-1.5 [&_.dialog-footer]:py-1.5 sm:[&_.dialog-footer]:py-2 ${mobileFullscreen ? 'product-image-fullscreen' : ''}`"
    @update:open="emit('update:open', $event)"
  >
    <div
      class="product-image-stage relative h-[min(84dvh,65rem)] min-h-0 touch-none overflow-hidden rounded-xl border border-border bg-muted/60"
    >
      <div
        v-if="failed"
        role="alert"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground"
      >
        <p>{{ t('productMedia.loadFailed') }}</p>
        <Button variant="outline" class="text-foreground" @click="retry">
          {{ t('productMedia.retry') }}
        </Button>
      </div>
      <div
        v-else
        ref="viewport"
        tabindex="0"
        :aria-label="t('productMedia.enlarge', { model })"
        class="scrollbar-none h-full touch-none overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        :class="scale > 1 ? 'cursor-grab active:cursor-grabbing' : ''"
        @pointerdown="start"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="end"
        @lostpointercapture="end"
        @dblclick="!loading && zoom(scale === 1 ? 2 : 1)"
        @keydown.left="scale === 1 && gallery.length > 1 && step(-1)"
        @keydown.right="scale === 1 && gallery.length > 1 && step(1)"
        @wheel.ctrl.prevent
      >
        <div
          v-if="open"
          class="grid place-items-center [container-type:size]"
          :style="{ width: `${scale * 100}%`, height: `${scale * 100}%` }"
        >
          <div
            class="relative overflow-hidden"
            :class="{ 'size-full': region }"
            :style="
              region ? undefined : { width: `min(100cqw, ${100 * displayAspect}cqh)`, aspectRatio: displayAspect }
            "
          >
            <img
              :key="retryCount"
              :style="region ? sampleStyle(selected) : undefined"
              :crossorigin="catalogCors(source)"
              :src="source ?? undefined"
              :alt="model"
              decoding="async"
              draggable="false"
              class="block w-full select-none"
              :class="{ 'sheet-face': region }"
              @load="imageLoaded"
              @error="onImageError"
            />
          </div>
        </div>
      </div>
      <div
        v-if="loading && !failed"
        role="status"
        class="pointer-events-none absolute inset-0 grid place-content-center text-muted-foreground"
      >
        <Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
        <span class="sr-only">{{ t('productMedia.loading') }}</span>
      </div>
    </div>
    <template #footer>
      <div class="flex flex-wrap items-center justify-center gap-1 sm:gap-3">
        <div v-if="gallery.length > 1" class="flex shrink-0 items-center rounded-full border border-border/70 bg-card">
          <Button
            variant="ghost"
            size="icon"
            class="h-11 w-11 rounded-full"
            :aria-label="t('productMedia.previous')"
            @click="step(-1)"
          >
            <ChevronLeft class="h-4 w-4" />
          </Button>
          <span class="min-w-7 text-center text-xs tabular-nums" aria-live="polite">
            {{ gallery.indexOf(selected) + 1 }}/{{ gallery.length }}
          </span>
          <Button
            variant="ghost"
            size="icon"
            class="h-11 w-11 rounded-full"
            :aria-label="t('productMedia.next')"
            @click="step(1)"
          >
            <ChevronRight class="h-4 w-4" />
          </Button>
        </div>
        <div class="flex shrink-0 items-center rounded-full border border-border/70 bg-card">
          <Button
            variant="ghost"
            size="icon"
            class="h-11 w-11 rounded-full"
            :disabled="scale <= 1 || loading || failed"
            :aria-label="t('productMedia.zoomOut')"
            @click="zoom(scale - 0.5)"
          >
            <ZoomOut class="h-4 w-4" />
          </Button>
          <span class="w-8 text-center text-xs tabular-nums sm:w-12" aria-live="polite">
            {{ Math.round(scale * 100) }}%
          </span>
          <Button
            variant="ghost"
            size="icon"
            class="h-11 w-11 rounded-full"
            :disabled="scale >= 3 || loading || failed"
            :aria-label="t('productMedia.zoomIn')"
            @click="zoom(scale + 0.5)"
          >
            <ZoomIn class="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            class="h-11 w-11 rounded-full"
            :disabled="scale === 1"
            :title="t('productMedia.fit')"
            :aria-label="t('productMedia.fit')"
            @click="zoom(1)"
          >
            <RotateCcw class="h-4 w-4" />
          </Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>

<style>
@media (max-width: 639px), (max-width: 1023px) and (pointer: coarse) {
  .product-image-fullscreen > header {
    padding-top: max(0.75rem, env(safe-area-inset-top));
  }
  .product-image-fullscreen > button {
    top: max(0.5rem, env(safe-area-inset-top));
  }
  .product-image-fullscreen > .dialog-body {
    padding: 0;
  }
  .product-image-fullscreen .product-image-stage {
    flex: 1;
    height: auto;
    border: 0;
    border-radius: 0;
  }
  .product-image-fullscreen > .dialog-footer {
    padding-bottom: max(0.375rem, env(safe-area-inset-bottom));
  }
}
</style>

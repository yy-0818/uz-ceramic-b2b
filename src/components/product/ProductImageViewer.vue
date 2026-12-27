<script setup lang="ts">
import { catalogCors, visibleTileFraction } from '@/lib/catalogCaption'
import { sampleStyle, sampleRegion } from '@/lib/catalogSheets'
import { motionAllowed } from '@/directives/change'
import { computed, nextTick, ref, watch, onBeforeUnmount } from 'vue'
import { ZoomIn, ZoomOut, RotateCcw, Loader2, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { productImageGallery, productImageUrl } from '@/lib/productImages'

const props = defineProps<{
  open: boolean
  origin?: HTMLElement | null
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
  void nextTick(() => {
    const element = picture.value
    if (!element || !motionAllowed() || closing) return
    const from = entering ? originFrame(element) : { translate: direction * 26 + 'px 0', opacity: 0.55 }
    entering = false
    element.animate([from, { translate: '0 0', scale: '1', opacity: 1 }], {
      duration: 230,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    })
  })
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
const picture = ref<HTMLElement>()
const rail = ref<HTMLElement>()
let wasDrag = false
const hiddenTools = ref(false)
const vertical = ref(0)
const horizontal = ref(0)
let entering = true,
  closing = false,
  direction = 1
let tapTimer = 0
let first: Point | undefined
let axis: 'x' | 'y' | undefined
function originFrame(el: HTMLElement) {
  const start = props.origin?.getBoundingClientRect()
  const end = el.getBoundingClientRect()
  if (!start?.width || !end.width || !end.height || start.bottom <= 0 || start.top >= innerHeight)
    return { opacity: 0.3, scale: '.94' }
  const dx = start.left + start.width / 2 - end.left - end.width / 2
  const dy = start.top + start.height / 2 - end.top - end.height / 2
  return {
    translate: dx + 'px ' + dy + 'px',
    scale: String(Math.min(1, start.width / end.width, start.height / end.height)),
    opacity: 0.4,
  }
}
async function close() {
  if (closing) return
  closing = true
  clearTimeout(tapTimer)
  const el = picture.value
  if (el && motionAllowed() && !loading.value && scale.value === 1) {
    el.getAnimations().forEach((a) => a.cancel())
    await el
      .animate([{ translate: '0 0', scale: '1', opacity: 1 }, originFrame(el)], {
        duration: 170,
        easing: 'ease-in',
        fill: 'forwards',
      })
      .finished.catch(() => {})
  }
  emit('update:open', false)
}
function resetSwipe() {
  axis = first = undefined
  horizontal.value = vertical.value = 0
}
onBeforeUnmount(() => clearTimeout(tapTimer))
watch(
  () => props.open,
  (open) => {
    if (open) {
      entering = true
      closing = false
      hiddenTools.value = false
    }
  },
)
function step(delta: number) {
  direction = delta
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
    resetSwipe()
    clearTimeout(tapTimer)
    void nextTick(() => {
      const active = rail.value?.querySelector<HTMLElement>('[aria-pressed=true]')
      if (rail.value && active)
        rail.value.scrollTo({
          left: active.offsetLeft - (rail.value.clientWidth - active.offsetWidth) / 2,
          behavior: motionAllowed() ? 'smooth' : 'instant',
        })
    })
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
  clearTimeout(tapTimer)
  hiddenTools.value = false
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
  if (!element || event.button !== 0 || pointers.size >= 2) return
  if ((loading.value && pointers.size) || closing || (event.pointerType !== 'touch' && pointers.size)) return
  clearTimeout(tapTimer)
  wasDrag = !!pointers.size
  if (!pointers.size && scale.value === 1) first = { x: event.clientX, y: event.clientY }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  element.setPointerCapture(event.pointerId)
  if (pointers.size === 2) {
    resetSwipe()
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
  } else if (first) {
    const dx = event.clientX - first.x,
      dy = event.clientY - first.y
    if (!axis && Math.hypot(dx, dy) > 9) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    if (axis) wasDrag = true
    if (axis === 'x' && gallery.value.length > 1) horizontal.value = dx * 0.52
    if (axis === 'y') vertical.value = Math.max(0, dy * 0.8)
  }
}
function end(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return
  pinch = undefined
  if (first && event.type === 'pointerup' && scale.value === 1) {
    if (axis === 'y' && vertical.value > 72) {
      void close()
      return
    }
    if (axis === 'x' && Math.abs(horizontal.value) > 26) step(horizontal.value < 0 ? 1 : -1)
    if (!axis && !loading.value)
      tapTimer = window.setTimeout(() => {
        hiddenTools.value = !hiddenTools.value
      }, 265)
  }
  const el = picture.value
  if (el && motionAllowed() && (vertical.value || horizontal.value) && Math.abs(horizontal.value) <= 26)
    el.animate([{ translate: horizontal.value + 'px ' + vertical.value + 'px' }, { translate: '0 0' }], {
      duration: 190,
      easing: 'ease-out',
    })
  resetSwipe()
}
</script>

<template>
  <Dialog
    :open="open"
    :lightbox-drag="vertical"
    :title="model"
    size="xl"
    focus-content
    lightbox
    :mobile-fullscreen="mobileFullscreen"
    :class="`max-w-screen-2xl ${hiddenTools ? 'viewer-quiet' : ''} [&>header]:min-h-[3.5rem] [&>header]:py-3 [&_.dialog-body]:flex [&_.dialog-body]:flex-col [&_.dialog-body]:overflow-hidden [&_.dialog-body]:p-2 sm:[&_.dialog-body]:p-3 [&_.dialog-footer]:px-1.5 [&_.dialog-footer]:py-1.5 sm:[&_.dialog-footer]:py-2 ${mobileFullscreen ? 'product-image-fullscreen' : ''}`"
    @update:open="!$event && close()"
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
        @dblclick="!wasDrag && !loading && zoom(scale === 1 ? 2 : 1)"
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
            ref="picture"
            class="relative overflow-hidden"
            :class="{ 'size-full': region }"
            :style="[
              region ? undefined : { width: `min(100cqw, ${100 * displayAspect}cqh)`, aspectRatio: displayAspect },
              horizontal ? { translate: horizontal + 'px 0' } : undefined,
            ]"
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
      <div class="min-w-0 w-full">
        <div
          v-if="gallery.length > 1"
          ref="rail"
          class="relative mx-auto mb-1 flex w-fit max-w-full gap-1 overflow-x-auto scrollbar-none"
        >
          <button
            v-for="(uri, index) in gallery"
            :key="uri"
            type="button"
            class="size-11 shrink-0 overflow-hidden rounded-lg border-2 border-transparent p-0.5 aria-pressed:border-primary"
            :aria-label="model + ' ' + (index + 1) + '/' + gallery.length"
            :aria-pressed="uri === selected"
            @click="step(index - gallery.indexOf(selected))"
          >
            <img
              :src="productImageUrl(uri, 'list') ?? undefined"
              loading="lazy"
              class="size-full rounded object-cover"
              alt=""
            />
          </button>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-1 sm:gap-3">
          <div
            v-if="gallery.length > 1"
            class="flex shrink-0 items-center rounded-full border border-border/70 bg-card"
          >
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
      </div>
    </template>
  </Dialog>
</template>

<style>
.viewer-quiet > :is(header, .dialog-footer, button) {
  opacity: 0;
  pointer-events: none;
}
.viewer-quiet > :is(header, .dialog-footer, button):focus-within {
  opacity: 1;
  pointer-events: auto;
}
@media (prefers-reduced-motion: no-preference) {
  .dialog-lightbox-content > :is(header, .dialog-footer, button) {
    transition: opacity 160ms;
  }
}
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

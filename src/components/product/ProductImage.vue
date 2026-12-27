<script setup lang="ts">
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import { catalogCors } from '@/lib/catalogCaption'
import { sampleStyle, fitCatalogImage } from '@/lib/catalogSheets'
import { computed, defineAsyncComponent, onDeactivated, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ImageOff, ZoomIn, Pause, Play } from 'lucide-vue-next'
import { productImageUrl, productImageGallery, type ImageVariant } from '@/lib/productImages'
import { useVisibleCarousel } from '@/composables/useVisibleCarousel'
import { useI18n } from '@/lib/i18n'

const props = withDefaults(
  defineProps<{
    url: string | null | undefined
    urls?: string[] | null
    model: string
    variant?: ImageVariant
    zoomable?: boolean
    mobileFullscreen?: boolean
    showcase?: boolean
    lazy?: boolean
    compact?: boolean
    catalog?: boolean
    mediaClass?: string
    captionClass?: string
  }>(),
  { variant: 'list', zoomable: false, lazy: true },
)
const Viewer = defineAsyncComponent(() => import('./ProductImageViewer.vue'))
const { t } = useI18n()
const root = ref<HTMLElement | null>(null)
const gallery = computed(() => productImageGallery(props.url, props.urls))
const count = computed(() => gallery.value.length)
const index = ref(0)
function selectSlide(position: number) {
  index.value = position
  stopped.value = true
}
const failed = ref(new Set<string>())
const open = ref(false)
const hovering = ref(false)
const focused = ref(false)
const stopped = ref(false)
const current = computed(() => gallery.value[index.value])
function cropCatalogImage(event: Event) {
  if (!props.catalog && !props.showcase) return
  const image = event.currentTarget as HTMLImageElement
  image.style.setProperty(
    '--tile-visible',
    String(fitCatalogImage(image, props.showcase && !image.closest('.tile-thumbnail'))),
  )
}
function openViewer(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true })
  open.value = true
}
function step(delta: number) {
  index.value = (index.value + delta + count.value) % count.value
}
const { loaded, paused } = useVisibleCarousel(root, count, () => step(1))
watch([hovering, focused, stopped, open], () => {
  paused.value = hovering.value || focused.value || stopped.value || open.value
})
watch(
  () => gallery.value.join('\n'),
  () => {
    index.value = 0
    failed.value = new Set()
    open.value = false
  },
)
onDeactivated(() => {
  open.value = false
})
</script>

<template>
  <div
    ref="root"
    class="relative"
    :class="{
      'h-full w-full': !mediaClass && !showcase,
      'isolate overflow-hidden': showcase,
    }"
    @mouseenter="hovering = true"
    @mouseleave="hovering = false"
    @focusin="focused = true"
    @focusout="focused = !!root?.contains($event.relatedTarget as Node)"
  >
    <div
      class="relative h-full w-full overflow-hidden"
      :class="[
        mediaClass,
        { 'sample-face': catalog || showcase, 'tile-thumbnail': catalog && !showcase },
        showcase ? '!absolute inset-0' : 'bg-muted/30',
      ]"
    >
      <template v-if="loaded || !lazy">
        <ProgressivePhoto
          v-for="(imageUrl, position) in gallery"
          :inactive="position !== index"
          :key="imageUrl"
          :style="catalog || showcase ? sampleStyle(imageUrl) : undefined"
          :crossorigin="catalogCors(imageUrl)"
          :src="productImageUrl(imageUrl, variant) ?? undefined"
          :alt="model"
          loading="eager"
          decoding="async"
          :aria-hidden="position !== index"
          draggable="false"
          class="absolute inset-0 h-full w-full object-contain"
          :class="position === index && !failed.has(imageUrl) ? 'visible' : 'invisible'"
          @load="cropCatalogImage"
          @error="failed.add(imageUrl)"
        />
      </template>
      <div
        v-if="!current || failed.has(current)"
        class="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground/60"
        :class="{ 'min-h-16': !compact, 'sample-placeholder': catalog }"
      >
        <ImageOff v-if="!catalog" :class="compact ? 'h-5 w-5' : 'h-7 w-7'" />
        <span :class="compact || catalog ? 'sr-only' : 'text-xs'">
          {{ t(current ? 'productMedia.loadFailed' : 'customer.catalog.noImage') }}
        </span>
      </div>
      <button
        v-if="zoomable && current && !failed.has(current)"
        type="button"
        :aria-label="t('productMedia.enlarge', { model })"
        class="absolute inset-0 z-[1] !cursor-zoom-in rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        @click.stop="openViewer"
      />
      <slot name="badge" />
    </div>
    <div
      v-if="showcase && (count > 1 || $slots.preview)"
      class="absolute bottom-2 right-2 z-10 flex max-w-[calc(100%-10rem)] items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl bg-card/90 p-0.5 shadow-sm backdrop-blur sm:bottom-4 sm:right-4 sm:max-w-[calc(100%-12rem)]"
    >
      <slot name="preview" />
      <button
        v-if="count === 1 && zoomable && current && !failed.has(current)"
        type="button"
        class="ml-auto flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:bg-muted"
        @click.stop="openViewer"
      >
        <ZoomIn class="h-4 w-4" />
        {{ t('productMedia.zoomIn') }}
      </button>
      <button
        v-for="(imageUrl, position) in count > 1 ? gallery : []"
        :key="imageUrl"
        type="button"
        :aria-label="t('productMedia.viewSlide', { n: position + 1 })"
        :aria-pressed="position === index"
        class="sample-face tile-thumbnail relative h-9 w-10 shrink-0 overflow-hidden rounded-lg border-2 text-muted-foreground hover:border-primary/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-14"
        :class="position === index ? 'border-primary ring-1 ring-inset ring-primary' : 'border-border/80'"
        @click="selectSlide(position)"
      >
        <ImageOff v-if="failed.has(imageUrl)" class="h-4 w-4" aria-hidden="true" />
        <ProgressivePhoto
          v-else
          :style="catalog || showcase ? sampleStyle(imageUrl) : undefined"
          :crossorigin="catalogCors(imageUrl)"
          :src="productImageUrl(imageUrl, variant) ?? undefined"
          alt=""
          decoding="async"
          draggable="false"
          class="absolute inset-0 h-full w-full rounded-[5px] object-cover"
          @load="cropCatalogImage"
        />
      </button>
    </div>
    <div
      v-if="$slots.caption || count > 1"
      :class="
        $slots.caption
          ? ['flex min-w-0 items-center justify-between gap-1.5', captionClass]
          : showcase
            ? 'absolute bottom-2 left-2 z-10 overflow-hidden rounded-full bg-card/90 shadow-sm backdrop-blur sm:bottom-4 sm:left-4'
            : 'absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-background/90 p-1 shadow-sm'
      "
    >
      <slot name="caption" />
      <div v-if="count > 1" class="flex shrink-0 items-center rounded-md bg-muted/60 text-muted-foreground" @click.stop>
        <button
          type="button"
          class="grid place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :class="mobileFullscreen ? 'h-10 w-9' : 'h-8 w-6'"
          :aria-label="t('productMedia.previous')"
          @click="step(-1)"
        >
          <ChevronLeft class="h-3.5 w-3.5" />
        </button>
        <span class="px-0.5 text-center text-[10px] tabular-nums">{{ index + 1 }}/{{ count }}</span>
        <button
          type="button"
          class="grid place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :class="mobileFullscreen ? 'h-10 w-9' : 'h-8 w-6'"
          :aria-label="t('productMedia.next')"
          @click="step(1)"
        >
          <ChevronRight class="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          class="grid place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :class="mobileFullscreen ? 'h-10 w-9' : 'h-8 w-6'"
          :aria-label="t(stopped ? 'productMedia.play' : 'productMedia.pause')"
          @click="stopped = !stopped"
        >
          <component :is="stopped ? Play : Pause" class="h-3 w-3" />
        </button>
      </div>
    </div>
    <Viewer
      v-if="open && current"
      v-model:open="open"
      :origin="root"
      :url="current"
      :urls="gallery"
      :model="model"
      :mobile-fullscreen="mobileFullscreen"
      :crop-banner="showcase"
    />
  </div>
</template>

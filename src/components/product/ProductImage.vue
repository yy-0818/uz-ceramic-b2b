<script setup lang="ts">
import { computed, defineAsyncComponent, onDeactivated, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ImageOff, Pause, Play, ZoomIn } from 'lucide-vue-next'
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
    lazy?: boolean
    compact?: boolean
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
const failed = ref(new Set<string>())
const open = ref(false)
const hovering = ref(false)
const focused = ref(false)
const stopped = ref(false)
const current = computed(() => gallery.value[index.value])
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
    :class="{ 'h-full w-full': !mediaClass }"
    @mouseenter="hovering = true"
    @mouseleave="hovering = false"
    @focusin="focused = true"
    @focusout="focused = !!root?.contains($event.relatedTarget as Node)"
  >
    <div class="relative h-full w-full overflow-hidden bg-muted/30" :class="mediaClass">
      <template v-if="loaded || !lazy">
        <img
          v-for="(url, position) in gallery"
          :key="url"
          :src="productImageUrl(url, variant) ?? undefined"
          :alt="model"
          loading="eager"
          decoding="async"
          :aria-hidden="position !== index"
          draggable="false"
          class="absolute inset-0 h-full w-full object-contain"
          :class="position === index && !failed.has(url) ? 'visible' : 'invisible'"
          @error="failed.add(url)"
        />
      </template>
      <div
        v-if="!current || failed.has(current)"
        class="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground/60"
        :class="{ 'min-h-16': !compact }"
      >
        <ImageOff :class="compact ? 'h-5 w-5' : 'h-7 w-7'" />
        <span :class="compact ? 'sr-only' : 'text-xs'">
          {{ t(current ? 'productMedia.loadFailed' : 'customer.catalog.noImage') }}
        </span>
      </div>
      <button
        v-if="zoomable && current && !failed.has(current)"
        type="button"
        :aria-label="t('productMedia.enlarge', { model })"
        class="absolute inset-0 flex items-end justify-end rounded-sm p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        @click.stop="open = true"
      >
        <span
          class="flex items-center gap-1 rounded-full bg-background/90 px-3 py-1.5 text-xs shadow-sm backdrop-blur"
          :class="count > 1 && !$slots.caption ? 'mb-9' : ''"
        >
          <ZoomIn class="h-4 w-4" />
          {{ t('productMedia.viewLarge') }}
        </span>
      </button>
      <slot name="badge" />
    </div>
    <div
      v-if="$slots.caption || count > 1"
      :class="
        $slots.caption
          ? ['flex min-w-0 items-center justify-between gap-1.5', captionClass]
          : 'absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-background/90 p-1 shadow-sm'
      "
    >
      <slot name="caption" />
      <div v-if="count > 1" class="flex shrink-0 items-center rounded-md bg-muted/60 text-muted-foreground" @click.stop>
        <button
          type="button"
          class="grid h-8 w-6 place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :aria-label="t('productMedia.previous')"
          @click="step(-1)"
        >
          <ChevronLeft class="h-3.5 w-3.5" />
        </button>
        <span class="px-0.5 text-center text-[10px] tabular-nums">{{ index + 1 }}/{{ count }}</span>
        <button
          type="button"
          class="grid h-8 w-6 place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :aria-label="t('productMedia.next')"
          @click="step(1)"
        >
          <ChevronRight class="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          class="grid h-8 w-6 place-items-center rounded-md hover:bg-muted hover:text-foreground"
          :aria-label="t(stopped ? 'productMedia.play' : 'productMedia.pause')"
          @click="stopped = !stopped"
        >
          <component :is="stopped ? Play : Pause" class="h-3 w-3" />
        </button>
      </div>
    </div>
    <Viewer v-if="open && current" v-model:open="open" :url="current" :urls="gallery" :model="model" />
  </div>
</template>

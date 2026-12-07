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
    class="relative h-full w-full bg-muted/30"
    @mouseenter="hovering = true"
    @mouseleave="hovering = false"
    @focusin="focused = true"
    @focusout="focused = !!root?.contains($event.relatedTarget as Node)"
  >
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
        :class="count > 1 ? 'mb-9' : ''"
      >
        <ZoomIn class="h-4 w-4" />
        {{ t('productMedia.viewLarge') }}
      </span>
    </button>
    <div
      v-if="count > 1"
      class="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-background/90 p-1 shadow-sm"
      @click.stop
    >
      <button
        type="button"
        class="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"
        :aria-label="t('productMedia.previous')"
        @click="step(-1)"
      >
        <ChevronLeft class="h-4 w-4" />
      </button>
      <span class="min-w-10 text-center text-xs tabular-nums">{{ index + 1 }} / {{ count }}</span>
      <button
        type="button"
        class="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"
        :aria-label="t('productMedia.next')"
        @click="step(1)"
      >
        <ChevronRight class="h-4 w-4" />
      </button>
      <button
        type="button"
        class="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"
        :aria-label="t(stopped ? 'productMedia.play' : 'productMedia.pause')"
        @click="stopped = !stopped"
      >
        <component :is="stopped ? Play : Pause" class="h-3 w-3" />
      </button>
    </div>
    <Viewer v-if="open && current" v-model:open="open" :url="current" :urls="gallery" :model="model" />
  </div>
</template>

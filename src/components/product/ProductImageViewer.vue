<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ZoomIn, ZoomOut, RotateCcw, Loader2, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { productImageGallery, productImageUrl } from '@/lib/productImages'

const props = defineProps<{ open: boolean; url: string; urls?: string[]; model: string }>()
const emit = defineEmits<{ 'update:open': [boolean] }>()
const { t } = useI18n()
const scale = ref(1)
const loading = ref(true)
const failed = ref(false)
const retryCount = ref(0)
const viewport = ref<HTMLElement | null>(null)
const gallery = computed(() => productImageGallery(props.url, props.urls))
const selected = ref(props.url)
const source = computed(() => productImageUrl(selected.value, 'zoom'))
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
let drag: { x: number; y: number; left: number; top: number } | null = null
watch(
  () => [props.open, selected.value],
  () => {
    scale.value = 1
    failed.value = false
    loading.value = true
    drag = null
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
function zoom(value: number) {
  scale.value = Math.max(1, Math.min(3, value))
  if (scale.value === 1) viewport.value?.scrollTo?.(0, 0)
}
function start(event: PointerEvent) {
  if (scale.value === 1 || !viewport.value || !event.isPrimary || event.button !== 0) return
  drag = { x: event.clientX, y: event.clientY, left: viewport.value.scrollLeft, top: viewport.value.scrollTop }
  viewport.value.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (!drag || !viewport.value || !event.isPrimary) return
  viewport.value.scrollLeft = drag.left - (event.clientX - drag.x)
  viewport.value.scrollTop = drag.top - (event.clientY - drag.y)
}
</script>

<template>
  <Dialog
    :open="open"
    :title="model"
    size="xl"
    focus-content
    lightbox
    class="max-w-6xl border-0 bg-transparent shadow-none [&>header]:sr-only [&_.dialog-body]:overflow-hidden [&_.dialog-body]:p-0 [&>button]:bg-card/90 [&>button]:text-foreground [&>button]:shadow-sm"
    @update:open="emit('update:open', $event)"
  >
    <div
      class="relative h-[min(calc(100dvh-6rem),80dvh,96vw,48rem)] touch-none overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950 text-slate-100"
    >
      <div
        v-if="failed"
        role="alert"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 pb-12 text-sm"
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
        @pointerup="drag = null"
        @pointercancel="drag = null"
        @lostpointercapture="drag = null"
        @dblclick="!loading && zoom(scale === 1 ? 2 : 1)"
        @keydown.left="scale === 1 && gallery.length > 1 && step(-1)"
        @keydown.right="scale === 1 && gallery.length > 1 && step(1)"
        @wheel.ctrl.prevent
      >
        <img
          v-if="open"
          :key="retryCount"
          :src="source ?? undefined"
          :alt="model"
          decoding="async"
          draggable="false"
          class="block max-w-none select-none object-contain"
          :style="{ width: `${scale * 100}%`, height: `${scale * 100}%` }"
          @load="loading = false"
          @error="onImageError"
        />
      </div>
      <div
        v-if="loading && !failed"
        role="status"
        class="pointer-events-none absolute inset-0 grid place-content-center text-slate-300"
      >
        <Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
        <span class="sr-only">{{ t('productMedia.loading') }}</span>
      </div>
      <div class="pointer-events-none absolute inset-x-2 bottom-2 flex flex-wrap items-center justify-center gap-2">
        <div
          v-if="gallery.length > 1"
          class="pointer-events-auto flex shrink-0 items-center rounded-full border bg-card/90 px-0.5 text-foreground shadow-sm backdrop-blur-md"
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
          <span class="min-w-8 text-center text-xs tabular-nums" aria-live="polite">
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
      </div>
    </div>
    <div
      v-if="!failed"
      class="mx-auto mt-2 flex w-fit items-center rounded-full border bg-card/90 px-0.5 text-foreground shadow-sm backdrop-blur-md"
    >
      <Button
        variant="ghost"
        size="icon"
        class="h-11 w-11 rounded-full"
        :disabled="scale <= 1 || loading"
        :aria-label="t('productMedia.zoomOut')"
        @click="zoom(scale - 0.5)"
      >
        <ZoomOut class="h-4 w-4" />
      </Button>
      <span class="w-9 text-center text-xs tabular-nums sm:w-12" aria-live="polite">
        {{ Math.round(scale * 100) }}%
      </span>
      <Button
        variant="ghost"
        size="icon"
        class="h-11 w-11 rounded-full"
        :disabled="scale >= 3 || loading"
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
  </Dialog>
</template>

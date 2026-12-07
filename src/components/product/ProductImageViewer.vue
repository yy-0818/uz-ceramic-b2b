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
  },
)
function retry() {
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
  if (scale.value === 1 || !viewport.value || (event.pointerType === 'mouse' && event.button !== 0)) return
  drag = { x: event.clientX, y: event.clientY, left: viewport.value.scrollLeft, top: viewport.value.scrollTop }
  viewport.value.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (!drag || !viewport.value) return
  viewport.value.scrollLeft = drag.left - (event.clientX - drag.x)
  viewport.value.scrollTop = drag.top - (event.clientY - drag.y)
}
</script>

<template>
  <Dialog
    :open="open"
    :title="model"
    :description="t('productMedia.viewerHint')"
    size="xl"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="gallery.length > 1" class="mb-3 flex items-center justify-center gap-3">
      <Button variant="outline" size="icon" :aria-label="t('productMedia.previous')" @click="step(-1)">
        <ChevronLeft class="h-4 w-4" />
      </Button>
      <span class="text-sm tabular-nums">{{ gallery.indexOf(selected) + 1 }} / {{ gallery.length }}</span>
      <Button variant="outline" size="icon" :aria-label="t('productMedia.next')" @click="step(1)">
        <ChevronRight class="h-4 w-4" />
      </Button>
    </div>
    <div class="mb-3 flex items-center justify-center gap-2">
      <Button
        variant="outline"
        size="icon"
        :disabled="scale <= 1 || failed"
        :aria-label="t('productMedia.zoomOut')"
        @click="zoom(scale - 0.5)"
      >
        <ZoomOut class="h-4 w-4" />
      </Button>
      <span class="w-12 text-center text-sm tabular-nums" aria-live="polite">{{ Math.round(scale * 100) }}%</span>
      <Button
        variant="outline"
        size="icon"
        :disabled="scale >= 3 || failed"
        :aria-label="t('productMedia.zoomIn')"
        @click="zoom(scale + 0.5)"
      >
        <ZoomIn class="h-4 w-4" />
      </Button>
      <Button variant="outline" :disabled="scale === 1" @click="zoom(1)">
        <RotateCcw class="mr-1 h-4 w-4" />
        {{ t('productMedia.fit') }}
      </Button>
    </div>
    <div
      v-if="loading && !failed"
      role="status"
      class="mb-2 flex items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 class="h-4 w-4 animate-spin" />
      {{ t('productMedia.loading') }}
    </div>
    <div v-if="failed" role="alert" class="space-y-3 py-12 text-center text-sm">
      <p>{{ t('productMedia.loadFailed') }}</p>
      <Button variant="outline" @click="retry">
        {{ t('productMedia.retry') }}
      </Button>
    </div>
    <div
      v-else
      ref="viewport"
      tabindex="0"
      :aria-label="t('productMedia.enlarge', { model })"
      class="max-h-[65dvh] overflow-auto rounded-lg bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :class="scale > 1 ? 'cursor-grab active:cursor-grabbing' : ''"
      :style="{ touchAction: scale > 1 ? 'none' : 'auto' }"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="drag = null"
      @pointercancel="drag = null"
      @lostpointercapture="drag = null"
      @dblclick="zoom(scale === 1 ? 2 : 1)"
    >
      <img
        v-if="open"
        :src="source ?? undefined"
        :alt="model"
        decoding="async"
        draggable="false"
        class="block object-contain"
        :style="{ width: `${scale * 100}%`, maxWidth: 'none', maxHeight: scale === 1 ? '65dvh' : undefined }"
        @load="loading = false"
        @error="onImageError"
      />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'
import { Sun, ChevronDown, Loader2, SlidersHorizontal, Box, Grid2X2 } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import PavingControls from './PavingControls.vue'
import PavingSettings from './PavingSettings.vue'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import { createTilePreviewLayout, tileFaceIndex } from '@/lib/tilePreviewLayout'
import {
  analyzeTilePreviewImage,
  createTilePreviewTexture,
  sharperPreview,
  previewTextureEdge,
} from '@/lib/tilePreviewTexture'
import { tileFaces, type ShowroomLayout } from '@/lib/tilePreviewFaces'
import type { createTilePreviewScene } from '@/lib/tilePreviewScene'

import { finishes, type Finish } from '@/lib/tileFinish'
const props = defineProps<{ finish?: Finish; span: number; url: string; model: string }>()
const split = defineModel<ShowroomLayout>('split', { required: true })
const emit = defineEmits<{ close: [] }>()
// Stage edits locally. Rebuild the showroom once, after the preview is closed.
const initial = split.value.settings
let pendingSplit: ShowroomLayout = split.value
function closePreview() {
  if (!localTexture.value && imageAnalysis.value && sizeValid.value) {
    const next = {
      columns: pendingSplit.columns,
      rows: pendingSplit.rows,
      settings: {
        gap: gap.value,
        grout: grout.value,
        staggered: staggered.value,
        reflection: reflection.value,
        size: manualSize.value ? size.value : undefined,
        cropX: cropX.value,
        cropY: cropY.value,
        cropZoom: cropZoom.value,
      },
    }
    if (JSON.stringify(next) !== JSON.stringify(split.value)) split.value = next
  }
  emit('close')
}
const { t } = useI18n()
const [DefineSettings, Settings] = createReusableTemplate()
const desktop = useMediaQuery('(min-width: 1024px)')
const reflection = ref(initial?.reflection ?? false)
const topView = ref(false)
const settingsOpen = ref(false)
watch(desktop, (wide) => {
  if (wide) settingsOpen.value = false
})
function openSettings(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true })
  settingsOpen.value = true
}
const host = ref<HTMLElement | null>(null)
const imageLoading = ref(true)
const sceneLoading = ref(true)
const flat = ref(false)
const failed = ref(false)
const staggered = ref(initial?.staggered ?? false)
const gap = ref(initial?.gap ?? 4)
const manualSize = ref(!!initial?.size)
const grout = ref(initial?.grout ?? '#b4b0a8')
const width = ref<string | number>(initial?.size?.width ?? 600)
const height = ref<string | number>(initial?.size?.height ?? 600)
const size = ref(initial?.size ?? { width: 600, height: 600 })
const sizeValid = computed(() =>
  [width.value, height.value].every(
    (value) => Number.isFinite(Number(value)) && Number(value) >= 50 && Number(value) <= 3000,
  ),
)
watch([width, height], () => {
  if (sizeValid.value) size.value = { width: Number(width.value), height: Number(height.value) }
})
const layout = computed(() => createTilePreviewLayout(size.value.width, size.value.height, gap.value, staggered.value))
const original = computed(() => productImageUrl(props.url, 'detail')!)
const imageSource = ref(original.value)
const textureCanvases = shallowRef<HTMLCanvasElement[]>([])
const staticSources = ref([imageSource.value])
const imageAnalysis = shallowRef<ReturnType<typeof analyzeTilePreviewImage> | null>(null)
const columns = ref(0)
const rows = ref(0)
const faces = computed(() => {
  const analysis = imageAnalysis.value
  if (!analysis) return []
  return tileFaces(
    analysis.columns,
    analysis.rows,
    analysis.sourceWidth,
    analysis.sourceHeight,
    columns.value,
    rows.value,
  )
})
const cropX = ref(initial?.cropX ?? 50)
const cropY = ref(initial?.cropY ?? 50)
const cropZoom = ref(initial?.cropZoom ?? 1)
const fileError = ref('')
const localTexture = ref(false)
watch([columns, rows], ([columns, rows]) => {
  if (!localTexture.value && imageAnalysis.value) pendingSplit = { columns, rows }
})
const loading = computed(() => imageLoading.value || (!flat.value && sceneLoading.value))
let disposed = false
let scene: ReturnType<typeof createTilePreviewScene> | undefined
let objectUrl: string | undefined
let cancelImage: (() => void) | undefined
let generation = 0
const lightTile = ref(false)
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
function staticTextures(canvases: HTMLCanvasElement[]) {
  return canvases.map((canvas) => canvas.toDataURL('image/jpeg', 0.97))
}
function fallback() {
  if (textureCanvases.value.length) staticSources.value = staticTextures(textureCanvases.value)
  flat.value = true
  sceneLoading.value = false
  scene?.dispose()
  scene = undefined
}
function updateTexture() {
  if (!imageAnalysis.value || disposed) return
  const image = imageAnalysis.value.source
  try {
    const maxEdge = previewTextureEdge(
      faces.value.length,
      size.value.width / size.value.height,
      window.matchMedia('(pointer: coarse)').matches,
    )
    const canvases = faces.value.map((face) =>
      createTilePreviewTexture(image, {
        face,
        ratio: size.value.width / size.value.height,
        maxEdge,
        zoom: cropZoom.value,
        x: cropX.value / 100,
        y: cropY.value / 100,
      }),
    )
    if (flat.value) staticSources.value = staticTextures(canvases)
    textureCanvases.value = canvases
    scene?.setTextures(canvases, lightTile.value)
  } catch {
    imageAnalysis.value = null
    fallback()
  }
}
function loadImage() {
  cancelImage?.()
  const current = ++generation
  imageLoading.value = true
  failed.value = false
  imageAnalysis.value = null
  textureCanvases.value = []
  staticSources.value = [imageSource.value]
  scene?.setTextures([])
  columns.value = localTexture.value ? 0 : pendingSplit.columns
  rows.value = localTexture.value ? 0 : pendingSplit.rows
  const image = new Image()
  image.crossOrigin = 'anonymous'
  const timeout = setTimeout(onError, 12000)
  function onError() {
    clearTimeout(timeout)
    if (disposed || current !== generation) return
    imageLoading.value = false
    fallback()
  }
  image.onload = () => {
    clearTimeout(timeout)
    if (disposed || current !== generation) return
    if (image.naturalWidth * image.naturalHeight > 40_000_000) {
      onError()
      return
    }
    try {
      const analysis = analyzeTilePreviewImage(image, !localTexture.value)
      imageAnalysis.value = analysis
      lightTile.value = analysis.lightTile
      if (!localTexture.value)
        void sharperPreview(props.url, analysis).then((hd) => {
          if (hd && !disposed && current === generation && imageAnalysis.value === analysis) imageAnalysis.value = hd
        })
    } catch {
      onError()
      return
    }
    imageLoading.value = false
  }
  image.onerror = onError
  cancelImage = () => {
    clearTimeout(timeout)
    image.onload = null
    image.onerror = null
    image.src = ''
  }
  image.src = imageSource.value
}
function chooseTexture(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    fileError.value = t('materialPreview.fileError')
    return
  }
  fileError.value = ''
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = URL.createObjectURL(file)
  localTexture.value = true
  cropX.value = cropY.value = 50
  cropZoom.value = 1
  imageSource.value = objectUrl
}
function restoreTexture() {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = undefined
  localTexture.value = false
  fileError.value = ''
  cropX.value = cropY.value = 50
  cropZoom.value = 1
  imageSource.value = original.value
}
function motionChange() {
  if (reduced.matches) fallback()
}
watch(imageSource, loadImage)
watch(faces, ([face]) => {
  if (!face || manualSize.value || localTexture.value) return
  const ratio = face.width / face.height
  width.value = Math.max(50, Math.round(Math.min(1, ratio) * props.span))
  height.value = Math.max(50, Math.round(Math.min(1, 1 / ratio) * props.span))
  size.value = { width: Number(width.value), height: Number(height.value) }
})
watch([faces, size, cropX, cropY, cropZoom], updateTexture)
watch(layout, (next) => scene?.setLayout(next))
const reflectionStrength = computed(() => (reflection.value ? finishes[props.finish ?? 'satin'].reflection : 0))
watch(reflectionStrength, (value) => scene?.setReflection(value))
watch(grout, (color) => scene?.setGrout(color))
onMounted(async () => {
  loadImage()
  reduced.addEventListener('change', motionChange)
  if (reduced.matches) return fallback()
  try {
    const { createTilePreviewScene } = await import('@/lib/tilePreviewScene')
    if (disposed || flat.value || !host.value) return
    scene = createTilePreviewScene(host.value, fallback, (top) => {
      topView.value = top
    })
    scene.setLayout(layout.value)
    scene.setGrout(grout.value)
    scene.setReflection(reflectionStrength.value)
    scene.setTextures(textureCanvases.value, lightTile.value)
    sceneLoading.value = false
  } catch {
    if (!disposed) fallback()
  }
})
onBeforeUnmount(() => {
  disposed = true
  cancelImage?.()
  reduced.removeEventListener('change', motionChange)
  scene?.dispose()
  if (objectUrl) URL.revokeObjectURL(objectUrl)
})
</script>

<template>
  <DefineSettings>
    <PavingSettings
      v-model:width="width"
      v-model:height="height"
      v-model:manual-size="manualSize"
      v-model:columns="columns"
      v-model:rows="rows"
      v-model:crop-x="cropX"
      v-model:crop-y="cropY"
      v-model:crop-zoom="cropZoom"
      :size-valid="sizeValid"
      :file-error="fileError"
      :local-texture="localTexture"
      :image-analysis="!!imageAnalysis"
      @choose="chooseTexture"
      @restore="restoreTexture"
    />
  </DefineSettings>
  <Dialog
    :open="true"
    :title="`${t('materialPreview.title')} · ${model}`"
    size="xl"
    lightbox
    mobile-fullscreen
    class="!bg-card max-w-screen-xl max-sm:[&_.dialog-body]:pb-[max(12px,env(safe-area-inset-bottom))] [&>header]:bg-muted/30 [&>header]:py-3 sm:[&>header]:py-4 [&_.dialog-body]:p-2 sm:[&_.dialog-body]:p-4"
    focus-content
    @update:open="!$event && closePreview()"
  >
    <div class="grid items-start gap-2 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-4">
      <div class="min-w-0 space-y-2 lg:sticky lg:top-0">
        <div
          ref="host"
          class="relative h-[calc(100dvh-22rem-env(safe-area-inset-bottom))] sm:h-[min(54dvh,26rem)] min-h-44 overflow-hidden rounded-xl border border-border/60 [&>canvas]:drop-shadow-[0_4px_7px_rgba(0,0,0,0.24)] lg:h-[min(69dvh,50rem)]"
          :class="
            lightTile
              ? 'bg-[radial-gradient(ellipse_at_38%_25%,#ccd5cc,#899c96)]'
              : 'bg-[radial-gradient(ellipse_at_38%_25%,#fffef8,#d7d6cc)]'
          "
          :aria-label="t('materialPreview.title')"
          :aria-busy="loading"
          role="img"
          @dblclick="scene?.setView(false)"
        >
          <span
            v-if="faces.length && !loading"
            class="pointer-events-none absolute left-2 top-2 z-[1] rounded-full bg-card/90 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm sm:left-4 sm:top-4"
          >
            {{ t('materialPreview.faces', { n: faces.length }) }}
          </span>
          <div
            v-if="loading"
            role="status"
            class="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-card/80 text-sm text-muted-foreground"
          >
            <Loader2 class="h-4 w-4 animate-spin" />
            {{ t('materialPreview.loading') }}
          </div>
          <div v-if="flat && !failed" class="absolute inset-0 flex items-center justify-center p-5">
            <svg
              :viewBox="`0 0 ${layout.width} ${layout.height}`"
              class="h-full w-full drop-shadow-[0_4px_7px_rgba(0,0,0,0.24)]"
              aria-hidden="true"
            >
              <rect :width="layout.width" :height="layout.height" :fill="grout" />
              <svg
                v-for="(tile, index) in layout.tiles"
                :key="index"
                :x="tile.x"
                :y="tile.y"
                :width="tile.width"
                :height="tile.height"
                :viewBox="`${tile.offsetX} ${tile.offsetY} ${tile.width} ${tile.height}`"
                overflow="hidden"
              >
                <image
                  :href="staticSources[tileFaceIndex(layout, index, staticSources.length)]"
                  :width="layout.tileWidth"
                  :height="layout.tileHeight"
                  preserveAspectRatio="xMidYMid slice"
                  @error="failed = true"
                />
              </svg>
            </svg>
          </div>
          <p
            v-if="flat && failed"
            role="status"
            class="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted-foreground"
          >
            {{ t('productMedia.loadFailed') }}
          </p>
        </div>
        <div v-if="!flat && !loading" class="flex items-center justify-between gap-1 max-[380px]:[&_svg]:hidden">
          <div class="hidden rounded-xl bg-muted p-0.5 md:flex">
            <Button
              size="sm"
              class="gap-1 rounded-lg px-2 text-xs aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm sm:px-3"
              variant="ghost"
              :aria-pressed="!topView"
              @click="scene?.setView(false)"
            >
              <Box class="size-4" />
              {{ t('materialPreview.perspective') }}
            </Button>
            <Button
              size="sm"
              class="gap-1 rounded-lg px-2 text-xs aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm sm:px-3"
              variant="ghost"
              :aria-pressed="topView"
              @click="scene?.setView(true)"
            >
              <Grid2X2 class="size-4" />
              {{ t('materialPreview.top') }}
            </Button>
          </div>
          <span class="hidden text-xs text-muted-foreground sm:inline">{{ t('materialPreview.gesture') }}</span>
          <Button
            size="sm"
            class="gap-1 rounded-xl px-2 text-xs sm:px-3"
            :variant="reflection ? 'default' : 'outline'"
            :aria-pressed="reflection"
            @click="reflection = !reflection"
          >
            <Sun class="size-4" />
            {{ t('materialPreview.reflection') }}
          </Button>
        </div>
        <p v-else-if="flat" class="py-1 text-center text-xs text-muted-foreground">{{ t('materialPreview.static') }}</p>
      </div>
      <div class="min-w-0 space-y-2 rounded-2xl border border-border/60 bg-muted/25 p-2 lg:space-y-4 lg:p-4">
        <p class="hidden text-xs leading-relaxed text-muted-foreground lg:block">{{ t('materialPreview.notice') }}</p>
        <PavingControls v-model:staggered="staggered" v-model:gap="gap" v-model:grout="grout" />
        <details v-if="desktop" class="group rounded-lg border border-border/60 bg-card px-3">
          <summary
            class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden"
          >
            {{ t('materialPreview.settings') }}
            <ChevronDown class="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div class="pb-4"><Settings /></div>
        </details>
        <Button
          v-else
          variant="outline"
          class="h-11 w-full justify-between rounded-lg px-3 font-medium"
          aria-haspopup="dialog"
          :aria-expanded="settingsOpen"
          @click="openSettings"
        >
          {{ t('materialPreview.settings') }}
          <SlidersHorizontal class="h-4 w-4 shrink-0" aria-hidden="true" />
        </Button>
        <Dialog v-model:open="settingsOpen" :title="t('materialPreview.settings')" bottom-sheet focus-content>
          <Settings />
        </Dialog>
      </div>
    </div>
  </Dialog>
</template>

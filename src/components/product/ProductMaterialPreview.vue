<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'
import { Sun, ChevronDown, ImagePlus, Loader2, SlidersHorizontal } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import { createTilePreviewLayout, tileFaceIndex } from '@/lib/tilePreviewLayout'
import PreviewRange from './PreviewRange.vue'
import { analyzeTilePreviewImage, createTilePreviewTexture } from '@/lib/tilePreviewTexture'
import { tileFaces } from '@/lib/tilePreviewFaces'
import type { createTilePreviewScene } from '@/lib/tilePreviewScene'

const props = defineProps<{ url: string; model: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const [DefineSettings, Settings] = createReusableTemplate()
const desktop = useMediaQuery('(min-width: 1024px)')
const reflection = ref(false)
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
const staggered = ref(false)
const gap = ref(4)
const manualSize = ref(false)
const grout = ref('#b4b0a8')
const width = ref<string | number>(600)
const height = ref<string | number>(600)
const size = ref({ width: 600, height: 600 })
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
const textureImage = shallowRef<HTMLImageElement | null>(null)
const textureCanvases = shallowRef<HTMLCanvasElement[]>([])
const staticSources = ref([imageSource.value])
const imageAnalysis = shallowRef<ReturnType<typeof analyzeTilePreviewImage> | null>(null)
const columns = ref(0)
const rows = ref(0)
const faces = computed(() => {
  const image = textureImage.value
  const analysis = imageAnalysis.value
  if (!image || !analysis) return []
  return tileFaces(
    analysis.columns,
    analysis.rows,
    image.naturalWidth,
    analysis.sourceHeight,
    columns.value,
    rows.value,
  )
})
const splitOptions = computed(() => [
  { value: 0, label: t('materialPreview.splitAuto') },
  ...Array.from({ length: 8 }, (_, index) => ({ value: index + 1, label: String(index + 1) })),
])
const cropX = ref(50)
const cropY = ref(50)
const cropZoom = ref(1)
const fileError = ref('')
const localTexture = ref(false)
const loading = computed(() => imageLoading.value || (!flat.value && sceneLoading.value))
let disposed = false
let scene: ReturnType<typeof createTilePreviewScene> | undefined
let objectUrl: string | undefined
let cancelImage: (() => void) | undefined
let generation = 0
const lightTile = ref(false)
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
const groutOptions = computed(() => [
  { value: '#b4b0a8', label: t('materialPreview.groutGray') },
  { value: '#e9e7e1', label: t('materialPreview.groutWhite') },
  { value: '#c9b99f', label: t('materialPreview.groutBeige') },
  { value: '#53534f', label: t('materialPreview.groutDark') },
])
function fallback() {
  flat.value = true
  sceneLoading.value = false
  scene?.dispose()
  scene = undefined
}
function updateTexture() {
  if (!textureImage.value || disposed) return
  const image = textureImage.value
  try {
    const maxEdge = window.matchMedia('(pointer: coarse)').matches ? 1024 : 2048
    const canvases = faces.value.map((face) =>
      createTilePreviewTexture(image, {
        face,
        ratio: size.value.width / size.value.height,
        maxEdge: Math.round(maxEdge / Math.sqrt(faces.value.length)),
        zoom: cropZoom.value,
        x: cropX.value / 100,
        y: cropY.value / 100,
      }),
    )
    staticSources.value = canvases.map((canvas) => canvas.toDataURL('image/jpeg', 0.9))
    textureCanvases.value = canvases
    scene?.setTextures(canvases)
  } catch {
    textureImage.value = null
    fallback()
  }
}
function loadImage() {
  cancelImage?.()
  const current = ++generation
  imageLoading.value = true
  failed.value = false
  textureImage.value = null
  imageAnalysis.value = null
  textureCanvases.value = []
  staticSources.value = [imageSource.value]
  scene?.setTextures([])
  columns.value = rows.value = 0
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
    } catch {
      onError()
      return
    }
    textureImage.value = image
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
  width.value = Math.max(50, Math.round(Math.min(1, ratio) * 600))
  height.value = Math.max(50, Math.round(Math.min(1, 1 / ratio) * 600))
  size.value = { width: Number(width.value), height: Number(height.value) }
})
watch([faces, size, cropX, cropY, cropZoom], updateTexture)
watch(layout, (next) => scene?.setLayout(next))
watch(reflection, (value) => scene?.setReflection(value))
watch(grout, (color) => scene?.setGrout(color))
onMounted(async () => {
  loadImage()
  reduced.addEventListener('change', motionChange)
  if (reduced.matches) return fallback()
  try {
    const { createTilePreviewScene } = await import('@/lib/tilePreviewScene')
    if (disposed || flat.value || !host.value) return
    scene = createTilePreviewScene(host.value, fallback)
    scene.setLayout(layout.value)
    scene.setGrout(grout.value)
    scene.setTextures(textureCanvases.value)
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
    <div class="space-y-4">
      <label class="grid min-w-0 gap-1 text-sm">
        <span>{{ t('materialPreview.grout') }}</span>
        <Select v-model="grout" :options="groutOptions" :aria-label="t('materialPreview.grout')" />
      </label>
      <p class="text-xs leading-relaxed text-muted-foreground">{{ t('materialPreview.sizeHint') }}</p>
      <div class="grid grid-cols-2 gap-3">
        <label class="grid min-w-0 gap-1 text-sm">
          {{ t('materialPreview.width') }} (mm)
          <Input
            v-model="width"
            type="number"
            inputmode="numeric"
            min="50"
            max="3000"
            :aria-invalid="!sizeValid"
            @update:model-value="manualSize = true"
          />
        </label>
        <label class="grid min-w-0 gap-1 text-sm">
          {{ t('materialPreview.height') }} (mm)
          <Input
            v-model="height"
            type="number"
            inputmode="numeric"
            min="50"
            max="3000"
            :aria-invalid="!sizeValid"
            @update:model-value="manualSize = true"
          />
        </label>
      </div>
      <p v-if="!sizeValid" role="alert" class="text-xs text-destructive">{{ t('materialPreview.sizeError') }}</p>
      <label
        class="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border text-sm font-medium focus-within:ring-2 focus-within:ring-ring"
      >
        <ImagePlus class="h-4 w-4" />
        {{ t('materialPreview.upload') }}
        <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" @change="chooseTexture" />
      </label>
      <p v-if="fileError" role="alert" class="text-xs text-destructive">{{ fileError }}</p>
      <Button v-if="localTexture" variant="ghost" class="w-full" @click="restoreTexture">
        {{ t('materialPreview.restore') }}
      </Button>
      <div v-if="textureImage" class="grid grid-cols-2 gap-3">
        <label class="grid min-w-0 gap-1 text-sm">
          {{ t('materialPreview.splitRows') }}
          <Select v-model="rows" :options="splitOptions" :aria-label="t('materialPreview.splitRows')" />
        </label>
        <label class="grid min-w-0 gap-1 text-sm">
          {{ t('materialPreview.splitColumns') }}
          <Select v-model="columns" :options="splitOptions" :aria-label="t('materialPreview.splitColumns')" />
        </label>
      </div>
      <template v-if="textureImage">
        <label v-for="axis in ['x', 'y', 'zoom'] as const" :key="axis" class="flex items-center gap-3 text-sm">
          <span class="w-24 shrink-0">
            {{ t(`materialPreview.crop${axis === 'x' ? 'X' : axis === 'y' ? 'Y' : 'Zoom'}`) }}
          </span>
          <PreviewRange
            :model-value="axis === 'x' ? cropX : axis === 'y' ? cropY : cropZoom"
            :min="axis === 'zoom' ? 1 : 0"
            :max="axis === 'zoom' ? 3 : 100"
            :step="axis === 'zoom' ? 0.1 : 1"
            :label="t(`materialPreview.crop${axis === 'x' ? 'X' : axis === 'y' ? 'Y' : 'Zoom'}`)"
            @update:model-value="
              axis === 'x' ? (cropX = $event) : axis === 'y' ? (cropY = $event) : (cropZoom = $event)
            "
          />
        </label>
      </template>
    </div>
  </DefineSettings>
  <Dialog
    :open="true"
    :title="`${t('materialPreview.title')} · ${model}`"
    size="xl"
    lightbox
    mobile-fullscreen
    class="max-w-screen-2xl max-sm:[&_.dialog-body]:pb-[max(12px,env(safe-area-inset-bottom))] [&>header]:bg-muted/30 [&>header]:py-3 sm:[&>header]:py-4 [&_.dialog-body]:p-2 sm:[&_.dialog-body]:p-4"
    focus-content
    @update:open="!$event && emit('close')"
  >
    <div class="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-4">
      <div class="min-w-0 space-y-2">
        <div
          ref="host"
          class="relative h-[calc(100dvh-21rem-env(safe-area-inset-bottom))] sm:h-[min(54dvh,26rem)] min-h-44 overflow-hidden rounded-xl border border-border/60 [&>canvas]:drop-shadow-[0_4px_7px_rgba(0,0,0,0.24)] lg:h-[min(72dvh,54rem)]"
          :class="
            lightTile
              ? 'bg-[radial-gradient(ellipse_at_50%_35%,#77817f,#444f50)]'
              : 'bg-[radial-gradient(ellipse_at_50%_35%,#f7f8f9,#d4d8de)]'
          "
          :aria-label="t('materialPreview.title')"
          role="img"
        >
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
        <div class="flex items-center gap-2 justify-between px-2 pb-1">
          <p class="text-xs leading-relaxed text-muted-foreground">
            {{ t(flat ? 'materialPreview.static' : 'materialPreview.gesture') }}
          </p>
          <Button
            v-if="!flat && !loading"
            size="sm"
            class="shrink-0"
            :variant="reflection ? 'default' : 'outline'"
            :aria-pressed="reflection"
            @click="reflection = !reflection"
          >
            <Sun class="size-4" />
            {{ t('materialPreview.reflection') }}
          </Button>
        </div>
      </div>
      <div class="min-w-0 space-y-2 rounded-2xl border border-border/60 bg-muted/25 p-2 lg:space-y-4 lg:p-4">
        <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <Button
            variant="ghost"
            class="h-auto min-h-11 whitespace-normal rounded-md aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm"
            :aria-pressed="!staggered"
            @click="staggered = false"
          >
            {{ t('materialPreview.grid') }}
          </Button>
          <Button
            variant="ghost"
            class="h-auto min-h-11 whitespace-normal rounded-md aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm"
            :aria-pressed="staggered"
            @click="staggered = true"
          >
            {{ t('materialPreview.staggered') }}
          </Button>
        </div>
        <label class="flex min-w-0 items-center gap-3 text-sm">
          <span class="shrink-0">{{ t('materialPreview.gap') }}</span>
          <PreviewRange v-model="gap" :min="1" :max="8" :label="t('materialPreview.gap')" />
          <span class="w-10 shrink-0 text-right text-xs tabular-nums" aria-hidden="true">{{ gap }} mm</span>
        </label>
        <div class="flex items-center justify-between gap-2 px-1 text-sm">
          <span>{{ t('materialPreview.grout') }}</span>
          <div class="flex">
            <button
              v-for="option in groutOptions"
              :key="option.value"
              type="button"
              :aria-label="option.label"
              :title="option.label"
              :aria-pressed="grout === option.value"
              class="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted"
              @click="grout = option.value"
            >
              <span
                class="h-6 w-6 rounded-full border border-black/15"
                :class="{ 'ring-2 ring-primary ring-offset-2 ring-offset-card': grout === option.value }"
                :style="{ backgroundColor: option.value }"
              />
            </button>
          </div>
        </div>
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

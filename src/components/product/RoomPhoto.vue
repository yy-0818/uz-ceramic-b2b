<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useElementSize } from '@vueuse/core'
import { useI18n } from '@/lib/i18n'
import { projection } from '@/lib/roomPlan'
import { loadImage } from '@/lib/roomMatch'
import { tileFaces } from '@/lib/tilePreviewFaces'
import { analyzeTilePreviewImage } from '@/lib/tilePreviewTexture'
const props = defineProps<{ floor: string; wall?: string }>()
const { t } = useI18n()
const photo = ref(''),
  tile = ref(''),
  error = ref(false),
  opacity = ref(0.77),
  scale = ref(18),
  wallMode = ref(false)
const frame = ref<HTMLElement>()
const { width, height } = useElementSize(frame)
const corners = () => [
  { x: 0.26, y: 0.58 },
  { x: 0.74, y: 0.58 },
  { x: 0.94, y: 0.92 },
  { x: 0.06, y: 0.92 },
]
const points = ref(corners())
const matrix = computed(() => projection(points.value, width.value, height.value))
function move(i: number, x: number, y: number) {
  const next = points.value.slice()
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  next[i] = { x: clamp(x), y: clamp(y) }
  if (projection(next, width.value, height.value)) points.value = next
}
function drag(i: number, e: PointerEvent) {
  if (!(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return
  const r = frame.value!.getBoundingClientRect()
  move(i, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
}
function adjust(i: number, e: KeyboardEvent) {
  if (!e.key.startsWith('Arrow')) return
  e.preventDefault()
  const p = points.value[i]
  move(
    i,
    p.x + (e.key === 'ArrowLeft' ? -0.01 : e.key === 'ArrowRight' ? 0.01 : 0),
    p.y + (e.key === 'ArrowUp' ? -0.01 : e.key === 'ArrowDown' ? 0.01 : 0),
  )
}
let revision = 0
onBeforeUnmount(() => revision++)
async function upload(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0]
  if (!file) return
  input.value = ''
  const token = ++revision
  photo.value = ''
  error.value = false
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10485760) {
    error.value = true
    return
  }
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    if (token !== revision) return
    if (img.naturalWidth * img.naturalHeight > 40000000) throw Error()
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = img.naturalWidth * ratio
    canvas.height = img.naturalHeight * ratio
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    points.value = corners()
    photo.value = canvas.toDataURL('image/jpeg', 0.9)
  } catch {
    if (token === revision) error.value = true
  } finally {
    URL.revokeObjectURL(url)
  }
}
watch(
  () => props.wall,
  (v) => {
    if (!v) wallMode.value = false
  },
)
watch([photo, () => (wallMode.value && props.wall) || props.floor], async ([src, url], _, cleanup) => {
  tile.value = ''
  if (!src) return
  let expired = false
  cleanup(() => (expired = true))
  error.value = false
  try {
    const img = await loadImage(url)
    if (expired) return
    const a = analyzeTilePreviewImage(img, true)
    const f = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight)[0]
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = Math.round(384 * Math.min(4, f.height / f.width))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#aaa'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, f.x, f.y, f.width, f.height, 0, 0, canvas.width - 3, canvas.height - 3)
    tile.value = canvas.toDataURL()
  } catch {
    if (!expired) error.value = true
  }
})
</script>
<template>
  <section class="p-3 text-sm space-y-3 min-w-0">
    <div class="flex flex-wrap gap-2 items-center">
      <strong>{{ t('plans.photo') }}</strong>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        :aria-label="t('plans.photo')"
        class="max-w-full file:bg-accent file:text-foreground file:rounded-xl file:p-2"
        @change="upload"
      />
      <button v-if="photo" class="text-primary p-2" @click="photo = ''">{{ t('plans.remove') }}</button>
    </div>
    <p class="text-muted-foreground text-xs">{{ t('plans.local') }}</p>
    <p v-if="error" role="alert">{{ t('feedback.failed') }}</p>
    <template v-if="photo">
      <div class="flex flex-wrap gap-3">
        <select v-model="wallMode" class="bg-background border p-2 rounded-xl" :aria-label="t('plans.photo')">
          <option :value="false">{{ t('gallery.floor') }}</option>
          <option v-if="wall" :value="true">{{ t('gallery.wall') }}</option>
        </select>
        <label>
          {{ t('plans.opacity') }}
          <input v-model.number="opacity" type="range" min=".1" max="1" step=".01" />
        </label>
        <label>
          {{ t('plans.scale') }}
          <input v-model.number="scale" type="range" min="5" max="65" />
        </label>
      </div>
      <div ref="frame" class="relative mx-auto max-w-4xl overflow-hidden rounded-xl">
        <img :src="photo" alt="" class="block w-full" />
        <div
          v-if="matrix && tile"
          class="absolute inset-0 origin-top-left pointer-events-none"
          :style="{
            opacity,
            backgroundImage: 'url(' + tile + ')',
            backgroundSize: scale + '% auto',
            transform: 'matrix3d(' + matrix.join(',') + ')',
          }"
        />
        <button
          v-for="(p, i) in points"
          :key="i"
          class="absolute size-10 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full bg-primary text-primary-foreground border-2 border-white"
          :style="{ left: p.x * 100 + '%', top: p.y * 100 + '%' }"
          @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
          @pointermove="drag(i, $event)"
          @keydown="adjust(i, $event)"
        >
          {{ i + 1 }}
        </button>
      </div>
    </template>
  </section>
</template>

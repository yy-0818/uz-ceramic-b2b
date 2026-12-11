<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Loader2, RotateCcw } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import type * as THREE from 'three'

const props = defineProps<{ url: string; model: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const host = ref<HTMLElement | null>(null)
const loading = ref(true)
const flat = ref(false)
const failed = ref(false)
const staggered = ref(false)
const gap = ref(4)
const source = computed(() => productImageUrl(props.url, 'detail')!)
let disposed = false
let release: (() => void) | undefined
let rebuild: (() => void) | undefined
let reset: (() => void) | undefined
let observer: ResizeObserver | undefined
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
function fallback() {
  flat.value = true
  loading.value = false
  observer?.disconnect()
  release?.()
  release = undefined
  rebuild = undefined
  reset = undefined
}
watch([gap, staggered], () => rebuild?.())
onMounted(async () => {
  if (reduced.matches) return fallback()
  try {
    const [T, { OrbitControls }] = await Promise.all([
      import('three'),
      import('three/addons/controls/OrbitControls.js'),
    ])
    if (disposed || !host.value) return
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.outputColorSpace = T.SRGBColorSpace
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(42, 1, 0.1, 40)
    camera.position.set(5, 7, 8)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.minDistance = 4
    controls.maxDistance = 16
    controls.maxPolarAngle = Math.PI * 0.46
    controls.target.set(0, 0, 0)
    controls.update()
    scene.add(new T.HemisphereLight(0xffffff, 0x777777, 3))
    const light = new T.DirectionalLight(0xffffff, 2)
    light.position.set(2, 6, 3)
    scene.add(light)
    const tiles = new T.Group()
    scene.add(tiles)
    const geometry = new T.BoxGeometry(1, 0.035, 1)
    const edge = new T.MeshStandardMaterial({ color: 0xc5c3be, roughness: 1 })
    const face = new T.MeshStandardMaterial({ roughness: 1, metalness: 0 })
    const materials = [edge, edge, face, edge, edge, edge]
    const textureResource: { value?: THREE.Texture } = {}
    let timeout: ReturnType<typeof setTimeout> | undefined
    const render = () => {
      if (!disposed && !flat.value && document.visibilityState !== 'hidden') renderer.render(scene, camera)
    }
    const resize = () => {
      if (!host.value || disposed) return
      const { width, height } = host.value.getBoundingClientRect()
      if (!width || !height) return
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
      render()
    }
    const lost = (event: Event) => {
      event.preventDefault()
      fallback()
    }
    const visibility = () => render()
    const motion = () => {
      if (reduced.matches) fallback()
    }
    release = () => {
      controls.dispose()
      geometry.dispose()
      face.dispose()
      edge.dispose()
      clearTimeout(timeout)
      textureResource.value?.dispose()
      renderer.domElement.removeEventListener('webglcontextlost', lost)
      document.removeEventListener('visibilitychange', visibility)
      reduced.removeEventListener('change', motion)
      renderer.dispose()
      renderer.domElement.remove()
    }
    host.value.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-hidden', 'true')
    renderer.domElement.addEventListener('webglcontextlost', lost)
    document.addEventListener('visibilitychange', visibility)
    reduced.addEventListener('change', motion)
    controls.addEventListener('change', render)
    reset = () => {
      controls.reset()
      render()
    }
    rebuild = () => {
      tiles.clear()
      const spacing = 1 + gap.value / 100
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const tile = new T.Mesh(geometry, materials)
          tile.position.set((col - 1.5 + (staggered.value && row % 2 ? 0.5 : 0)) * spacing, 0, (row - 1.5) * spacing)
          tiles.add(tile)
        }
      }
      render()
    }
    observer = new ResizeObserver(resize)
    observer.observe(host.value)
    resize()
    const texture = await new Promise<THREE.Texture>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Preview image timeout')), 12000)
      textureResource.value = new T.TextureLoader().load(
        source.value,
        (loaded) => {
          clearTimeout(timeout)
          if (disposed || flat.value) loaded.dispose()
          resolve(loaded)
        },
        undefined,
        reject,
      )
    })
    if (disposed || flat.value) {
      texture.dispose()
      return
    }
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    face.map = texture
    face.needsUpdate = true
    loading.value = false
    rebuild()
  } catch {
    if (!disposed) fallback()
  }
})
onBeforeUnmount(() => {
  disposed = true
  observer?.disconnect()
  release?.()
})
</script>

<template>
  <Dialog
    :open="true"
    :title="`${t('materialPreview.title')} · ${model}`"
    :description="t('materialPreview.notice')"
    size="xl"
    focus-content
    @update:open="!$event && emit('close')"
  >
    <div class="space-y-4">
      <div
        ref="host"
        class="relative h-[min(45dvh,24rem)] min-h-48 overflow-hidden rounded-2xl bg-muted/40"
        :aria-label="t('materialPreview.title')"
        role="img"
      >
        <div
          v-if="loading"
          role="status"
          class="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 class="h-4 w-4 animate-spin" />
          {{ t('materialPreview.loading') }}
        </div>
        <div v-if="flat && !failed" class="absolute inset-0 flex items-center justify-center overflow-hidden p-5">
          <div class="w-full max-w-sm" :style="{ display: 'grid', gap: `${gap}px` }">
            <div
              v-for="row in 4"
              :key="row"
              class="grid grid-cols-4"
              :style="{ gap: `${gap}px`, transform: staggered && row % 2 === 0 ? 'translateX(12.5%)' : undefined }"
            >
              <img
                v-for="col in 4"
                :key="col"
                :src="source"
                alt=""
                class="aspect-square w-full object-cover"
                @error="failed = true"
              />
            </div>
          </div>
        </div>
        <p
          v-if="flat && failed"
          role="status"
          class="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted-foreground"
        >
          {{ t('productMedia.loadFailed') }}
        </p>
      </div>
      <p class="text-xs leading-relaxed text-muted-foreground">
        {{ t(flat ? 'materialPreview.static' : 'materialPreview.gesture') }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" :aria-pressed="!staggered" @click="staggered = false">
          {{ t('materialPreview.grid') }}
        </Button>
        <Button variant="outline" :aria-pressed="staggered" @click="staggered = true">
          {{ t('materialPreview.staggered') }}
        </Button>
        <Button v-if="!flat" variant="ghost" @click="reset?.()">
          <RotateCcw class="mr-2 h-4 w-4" />
          {{ t('materialPreview.reset') }}
        </Button>
      </div>
      <label class="flex items-center gap-3 text-sm">
        <span class="shrink-0">{{ t('materialPreview.gap') }}</span>
        <input v-model.number="gap" type="range" min="1" max="8" step="1" class="h-11 min-w-0 flex-1 accent-primary" />
      </label>
    </div>
  </Dialog>
</template>

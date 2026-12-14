<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, onActivated, onDeactivated, watch, nextTick } from 'vue'
import {
  Sun,
  Lamp,
  Maximize2,
  Minimize2,
  RotateCcw,
  Plus,
  Minus,
  Boxes,
  Move3D,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Image as Photo,
  Box,
  Armchair,
  PanelsTopLeft,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import type { FaceSplit } from '@/lib/tilePreviewFaces'
import type { Setting, createShowroom } from '@/lib/productShowroom'
import ProductImage from './ProductImage.vue'
const props = defineProps<{ url: string; urls?: string[]; model: string; paused: boolean; split: FaceSplit }>()
defineEmits<{ preview: [] }>()
const { t } = useI18n()
const modes = [
  ['tile', Box],
  ['floor', Armchair],
  ['wall', PanelsTopLeft],
  ['photo', Photo],
] as const
const mode = ref<Setting | 'photo'>('tile')
const paused = computed(() => props.paused || mode.value === 'photo')
const host = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const expanded = ref(false)
const warm = ref(false)
const ready = ref(false)
const face = ref(0)
const faceCount = ref(1)
const lightTile = ref(false)
function stepFace(delta: number) {
  face.value = (face.value + delta + faceCount.value) % faceCount.value
  scene?.showFace(face.value)
}
const failed = ref(false)
let scene: ReturnType<typeof createShowroom> | undefined
let generation = 0
let cancel = () => {}
function stop() {
  generation++
  cancel()
  scene?.dispose()
  scene = undefined
  ready.value = false
}
function fallback() {
  stop()
  failed.value = true
  mode.value = 'photo'
  dialog.value?.close()
}
let active = false
async function start() {
  if (active) return
  active = true
  const ticket = ++generation
  const image = new Image()
  image.crossOrigin = 'anonymous'
  const timeout = window.setTimeout(fallback, 15000)
  cancel = () => {
    window.clearTimeout(timeout)
    image.removeAttribute('src')
  }
  image.src = productImageUrl(props.url, 'detail')!
  try {
    await image.decode()
    if (ticket !== generation) return
    const { createShowroom } = await import('@/lib/productShowroom')
    if (ticket !== generation || !host.value) return
    scene = createShowroom(host.value, image, props.split, fallback)
    faceCount.value = scene.faceCount
    lightTile.value = scene.lightTile
    scene.showFace(face.value)
    if (mode.value !== 'photo') scene.switchTo(mode.value)
    scene.pause(paused.value)
    scene.warm(warm.value)
    ready.value = true
    clearTimeout(timeout)
  } catch {
    if (ticket === generation) fallback()
  }
}
function leave() {
  active = false
  dialog.value?.close()
  expanded.value = false
  stop()
}
onMounted(start)
onActivated(() => {
  if (!failed.value) void start()
})
onDeactivated(leave)
onBeforeUnmount(leave)
watch(
  () => props.split,
  () => {
    face.value = 0
    faceCount.value = 1
    if (!active || failed.value) return
    stop()
    active = false
    void start()
  },
)
watch(warm, (value) => scene?.warm(value))
watch(paused, (value) => scene?.pause(value))
watch(mode, (value) => {
  if (value !== 'photo') scene?.switchTo(value)
})
async function expand() {
  if (expanded.value) {
    dialog.value?.close()
    return
  }
  expanded.value = true
  await nextTick()
  dialog.value?.showModal()
}
</script>

<template>
  <div class="showroom-panel flex min-w-0 flex-1 flex-col">
    <dialog ref="dialog" class="theater" :aria-label="model" @close="expanded = false"></dialog>
    <Teleport :disabled="!expanded" :to="expanded && dialog ? dialog : 'body'">
      <section
        v-show="mode !== 'photo'"
        class="stage relative isolate overflow-hidden"
        :class="{ cinema: expanded, contrast: lightTile, amber: warm }"
        :aria-label="model"
        :aria-busy="!ready"
      >
        <div
          ref="host"
          tabindex="0"
          :aria-label="t('studio.drag')"
          @dblclick="scene?.reset()"
          @keydown.home.prevent="scene?.reset()"
          @keydown.up.prevent="scene?.zoom(0.2)"
          @keydown.down.prevent="scene?.zoom(-0.2)"
          @keydown.left.prevent="scene?.orbit(-1)"
          @keydown.right.prevent="scene?.orbit(1)"
          class="absolute inset-0 overflow-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        />
        <div v-if="!ready" class="pointer-events-none absolute inset-0 grid place-items-center text-primary">
          <Loader2 class="animate-spin" />
        </div>
        <div
          class="pointer-events-none absolute inset-x-2 top-2 flex items-center justify-between gap-1.5 sm:inset-x-4 sm:top-4"
        >
          <span
            class="plate flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium sm:text-xs"
          >
            <Move3D v-if="!expanded" />
            <span class="truncate">{{ expanded ? model : t('studio.drag') }}</span>
          </span>
          <button
            class="plate ml-auto shrink-0 rounded-full"
            :aria-label="t('studio.warm')"
            :title="t('studio.warm')"
            :aria-pressed="warm"
            @click="warm = !warm"
          >
            <Lamp v-if="warm" />
            <Sun v-else />
          </button>
          <button
            class="plate shrink-0 rounded-full"
            :aria-label="expanded ? t('studio.exit') : t('studio.expand')"
            :title="expanded ? t('studio.exit') : t('studio.expand')"
            @click="expand"
          >
            <Minimize2 v-if="expanded" />
            <Maximize2 v-else />
          </button>
        </div>
        <div
          class="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-1 sm:inset-x-4 sm:bottom-4"
        >
          <div v-if="mode === 'tile' && faceCount > 1" class="plate flex items-center rounded-full">
            <button :aria-label="t('studio.previousFace')" :title="t('studio.previousFace')" @click="stepFace(-1)">
              <ChevronLeft />
            </button>
            <span aria-live="polite" class="text-xs font-medium tabular-nums">
              <span class="mr-1 hidden sm:inline">{{ t('studio.face') }}</span>
              {{ face + 1 }} / {{ faceCount }}
            </span>
            <button :aria-label="t('studio.nextFace')" :title="t('studio.nextFace')" @click="stepFace(1)">
              <ChevronRight />
            </button>
          </div>
          <span v-else-if="!expanded" class="plate hidden rounded-full px-3 py-1.5 text-[11px] sm:inline-flex">
            {{ t('studio.note') }}
          </span>
          <div class="plate ml-auto flex rounded-full">
            <button
              :aria-label="t('productMedia.zoomOut')"
              :title="t('productMedia.zoomOut')"
              @click="scene?.zoom(-0.2)"
            >
              <Minus />
            </button>
            <button
              :aria-label="t('materialPreview.reset')"
              :title="t('materialPreview.reset')"
              @click="scene?.reset()"
            >
              <RotateCcw />
            </button>
            <button :aria-label="t('productMedia.zoomIn')" :title="t('productMedia.zoomIn')" @click="scene?.zoom(0.2)">
              <Plus />
            </button>
          </div>
        </div>
        <div v-if="expanded" class="plate absolute left-1/2 top-16 flex -translate-x-1/2 rounded-full sm:top-4">
          <button
            v-for="[key, icon] in modes.slice(0, 3)"
            :key="key"
            :aria-label="t('studio.' + key)"
            :title="t('studio.' + key)"
            :aria-pressed="mode === key"
            @click="mode = key"
          >
            <component :is="icon" />
          </button>
        </div>
      </section>
    </Teleport>
    <ProductImage
      v-if="mode === 'photo'"
      :url="url"
      :urls="urls"
      :model="model"
      variant="detail"
      :lazy="false"
      zoomable
      mobile-fullscreen
      showcase
      class="flex-1 !grid-rows-[1fr_auto]"
      media-class="min-h-[var(--stage-height)]"
    />
    <div
      class="modes grid items-stretch gap-0.5 bg-card p-1.5 sm:gap-1 sm:p-3"
      :class="failed ? 'grid-cols-[1fr_auto]' : 'grid-cols-5'"
    >
      <span v-if="failed" class="self-center px-2 text-xs text-muted-foreground">{{ t('studio.fallback') }}</span>
      <template v-else>
        <button v-for="[key, icon] in modes" :key="key" :aria-pressed="mode === key" @click="mode = key">
          <component :is="icon" class="size-4 shrink-0" />
          {{ t('studio.' + key) }}
        </button>
      </template>
      <button class="preview" :aria-label="t('materialPreview.title')" @click="$emit('preview')">
        <Boxes class="size-4 shrink-0" />
        <span class="sm:hidden">{{ t('studio.layout') }}</span>
        <span class="hidden sm:inline">{{ t('materialPreview.title') }}</span>
      </button>
    </div>
  </div>
</template>
<style scoped>
.showroom-panel {
  --stage-height: clamp(11.5rem, calc(100svh - 36rem), min(31svh, 23rem));
}
.stage {
  flex: 1;
  min-height: var(--stage-height);
  background: radial-gradient(ellipse at 36% 26%, #fffef8 0%, #ebe7df 52%, #c8c9c3 100%);
}
.stage.contrast {
  background: radial-gradient(ellipse at 36% 23%, #e3e4dc 0%, #b6c3be 54%, #82948f 100%);
}
.stage.amber {
  background: radial-gradient(ellipse at 68% 21%, #fff0d5, #c0aa8f 60%, #8e7965);
}
.modes button {
  @apply flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1 text-[11px] font-medium leading-tight text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:text-xs xl:flex-row xl:gap-1.5;
  overflow-wrap: anywhere;
}
.modes button.preview {
  @apply bg-primary/10 text-primary hover:bg-primary/20;
}
@media (min-width: 1024px) {
  .showroom-panel {
    --stage-height: clamp(22rem, 46svh, 35rem);
  }
}
.theater[open] {
  position: fixed;
  inset: 0;
  margin: 0;
  border: 0;
  padding: 0;
  width: 100%;
  max-width: none;
  height: 100dvh;
  max-height: none;
  overflow: hidden;
}
:global(body:has(dialog.theater[open])) {
  overflow: hidden;
}
.stage.cinema {
  height: 100%;
  min-height: 0;
  border-top: env(safe-area-inset-top) solid transparent;
  border-bottom: env(safe-area-inset-bottom) solid transparent;
}
.plate {
  background: rgb(252 252 246/0.85);
  backdrop-filter: blur(16px);
  color: #153f36;
  box-shadow: 0 2px 10px #163d3512;
}
.stage button {
  pointer-events: auto;
  width: 2.5rem;
  height: 2.5rem;
  display: grid;
  place-items: center;
  border-radius: 100%;
}
@media (max-width: 359px) {
  .stage button {
    width: 2.125rem;
    height: 2.25rem;
  }
}
.stage button:focus-visible {
  outline: 2px solid #106a5c;
}
@media (hover: hover) {
  .stage button:hover {
    background: #165c4e;
    color: white;
  }
}
.stage button[aria-pressed='true'] {
  background: #165c4e;
  color: white;
}
.stage svg {
  width: 1rem;
  height: 1rem;
}
.stage :deep(canvas) {
  cursor: grab;
}
.stage :deep(canvas:active) {
  cursor: grabbing;
}
</style>

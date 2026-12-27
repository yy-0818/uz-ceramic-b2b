<script setup lang="ts">
import { patioViews, type PatioView } from '@/lib/roomPlan'
import { interactionText as ui } from '@/lib/interactionText'
import { Columns2, ChevronsLeftRight, Eye } from 'lucide-vue-next'
import ShowroomLoading from './ShowroomLoading.vue'
import { computed, shallowRef, ref, onMounted, onBeforeUnmount, onActivated, onDeactivated, watch, nextTick } from 'vue'
import {
  Sun,
  CloudSun,
  Lamp,
  Maximize2,
  Minimize2,
  RotateCcw,
  Plus,
  Minus,
  Boxes,
  Blinds,
  X,
  Grid2X2,
  Grid3X3,
  Move3D,
  ChevronLeft,
  ChevronRight,
  Image as Photo,
  Box,
  House,
  Armchair,
  PanelsTopLeft,
} from 'lucide-vue-next'
import { useMediaQuery } from '@vueuse/core'
import { TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'radix-vue'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import { defaultPaving, type ShowroomLayout } from '@/lib/tilePreviewFaces'
import type { Finish } from '@/lib/tileFinish'
import type { Setting, createShowroom } from '@/lib/productShowroom'
import type { TileSpecification } from '@/lib/tileSpecification'
import PavingSettings from './PavingSettings.vue'
import PavingControls from './PavingControls.vue'
import { analyzeTilePreviewImage, sharperPreview } from '@/lib/tilePreviewTexture'
import ProductImage from './ProductImage.vue'
const patioView = defineModel<PatioView>('patioView', { default: 'garden' })
const dimensions = defineModel<TileSpecification>('dimensions')
const props = defineProps<{
  readonly?: boolean
  initialLight?: number
  roomSize?: import('@/lib/roomPlan').RoomSize
  space?: import('@/lib/roomPlan').Space
  initialMode?: Setting
  wallTile?: { url: string; width: number; height: number; finish: Finish }
  finish?: Finish
  spec?: TileSpecification
  span: number
  url: string
  urls?: string[]
  model: string
  paused: boolean
  split: ShowroomLayout
}>()
const emit = defineEmits<{ preview: []; layout: [value: ShowroomLayout] }>()
const { t } = useI18n()
const modes = [
  ['tile', Box],
  ['floor', Armchair],
  ['wall', PanelsTopLeft],
  ['exterior', House],
  ['photo', Photo],
] as const
const mode = ref<Setting | 'photo'>(props.initialMode ?? 'tile')
const paused = computed(() => props.paused || mode.value === 'photo')
const host = ref<HTMLElement>()
const marker = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const expanded = ref(false)
const mobile = useMediaQuery('(max-width: 767px)')
const lights = [
  ['studio.daylight', Sun],
  ['studio.warm', Lamp],
  ['materialPreview.reflection', Blinds],
] as const
const lightIndex = ref(props.initialLight ?? (props.split.settings?.reflection ? 2 : 0))
function sceneLight(index: number) {
  return mode.value === 'exterior' && index === 2 ? (['studio.skyReflection', CloudSun] as const) : lights[index]!
}
const currentLight = computed(() => sceneLight(lightIndex.value))
const warm = computed(() => lightIndex.value === 1)
const reflection = computed(() => lightIndex.value === 2)
const panel = ref(false)
watch(panel, (value) => scene?.panel(value))
const ready = ref(false)
const pending = ref(false)
const comparison = shallowRef<{ label: string; url: string; image: HTMLCanvasElement }>()
const sameMaterial = computed(() => comparison.value?.url === props.url && comparison.value?.label === props.model)
const referenceLayer = ref<HTMLElement>()
watch(referenceLayer, (el) => {
  if (el && comparison.value) el.replaceChildren(comparison.value.image)
})
watch(comparison, (still, _, onCleanup) => {
  const el = host.value
  if (!still || !el) return
  const { clientWidth: w, clientHeight: h } = el
  const observer = new ResizeObserver(() => {
    if (Math.abs(el.clientWidth - w) > 1 || Math.abs(el.clientHeight - h) > 1) comparison.value = undefined
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})
const divider = ref(50)
const clean = ref(false)
function compare() {
  const still = scene?.snapshot(1600)
  if (!still) return
  divider.value = 50
  toolsOpen.value = false
  comparison.value = { label: props.model, url: props.url, image: still }
}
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
  comparison.value = undefined
  pending.value = false
  clean.value = false
  fileTicket++
  cancelAnimationFrame(cropFrame)
  clearTimeout(timer)
  requested = undefined
  original = undefined
  imageAnalysis.value = undefined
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
let pairedWall: Parameters<typeof createShowroom>[9]
const missingWall = ref(false)
let active = false
async function start() {
  if (active) return
  active = true
  const ticket = ++generation
  const image = new Image()
  image.crossOrigin = 'anonymous'
  const timeout = window.setTimeout(fallback, 15000)
  cancel = () => {
    clearTimeout(timeout)
    image.removeAttribute('src')
  }
  image.src = productImageUrl(props.url, 'detail')!
  try {
    const [lib] = await Promise.all([import('@/lib/productShowroom'), image.decode()])
    if (ticket !== generation) return
    pairedWall = undefined
    missingWall.value = false
    if (props.wallTile) {
      const wall = new Image()
      wall.crossOrigin = 'anonymous'
      wall.src = productImageUrl(props.wallTile.url, 'detail')!
      try {
        await wall.decode()
        if (ticket !== generation) return
        pairedWall = { ...props.wallTile, image: analyzeTilePreviewImage(wall, true) }
      } catch {
        if (ticket !== generation) return
        missingWall.value = true
      }
    }
    build = lib.createShowroom
    original = analyzeTilePreviewImage(image, true)
    imageAnalysis.value = custom.value ?? original
    clearTimeout(timeout)
  } catch {
    if (ticket === generation) fallback()
  }
}
const toolsOpen = ref(false),
  topView = ref(false)
const board = ref(false)
const boardTop = ref(false)
const view = computed(() => (mode.value === 'tile' && board.value ? 'board' : mode.value))
const initial = props.split.settings ?? defaultPaving
const patternSeed = ref(initial.patternSeed ?? 0)
const gap = ref(initial.gap),
  staggered = ref(initial.staggered),
  grout = ref(initial.grout)
const cropX = ref(initial.cropX),
  cropY = ref(initial.cropY),
  cropZoom = ref(initial.cropZoom)
const columns = ref(props.split.columns),
  rows = ref(props.split.rows)
type Analysis = ReturnType<typeof analyzeTilePreviewImage>
let original: Analysis | undefined, build: typeof createShowroom | undefined
const imageAnalysis = shallowRef<Analysis>(),
  custom = shallowRef<Analysis>()
const localTexture = computed(() => !!custom.value),
  fileError = ref('')
// Keep browsing lightweight. Request the larger asset only when paving.
function thumbnail() {
  if (!ready.value || pending.value || localTexture.value || mode.value === 'photo') return
  return scene?.snapshot(192)?.toDataURL('image/jpeg', 0.66)
}
defineExpose({ light: lightIndex, localTexture, thumbnail })
let requested: Analysis | undefined
watch([view, imageAnalysis], async ([mode, analysis]) => {
  if (
    !analysis ||
    analysis !== original ||
    analysis === requested ||
    !['board', 'floor', 'wall', 'exterior'].includes(mode)
  )
    return
  requested = analysis
  const hd = await sharperPreview(props.url, analysis)
  if (!hd || original !== analysis) return
  original = requested = hd
  if (imageAnalysis.value === analysis) imageAnalysis.value = hd
})
let fileTicket = 0,
  timer = 0
async function chooseTexture(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0]
  input.value = ''
  if (!file) return
  const ticket = ++fileTicket
  if (!['image/png', 'image/webp', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    fileError.value = t('materialPreview.fileError')
    return
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (ticket !== fileTicket) return
    if (image.naturalWidth * image.naturalHeight > 40000000) throw Error()
    custom.value = analyzeTilePreviewImage(image, false)
    changeTexture()
  } catch {
    if (ticket === fileTicket) fileError.value = t('materialPreview.fileError')
  } finally {
    URL.revokeObjectURL(url)
  }
}
function changeTexture() {
  fileError.value = ''
  imageAnalysis.value = custom.value ?? original
  columns.value = custom.value ? 0 : props.split.columns
  rows.value = custom.value ? 0 : props.split.rows
  cropX.value = cropY.value = 50
  cropZoom.value = 1
  face.value = 0
}
function restoreTexture() {
  fileTicket++
  custom.value = undefined
  changeTexture()
}
watch(
  [columns, rows, gap, grout, patternSeed, staggered, reflection, cropX, cropY, cropZoom, dimensions],
  () =>
    emit('layout', {
      columns: columns.value,
      rows: rows.value,
      settings: {
        gap: gap.value,
        grout: grout.value,
        patternSeed: patternSeed.value,
        staggered: staggered.value,
        reflection: reflection.value,
        cropX: cropX.value,
        cropY: cropY.value,
        cropZoom: cropZoom.value,
        size: dimensions.value,
      },
    }),
  { deep: true },
)
function redraw() {
  clearTimeout(timer)
  if (!active || !imageAnalysis.value || !build || !host.value || failed.value) return
  const prior = scene?.release()
  try {
    scene = build(
      host.value,
      imageAnalysis.value,
      {
        rows: rows.value,
        columns: columns.value,
        settings: {
          gap: gap.value,
          grout: grout.value,
          patternSeed: patternSeed.value,
          staggered: staggered.value,
          reflection: reflection.value,
          size: dimensions.value ?? props.spec,
          cropX: cropX.value,
          cropY: cropY.value,
          cropZoom: cropZoom.value,
        },
      },
      fallback,
      (top) => {
        boardTop.value = top
      },
      prior,
      props.finish,
      props.span,
      () => {
        ready.value = true
        pending.value = false
      },
      pairedWall,
      props.space,
      props.roomSize,
    )
    faceCount.value = scene.faceCount
    face.value %= scene.faceCount
    lightTile.value = scene.lightTile
    scene.patio(patioView.value)
    scene.panel(panel.value)
    scene.showFace(face.value)
    if (view.value !== 'photo') scene.switchTo(view.value)
    scene.pause(paused.value)
    scene.warm(warm.value, false)
    if (view.value !== 'board' && topView.value) scene.overhead(true)
  } catch {
    prior?.renderer.dispose()
    prior?.renderer.domElement.remove()
    fallback()
  }
}
watch([columns, rows], () => {
  face.value = 0
})
watch(
  () => props.finish,
  (value) => scene?.finish(value),
)
watch(patternSeed, (seed) => {
  if (seed && view.value === 'tile' && !panel.value) board.value = true
})
watch([gap, staggered, patternSeed], ([n, v, seed]) => scene?.layout(n, v, seed))
let cropFrame = 0
watch([cropX, cropY, cropZoom], () => {
  cancelAnimationFrame(cropFrame)
  cropFrame = requestAnimationFrame(() => scene?.crop(cropX.value, cropY.value, cropZoom.value))
})
// Keep the last frame and relative orbit while the replacement material decodes.
watch([() => props.url, () => props.wallTile?.url, () => props.model], () => {
  if (!props.space || props.readonly || !active) return
  cancel()
  clearTimeout(timer)
  fileTicket++
  original = requested = undefined
  imageAnalysis.value = custom.value = undefined
  face.value = 0
  failed.value = false
  if (mode.value === 'photo') mode.value = props.initialMode ?? 'floor'
  pending.value = !!scene
  active = false
  void start()
})
watch(
  [view, patioView, lightIndex, () => props.roomSize, expanded, grout, patternSeed, gap, staggered, topView],
  () => {
    comparison.value = undefined
    clean.value = false
  },
)
watch([imageAnalysis, columns, rows, dimensions, () => props.spec], () => {
  clearTimeout(timer)
  timer = window.setTimeout(redraw, 90)
})
watch(
  () => props.roomSize,
  () => {
    clearTimeout(timer)
    timer = window.setTimeout(redraw, 260)
  },
)
watch(patioView, (value) => {
  topView.value = false
  scene?.patio(value)
})
watch(grout, (v) => scene?.recolor(v))
watch(reflection, (v) => scene?.reflect(v))
function chooseBoardView(top: boolean) {
  boardTop.value = top
  scene?.overhead(top)
}
function toggleAngle() {
  topView.value = !topView.value
  scene?.overhead(topView.value)
}
function leave() {
  toolsOpen.value = false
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
watch(warm, (value) => scene?.warm(value))
watch(paused, (value) => scene?.pause(value))
watch(view, (value) => {
  topView.value = false
  if (value === 'photo') toolsOpen.value = false
  else scene?.switchTo(value)
})
watch(mode, () => {
  if (mobile.value && !expanded.value && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    marker.value?.animate([{ scale: '1' }, { scale: '1.14 .87' }, { scale: '.96 1.04' }, { scale: '1' }], {
      duration: 310,
      easing: 'ease-out',
    })
  }
})
function resetView() {
  if (view.value === 'board') boardTop.value = false
  topView.value = false
  scene?.reset()
}
async function expand() {
  if (expanded.value) {
    dialog.value?.close()
    return
  }
  expanded.value = true
  await nextTick()
  dialog.value?.showModal()
}

let swipeStart: PointerEvent | undefined
let lastTap: PointerEvent | undefined
function beginGesture(event: PointerEvent) {
  if ((!expanded.value && !props.space) || props.readonly || event.button !== 0) return
  swipeStart = event.isPrimary && !toolsOpen.value ? event : undefined
  if (!swipeStart) lastTap = undefined
}
function finishGesture(event: PointerEvent) {
  const start = swipeStart
  swipeStart = undefined
  if (!start || start.pointerId !== event.pointerId) return
  const horizontal = Math.abs(event.clientX - start.clientX)
  const vertical = event.clientY - start.clientY
  const elapsed = event.timeStamp - start.timeStamp
  const tap = elapsed < 280 && Math.hypot(horizontal, vertical) < 12
  const doubleTap =
    tap &&
    lastTap &&
    event.timeStamp - lastTap.timeStamp < 340 &&
    Math.hypot(event.clientX - lastTap.clientX, event.clientY - lastTap.clientY) < 32
  lastTap = tap && !doubleTap ? event : undefined
  if (tap) clean.value = doubleTap ? false : !clean.value
  if (expanded.value && (doubleTap || (elapsed < 360 && vertical > 76 && vertical > horizontal * 3)))
    dialog.value?.close()
}
function closeTheater() {
  expanded.value = false
  toolsOpen.value = false
  swipeStart = lastTap = undefined
}
const stageTools = computed(() =>
  [
    {
      key: 'layout',
      visible: mode.value === 'tile',
      icon: Grid3X3,
      label: t('materialPreview.title'),
      pressed: board.value,
      activate: () => (board.value = !board.value),
    },
    {
      key: 'panel',
      visible: view.value === 'tile',
      icon: Grid2X2,
      label: t('studio.panel'),
      pressed: panel.value,
      activate: () => (panel.value = !panel.value),
    },
    {
      key: 'compare',
      visible: !!props.space && ready.value && !pending.value && !localTexture.value && !expanded.value,
      icon: Columns2,
      label: ui('compare'),
      hint: ui('compareHint'),
      activate: compare,
    },
    {
      key: 'settings',
      visible: true,
      icon: Boxes,
      label: t('studio.settings'),
      hint: t('studio.settingsHint'),
      expanded: toolsOpen.value,
      activate: () => (toolsOpen.value = !toolsOpen.value),
    },
    {
      key: 'light',
      visible: true,
      icon: currentLight.value[1],
      label: t(currentLight.value[0]),
      hint: t('studio.lightHint', { light: t(sceneLight((lightIndex.value + 1) % lights.length)[0]) }),
      activate: () => (lightIndex.value = (lightIndex.value + 1) % lights.length),
    },
    {
      key: 'expand',
      visible: !expanded.value && !(props.space && mobile.value),
      icon: Maximize2,
      label: t('studio.expand'),
      hint: t('studio.expandHint'),
      activate: expand,
    },
  ].filter((tool) => tool.visible),
)
</script>

<template>
  <div class="showroom-panel flex min-w-0 flex-1 flex-col">
    <p v-if="missingWall" role="status" class="p-2 text-sm text-destructive">{{ t('gallery.failed') }}</p>
    <dialog ref="dialog" class="theater" :aria-label="model" @close="closeTheater"></dialog>
    <Teleport :disabled="!expanded" :to="expanded && dialog ? dialog : 'body'">
      <div v-show="mode !== 'photo'" class="workbench" :class="{ immersive: expanded }">
        <section
          class="stage relative isolate overflow-hidden"
          :class="{ cinema: expanded, contrast: lightTile, amber: warm }"
          :aria-label="model"
          :aria-busy="!ready || pending"
        >
          <div
            ref="host"
            :inert="!!comparison"
            :class="{ revealed: ready }"
            tabindex="0"
            :aria-label="t('studio.drag')"
            @pointerdown.capture="beginGesture"
            @pointerup.capture="finishGesture"
            @pointercancel="swipeStart = lastTap = undefined"
            @dblclick="expanded ? dialog?.close() : resetView()"
            @keydown.home.prevent="resetView"
            @keydown.up.prevent="scene?.zoom(0.2)"
            @keydown.down.prevent="scene?.zoom(-0.2)"
            @keydown.left.prevent="scene?.orbit(-1)"
            @keydown.right.prevent="scene?.orbit(1)"
            class="model-host absolute inset-0 overflow-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          />
          <div v-if="comparison" class="comparison absolute inset-0 isolate" @keydown.esc.stop="comparison = undefined">
            <template v-if="!sameMaterial && !pending">
              <div
                ref="referenceLayer"
                aria-hidden="true"
                class="comparison-still pointer-events-none absolute inset-0 size-full"
                :style="{ clipPath: 'inset(0 ' + (100 - divider) + '% 0 0)' }"
              />
              <div
                class="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-md"
                :style="{ left: divider + '%' }"
              >
                <span
                  class="comparison-grip absolute top-1/2 left-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-black shadow-lg"
                >
                  <ChevronsLeftRight />
                </span>
              </div>
              <input
                v-model.number="divider"
                type="range"
                min="0"
                max="100"
                :aria-label="ui('divider')"
                class="absolute inset-0 size-full touch-none cursor-ew-resize opacity-0"
              />
            </template>
            <div
              class="comparison-labels pointer-events-none absolute inset-x-2 top-3 flex items-center gap-2 text-xs font-semibold"
            >
              <span class="truncate rounded-full bg-black/70 px-3 py-2 text-white">{{ comparison.label }}</span>
              <span class="ml-auto min-w-0 break-words rounded-2xl bg-black/70 px-3 py-2 text-white">
                {{ sameMaterial ? ui('compareHint') : model }}
              </span>
              <button
                type="button"
                class="plate pointer-events-auto shrink-0 rounded-full"
                :aria-label="t('common.close')"
                @click="comparison = undefined"
              >
                <X />
              </button>
            </div>
          </div>
          <button
            v-if="clean"
            type="button"
            class="restore-tools plate absolute right-3 top-3 rounded-full"
            :aria-label="ui('restore')"
            @click="clean = false"
          >
            <Eye />
          </button>
          <span
            v-if="pending"
            role="status"
            class="absolute inset-x-0 top-1/2 mx-auto w-fit rounded-full bg-black/70 px-3 py-1.5 text-sm text-white"
          >
            {{ t('productMedia.loading') }}
          </span>
          <span
            v-if="roomSize && ready && expanded && !clean"
            class="plate pointer-events-none absolute left-3 bottom-16 md:bottom-14 px-3 py-1.5 text-xs tabular-nums rounded-full max-md:!bottom-[calc(4.875rem+max(10px,env(safe-area-inset-bottom)))] max-md:max-w-[calc(100%-10rem)] max-md:truncate max-md:px-2 max-md:text-[11px]"
          >
            {{ roomSize.length }} × {{ roomSize.width }} × {{ roomSize.height }} m
          </span>
          <Transition name="loader" :css="!initialMode">
            <ShowroomLoading v-if="space && !ready" :label="readonly ? model : t('plans.' + space) + ' · ' + model" />
            <div
              v-else-if="!ready"
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 grid place-items-center"
            >
              <div class="tile-loader">
                <i v-for="n in 4" :key="n" />
              </div>
            </div>
          </Transition>
          <div
            v-if="!readonly && !comparison && !clean"
            class="stage-tools pointer-events-none absolute inset-x-2 top-2 flex items-center justify-end gap-1.5 sm:inset-x-4 sm:top-4"
          >
            <button v-if="expanded" class="plate exit mr-auto" :aria-label="t('studio.exit')" @click="dialog?.close()">
              <Minimize2 />
              {{ t('studio.tools.exit') }}
            </button>
            <div v-else-if="space === 'terrace'" class="patio-views plate mr-auto rounded-full flex p-0.5">
              <button
                v-for="angle in patioViews"
                :key="angle"
                :aria-pressed="patioView === angle"
                @click="patioView === angle ? resetView() : (patioView = angle)"
              >
                {{ t('plans.patio_' + angle) }}
              </button>
            </div>
            <span
              v-else
              class="stage-hint plate mr-auto flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium sm:text-xs"
            >
              <Move3D />
              <span class="truncate">{{ t('studio.drag') }}</span>
            </span>
            <TooltipProvider :delay-duration="200" ignore-non-keyboard-focus>
              <TooltipRoot v-for="tool in stageTools" :key="tool.key">
                <TooltipTrigger as-child>
                  <button
                    type="button"
                    class="plate shrink-0"
                    :class="{ paving: tool.key === 'layout' || tool.key === 'settings' }"
                    :aria-label="tool.label"
                    :aria-pressed="tool.pressed"
                    :aria-expanded="tool.expanded"
                    :data-light="tool.key === 'light' ? lightIndex : undefined"
                    @click="tool.activate"
                  >
                    <component :is="tool.icon" />
                    <span v-if="tool.key === 'layout'" class="hidden xl:inline">{{ tool.label }}</span>
                    <span v-else-if="tool.key === 'settings'" class="hidden lg:inline">{{ tool.label }}</span>
                  </button>
                </TooltipTrigger>
                <TooltipPortal :to="expanded ? dialog : 'body'">
                  <TooltipContent
                    side="bottom"
                    :side-offset="8"
                    :collision-padding="12"
                    class="z-[90] max-w-60 rounded-xl bg-[#095643] px-3 py-2 text-center text-xs font-medium leading-5 text-white shadow-lg"
                  >
                    {{ tool.hint ?? tool.label }}
                  </TooltipContent>
                </TooltipPortal>
              </TooltipRoot>
            </TooltipProvider>
          </div>
          <div
            v-if="!readonly && !comparison && !clean"
            class="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-1 sm:inset-x-4 sm:bottom-4"
          >
            <div v-if="view === 'board'" class="plate hidden rounded-full md:flex">
              <button
                v-for="top in [false, true]"
                :key="String(top)"
                class="angle"
                :aria-pressed="boardTop === top"
                @click="chooseBoardView(top)"
              >
                {{ t(top ? 'materialPreview.top' : 'materialPreview.perspective') }}
              </button>
            </div>
            <div v-else-if="mode === 'tile' && faceCount > 1" class="plate flex items-center rounded-full">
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
            <span
              v-else-if="!expanded && !roomSize"
              :class="{ 'max-md:!hidden': roomSize }"
              class="plate hidden rounded-full px-3 py-1.5 text-[11px] sm:inline-flex"
            >
              {{ t('studio.note') }}
            </span>
            <div
              v-if="!space || !mobile"
              class="plate zoom flex rounded-full"
              :class="view === 'exterior' ? 'sm:ml-auto' : 'ml-auto'"
            >
              <button
                :aria-label="t('productMedia.zoomOut')"
                :title="t('productMedia.zoomOut')"
                @click="scene?.zoom(-0.2)"
              >
                <Minus />
              </button>
              <button :aria-label="t('materialPreview.reset')" :title="t('materialPreview.reset')" @click="resetView">
                <RotateCcw />
              </button>
              <button
                :aria-label="t('productMedia.zoomIn')"
                :title="t('productMedia.zoomIn')"
                @click="scene?.zoom(0.2)"
              >
                <Plus />
              </button>
            </div>
          </div>
          <div
            v-if="expanded && !space && !clean"
            class="plate absolute bottom-14 left-1/2 flex -translate-x-1/2 gap-1 rounded-full p-1 sm:bottom-16 lg:bottom-2"
          >
            <button
              v-for="[key, icon] in modes.slice(0, -1)"
              :key="key"
              :aria-label="t(key === 'floor' && space ? 'plans.' + space : 'studio.' + key)"
              :title="t(key === 'floor' && space ? 'plans.' + space : 'studio.' + key)"
              :aria-pressed="mode === key"
              @click="mode = key"
            >
              <component :is="icon" />
            </button>
          </div>
        </section>
        <Teleport to="body" :disabled="!mobile || expanded">
          <aside
            v-if="toolsOpen && !readonly"
            @keydown.esc.stop="toolsOpen = false"
            class="paving-tools space-y-1 md:space-y-2 bg-card px-3 pb-3 text-foreground"
            :aria-label="t('studio.settings')"
          >
            <div class="sticky top-0 z-10 flex items-center justify-between bg-card">
              <strong class="text-sm">{{ t('studio.settings') }}</strong>
              <span class="text-xs text-muted-foreground">{{ t('materialPreview.faces', { n: faceCount }) }}</span>
              <button
                class="grid size-9 place-items-center rounded-full hover:bg-muted"
                :aria-label="t('common.close')"
                @click="toolsOpen = false"
              >
                <X class="size-4" />
              </button>
            </div>
            <div v-if="view !== 'board'" class="text-xs md:grid" :class="space ? 'grid' : 'hidden'">
              <button
                class="min-h-9 rounded-lg border px-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                :aria-pressed="topView"
                @click="toggleAngle"
              >
                {{
                  t(
                    topView
                      ? 'materialPreview.perspective'
                      : view === 'exterior' || view === 'wall'
                        ? 'studio.frontView'
                        : 'materialPreview.top',
                  )
                }}
              </button>
            </div>
            <PavingControls
              v-model:pattern-seed="patternSeed"
              :face-count="faceCount"
              v-model:staggered="staggered"
              v-model:gap="gap"
              v-model:grout="grout"
            />
            <details class="rounded-xl border bg-muted/20 px-3">
              <summary class="cursor-pointer py-2 md:py-3 text-sm font-medium">
                {{ t('materialPreview.settings') }}
              </summary>
              <div class="pb-3">
                <PavingSettings
                  :portal-target="expanded ? dialog : undefined"
                  v-model:columns="columns"
                  v-model:rows="rows"
                  v-model:crop-x="cropX"
                  v-model:crop-y="cropY"
                  v-model:crop-zoom="cropZoom"
                  :spec="spec"
                  v-model:dimensions="dimensions"
                  :file-error="fileError"
                  :local-texture="localTexture"
                  :image-analysis="!!imageAnalysis"
                  @choose="chooseTexture"
                  @restore="restoreTexture"
                />
              </div>
              <p v-if="mobile" class="pb-3 text-xs leading-relaxed text-muted-foreground">
                {{ t('materialPreview.notice') }}
              </p>
            </details>
            <p v-if="!mobile" class="text-xs leading-relaxed text-muted-foreground">
              {{ t('materialPreview.notice') }}
            </p>
          </aside>
        </Teleport>
      </div>
    </Teleport>
    <p v-if="failed && readonly" role="alert" class="m-auto">{{ t('feedback.failed') }}</p>
    <ProductImage
      v-else-if="mode === 'photo'"
      :url="url"
      :urls="urls"
      :model="model"
      variant="detail"
      :lazy="false"
      zoomable
      mobile-fullscreen
      showcase
      class="photo-stage min-h-[var(--stage-height)] flex-1"
    />
    <div
      v-if="!readonly && (!space || failed)"
      class="modes relative grid items-stretch bg-card px-1.5 md:gap-1 md:p-3"
      :class="failed ? 'grid-cols-[1fr_auto]' : 'grid-cols-5'"
    >
      <span v-if="failed" class="self-center px-2 text-xs text-muted-foreground">{{ t('studio.fallback') }}</span>
      <template v-else>
        <span
          ref="marker"
          aria-hidden="true"
          class="mode-marker md:hidden"
          :style="{ '--index': modes.findIndex(([key]) => key === mode) }"
        />
        <button
          v-for="[key, icon] in modes"
          :key="key"
          :aria-label="t(key === 'floor' && space ? 'plans.' + space : 'studio.' + key)"
          :title="t(key === 'floor' && space ? 'plans.' + space : 'studio.' + key)"
          :aria-pressed="mode === key"
          @click="mode = key"
        >
          <component :is="icon" class="size-5 shrink-0 md:size-4" />
          <span class="hidden md:inline">{{ t(key === 'floor' && space ? 'plans.' + space : 'studio.' + key) }}</span>
        </button>
      </template>
      <button v-if="failed" class="preview" :aria-label="t('materialPreview.title')" @click="$emit('preview')">
        <Boxes class="size-4 shrink-0" />
        <span class="sm:hidden">{{ t('studio.layout') }}</span>
        <span class="hidden sm:inline">{{ t('materialPreview.title') }}</span>
      </button>
    </div>
  </div>
</template>
<style scoped>
.showroom-panel {
  --stage-height: clamp(
    clamp(10rem, calc(100svh - 31.5rem), 12.25rem),
    calc(100svh - 35.25rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)),
    min(37svh, 26rem)
  );
}
@media (prefers-reduced-motion: no-preference) {
  .photo-stage {
    animation: photo-in 210ms ease-out;
  }
  @keyframes photo-in {
    from {
      opacity: 0.4;
    }
  }
}
.workbench {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  container-type: inline-size;
}
.workbench.immersive {
  height: 100%;
  width: 100%;
}
.paving-tools {
  position: absolute;
  z-index: 5;
  inset: 4rem 0.75rem auto auto;
  max-height: calc(100% - 4.75rem);
  width: 19rem;
  max-width: calc(100% - 1.5rem);
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid hsl(var(--border));
  border-radius: 1rem;
  box-shadow:
    0 12px 36px #122c2426,
    0 2px 6px #122c2412;
  --slide: translateX(1rem);
}
@media (max-width: 767px) {
  .showroom-panel {
    --stage-height: 11rem;
  }
  .paving-tools {
    position: fixed;
    inset: auto 0 0;
    z-index: 80;
    width: 100%;
    max-width: none;
    max-height: 44dvh;
    border-radius: 1.25rem 1.25rem 0 0;
    padding-bottom: max(0.375rem, env(safe-area-inset-bottom));
    --slide: translateY(2rem);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .paving-tools {
    animation: reveal-tools 0.2s ease-out;
  }
  @keyframes reveal-tools {
    from {
      opacity: 0;
      transform: var(--slide);
    }
  }
}
.stage button[data-light]:not([data-light='0']),
.stage button[aria-expanded='true'] {
  background: #095643;
  color: white;
}

.stage {
  min-width: 0;
  flex: 1;
  min-height: var(--stage-height);
  background: radial-gradient(ellipse at 36% 26%, #fffef8 0%, #ebe7df 52%, #c8c9c3 100%);
}
.stage.contrast {
  background: radial-gradient(ellipse at 36% 23%, #e3e4dc 0%, #b6c3be 54%, #82948f 100%);
}
.stage.amber {
  background: radial-gradient(ellipse at 68% 21%, #ffe6bb, #c8a27c 60%, #946e50);
}
.comparison-still :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
.stage .comparison-grip svg {
  width: 1.35rem;
  height: 1.35rem;
}
.comparison:has(input:focus-visible) .comparison-grip {
  outline: 3px solid hsl(var(--primary));
}
.model-host {
  opacity: 0;
}
.model-host.revealed {
  opacity: 1;
}
.tile-loader {
  display: grid;
  grid-template-columns: repeat(2, 17px);
  gap: 3px;
  transform: rotate(-12deg) skewY(5deg);
}
.tile-loader i {
  height: 17px;
  border-radius: 3px;
  background: #095643;
}
@media (prefers-reduced-motion: no-preference) {
  .tile-loader i {
    animation: tile-pulse 1.2s ease-in-out infinite;
  }
  .tile-loader i:nth-child(2) {
    animation-delay: -0.9s;
  }
  .tile-loader i:nth-child(4) {
    animation-delay: -0.6s;
  }
  .tile-loader i:nth-child(3) {
    animation-delay: -0.3s;
  }
  @keyframes tile-pulse {
    0%,
    100% {
      opacity: 0.35;
      transform: scale(0.85);
    }
    50% {
      opacity: 0.95;
      transform: translateY(-3px);
    }
  }
  .loader-leave-active {
    transition: opacity 150ms ease-out;
  }
  .loader-leave-to {
    opacity: 0;
  }
  .model-host.revealed {
    animation: model-in 420ms cubic-bezier(0.2, 0.75, 0.25, 1) both;
  }
  @keyframes model-in {
    from {
      opacity: 0;
      filter: blur(3px);
    }
  }
}
.mode-marker {
  position: absolute;
  left: 0.375rem;
  top: 5px;
  bottom: 5px;
  width: calc((100% - 0.75rem) / 5);
  translate: calc(var(--index) * 100%);
  pointer-events: none;
}
.mode-marker::before {
  content: '';
  position: absolute;
  inset: 0 2px;
  border-radius: 11px;
  background: #095643;
}
@media (max-width: 767px) {
  .modes button[aria-pressed] {
    position: relative;
    background: transparent;
  }
}
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  .mode-marker {
    transition: translate 270ms cubic-bezier(0.22, 0.8, 0.28, 1);
  }
  .modes button[aria-pressed] {
    transition: color 150ms ease;
  }
  .modes button[aria-pressed='true'] svg {
    animation: settle 300ms ease-out;
  }
  @keyframes settle {
    0% {
      transform: scale(0.82, 1.08);
    }
    55% {
      transform: scale(1.12, 0.93);
    }
  }
}
.modes button {
  @apply flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1 text-[11px] font-medium leading-tight text-muted-foreground md:hover:bg-muted md:aria-pressed:bg-[#095643] aria-pressed:text-white sm:text-xs xl:flex-row xl:gap-1.5;
  overflow-wrap: anywhere;
}
.modes button.preview {
  @apply bg-primary/10 text-primary hover:bg-primary/20;
}
@media (min-width: 1024px) {
  .showroom-panel {
    --stage-height: clamp(25rem, 54svh, 41rem);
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
  height: auto;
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
@media (min-width: 1024px) {
  .stage button.paving {
    display: flex;
    justify-content: center;
    gap: 0.375rem;
    width: auto;
    padding: 0 0.875rem;
    border-radius: 2rem;
    font-size: 0.75rem;
    font-weight: 600;
  }
}
.stage .patio-views button {
  width: auto;
  min-width: 44px;
  height: 36px;
  padding-inline: 9px;
  font-size: 12px;
  border-radius: 999px;
}
@container (max-width:520px) {
  .stage .patio-views button {
    padding-inline: 5px;
    font-size: 11px;
  }
}
.stage button.angle {
  width: auto;
  padding: 0 0.65rem;
  font-size: 0.75rem;
  border-radius: 999px;
}
@container (max-width:520px) {
  .stage button.paving span,
  .stage-hint {
    display: none;
  }
  .stage button.paving {
    width: 2.5rem;
    padding: 0;
  }
  .stage button.angle {
    padding: 0 0.35rem;
    font-size: 0.68rem;
  }
}
.stage button.exit {
  @apply flex w-auto gap-1.5 rounded-full px-3 text-xs font-semibold;
}
.zoom button:nth-child(2) {
  position: relative;
}
.zoom button:nth-child(2)::before,
.zoom button:nth-child(2)::after {
  content: '';
  @apply absolute inset-y-3 left-0 w-px bg-[#095643]/20;
}
.zoom button:nth-child(2)::after {
  left: auto;
  right: 0;
}
.stage button:focus-visible {
  outline: 2px solid #106a5c;
}
@media (hover: hover) {
  .stage button:hover {
    background: #095643;
    color: white;
  }
}
.stage button[aria-pressed='true'] {
  background: #095643;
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

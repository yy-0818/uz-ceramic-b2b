<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, nextTick, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { Minus, Plus, RotateCcw, Move3D, Sun, Lamp, CloudSun, Maximize2, Minimize2 } from 'lucide-vue-next'
import { useMediaQuery } from '@vueuse/core'
import { useI18n } from '@/lib/i18n'
import { sample, type Sample } from '@/lib/facade'
import { building } from '@/lib/facadeModel'
const props = defineProps<{
  main: Sample
  accent?: Sample
  readonly?: boolean
  initialLight?: number
  initialView?: (typeof views)[number]
}>()
const { t } = useI18n()
const mobile = useMediaQuery('(max-width: 767px)')
const views = ['3D', 'front', 'rear', 'lobby'] as const
const view = ref<(typeof views)[number]>(props.initialView ?? '3D')
const dialog = ref<HTMLDialogElement>()
const expanded = ref(false)
const modes = [
  ['studio.daylight', Sun],
  ['studio.warm', Lamp],
  ['studio.skyReflection', CloudSun],
] as const
const light = ref(props.initialLight ?? 0)
defineExpose({ light, view })
const hint = computed(() => t('studio.lightHint', { light: t(modes[(light.value + 1) % modes.length]![0]) }))
const announce = ref(false)
let timer = 0
function cycle() {
  light.value = (light.value + 1) % modes.length
  scene?.lighting(light.value)
  announce.value = true
  clearTimeout(timer)
  timer = window.setTimeout(() => (announce.value = false), 1500)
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
const model = ref<HTMLElement>()
const busy = ref(true),
  failed = ref(false)
let scene: ReturnType<typeof building> | undefined
let revision = 0

const samples = new Map<string, ReturnType<typeof sample>>()
function texture(s: Sample) {
  const key = JSON.stringify(s)
  if (!samples.has(key)) {
    if (samples.size >= 3) samples.delete(samples.keys().next().value!)
    samples.set(key, sample(s))
  }
  return samples.get(key)!
}
async function refresh() {
  const id = ++revision
  busy.value = true
  failed.value = false
  try {
    if (!scene) {
      scene = building(model.value!)
      scene.lighting(light.value)
      reset()
    }
    const [main, accent] = await Promise.all([texture(props.main), props.accent && texture(props.accent)])
    if (id === revision) scene.set(main, accent)
  } catch {
    if (id === revision) {
      failed.value = true

      samples.clear()
    }
  } finally {
    if (id === revision) busy.value = false
  }
}
function reset() {
  scene?.reset(view.value)
}
function zoom(inward: boolean) {
  scene?.zoom(inward)
}
onMounted(refresh)
watch(view, (v) => scene?.reset(v, !mobile.value))
watch(mobile, (small) => {
  if (small && !props.readonly) view.value = '3D'
})
watch(() => JSON.stringify([props.main, props.accent]), refresh)
onBeforeUnmount(() => {
  clearTimeout(timer)
  revision++
  scene?.dispose()
})
const pullEnabled = onPageRefresh(
  async () => {
    await refresh()
    return !failed.value
  },
  { section: true, when: () => failed.value && !expanded.value && !props.readonly, busy: () => busy.value },
)
</script>
<template>
  <dialog ref="dialog" class="facade-dialog" :aria-label="t('plans.facade')" @close="expanded = false"></dialog>
  <Teleport :disabled="!expanded" :to="expanded && dialog ? dialog : 'body'">
    <div
      class="facade flex-1 min-h-0 relative overflow-hidden flex flex-col items-center"
      :class="{ expanded }"
      :data-light="light"
    >
      <div v-if="!readonly" class="toolbar">
        <span class="plate drag">
          <Move3D :size="16" />
          {{ t('studio.drag') }}
        </span>
        <button class="plate action" :title="hint" :aria-label="hint" @click="cycle">
          <component :is="modes[light]![1]" :size="19" />
        </button>
        <button
          class="plate action"
          :title="t(expanded ? 'studio.tools.exit' : 'studio.tools.expand')"
          :aria-label="t(expanded ? 'studio.tools.exit' : 'studio.tools.expand')"
          @click="expand"
        >
          <component :is="expanded ? Minimize2 : Maximize2" :size="19" />
        </button>
      </div>
      <span role="status" class="pointer-events-none absolute top-1/2 z-10">
        <span v-if="announce" class="plate px-3 py-2 text-xs">{{ t(modes[light]![0]) }}</span>
      </span>
      <div v-if="!mobile && !readonly" class="views plate absolute flex p-1 text-xs z-10">
        <button
          v-for="v in views"
          :key="v"
          class="px-3 min-h-9 rounded-full aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          :aria-pressed="view === v"
          @click="view = v"
        >
          {{ v === '3D' ? v : t('plans.' + v) }}
        </button>
      </div>
      <div class="absolute inset-0" :class="{ 'opacity-0': failed }">
        <div ref="model" class="absolute inset-0 cursor-grab active:cursor-grabbing" @dblclick="reset" />
      </div>
      <div v-if="!mobile && !readonly" class="zoom plate absolute flex z-10">
        <button class="action" :aria-label="t('productMedia.zoomOut')" @click="zoom(false)">
          <Minus :size="18" />
        </button>
        <button class="action" :aria-label="t('plans.resetFacade')" @click="reset"><RotateCcw :size="18" /></button>
        <button class="action" :aria-label="t('productMedia.zoomIn')" @click="zoom(true)"><Plus :size="18" /></button>
      </div>
      <span v-if="(readonly || (pullEnabled && !expanded)) && (failed || busy)" class="absolute top-1/2">
        {{ busy ? t('common.loading') : t('feedback.failed') }}
      </span>
      <button
        v-else-if="failed || busy"
        :disabled="busy"
        class="absolute top-1/2 bg-card text-sm px-4 py-2 rounded-full"
        @click="refresh"
      >
        {{ busy ? t('common.loading') : t('feedback.failed') + ' · ' + t('common.refresh') }}
      </button>
    </div>
  </Teleport>
</template>
<style scoped>
.facade {
  background: linear-gradient(#abcae3, #edf3f6 68%, #d6d4ce);
}

.facade[data-light='1'] {
  background: linear-gradient(#bbccd9, #f5efe5 68%, #d8d4cf);
}
.facade[data-light='2'] {
  background: linear-gradient(#73a6d6, #d6eaff 68%, #afbfcf);
}
.facade-dialog[open] {
  position: fixed;
  inset: 0;
  margin: 0;
  padding: 0;
  border: 0;
  width: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  overflow: hidden;
}
:global(body:has(dialog.facade-dialog[open])) {
  overflow: hidden;
}
.facade {
  container-type: inline-size;
  --top: 14px;
  --bottom: 14px;
}
.expanded {
  height: 100%;
  --top: calc(14px + env(safe-area-inset-top));
  --bottom: calc(14px + env(safe-area-inset-bottom));
}
.plate {
  background: rgb(252 252 246/0.87);
  backdrop-filter: blur(16px);
  color: #153f36;
  box-shadow: 0 2px 12px #163d3517;
  border-radius: 999px;
}
.toolbar {
  position: absolute;
  top: var(--top);
  inset-inline: 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: none;
  z-index: 10;
}
.drag {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 10px;
  margin-right: auto;
  max-width: calc(50% - 150px);
  white-space: nowrap;
  overflow: hidden;
}
.action {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  pointer-events: auto;
}
.action:hover,
.views button[aria-pressed='false']:hover {
  background: #e0eee7;
}
.action:active {
  transform: scale(0.94);
}
.views {
  top: var(--top);
  max-width: calc(100% - 20px);
}
.views button {
  white-space: nowrap;
}
.zoom {
  bottom: var(--bottom);
  right: 14px;
}
@container (max-width: 680px) {
  .views {
    top: calc(var(--top) + 50px);
  }
  .drag {
    max-width: calc(100% - 104px);
  }
  .views button {
    padding-inline: 9px;
  }
  .action {
    width: 44px;
    height: 44px;
  }
}
@container (min-width: 460px) and (max-width: 680px) {
  .toolbar {
    justify-content: flex-end;
  }
  .drag {
    display: none;
  }
  .views {
    top: var(--top);
    left: 14px;
  }
}
@media (max-width: 767px) {
  .facade:not(.expanded) {
    --top: calc(var(--toolbar-height, 54px) + 18px + env(safe-area-inset-top));
    --bottom: calc(76px + env(safe-area-inset-bottom));
  }
}
</style>

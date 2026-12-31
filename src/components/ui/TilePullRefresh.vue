<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { ArrowDown } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { RefreshContext } from '@/composables/usePageRefresh'
import TileRefreshMark from './TileRefreshMark.vue'

const props = defineProps<{
  target?: HTMLElement
  context: RefreshContext
  busy: boolean
  refresh: () => Promise<boolean>
}>()
const { t } = useI18n()
const threshold = 104
const disarmBelow = 96
const restHeight = 86
const tray = ref<HTMLElement>()
const startHeight = ref(0)
const distance = ref(0)
const armed = ref(false)
const result = ref<'refreshing' | 'done' | 'failed'>()
const progress = computed(() => Math.min(1, distance.value / threshold))
const state = computed(() => result.value ?? (armed.value ? 'release' : 'pull'))
const slow = ref(false)
watch([result, () => props.context], ([phase, context], _, onCleanup) => {
  if (phase !== 'refreshing' || context !== 'desk') return
  const timer = setTimeout(() => {
    slow.value = true
  }, 2500)
  onCleanup(() => {
    clearTimeout(timer)
    slow.value = false
  })
})
// Measure the translated captions together, without duplicating live-region text.
const captions = computed(() => {
  const labels = ['pull', 'release', 'refreshing', 'done', 'failed'].map((key) =>
    t(props.context + '.pullRefresh.' + key),
  )
  if (props.context === 'desk') labels.push(t('desk.refreshSlow'))
  return labels.join('\n')
})
const height = computed(() => {
  if (result.value) return restHeight
  if (!distance.value) return 0
  // The first touchmove may already span several pixels. Ease in, then track linearly through both thresholds.
  const travel = progress.value * (1 - Math.max(0, 1 - distance.value / disarmBelow) ** 3)
  const extra = Math.min(24, Math.max(0, distance.value - threshold) * 0.2)
  return startHeight.value + travel * (restHeight - startHeight.value) + extra
})
let origin: { x: number; y: number; element: Element } | undefined
let disposed = false
const { start: dismiss } = useTimeoutFn(
  () => {
    result.value = undefined
  },
  () => (result.value === 'failed' ? 1200 : 380),
  { immediate: false },
)

function cancel() {
  props.target?.removeEventListener('touchmove', move)
  origin = undefined
  distance.value = 0
  armed.value = false
}

function canPull(element: Element) {
  if (props.busy || window.scrollY > 0 || !props.target?.contains(element)) return false
  if (
    element.closest(
      '[data-no-pull], input, textarea, select, [contenteditable], canvas, dialog, [aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"], [role="slider"]',
    )
  )
    return false
  // Teleported panels may cover only part of the page. Keep the background still.
  if (
    document.querySelector(
      'dialog[open], [aria-modal="true"]:not([hidden]), :is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])[data-state="open"]',
    )
  )
    return false
  // Accounts, posted orders and chat scroll inside the layout.
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.scrollTop > 0) return false
    if (node === props.target) break
  }
  return true
}

function begin(event: TouchEvent) {
  cancel()
  if (result.value || event.touches.length !== 1 || event.defaultPrevented) return
  if (!(event.target instanceof Element) || !canPull(event.target)) return
  const touch = event.touches[0]!
  origin = { x: touch.clientX, y: touch.clientY, element: event.target }
  // Only a possible pull at the top needs a blocking listener.
  props.target?.addEventListener('touchmove', move, { passive: false })
}

function move(event: TouchEvent) {
  if (!origin) return
  if (event.touches.length !== 1 || !event.cancelable || event.defaultPrevented) return cancel()
  const touch = event.touches[0]!
  const dy = touch.clientY - origin.y
  // Decide on the first move. Never take over a scroll that started lower on the page.
  if (!distance.value && (dy <= Math.abs(touch.clientX - origin.x) || !canPull(origin.element))) return cancel()
  event.preventDefault()
  // A second drag can interrupt retraction. Continue from the visible height,
  // while still requiring the full gesture to start a new read.
  if (!distance.value) startHeight.value = tray.value?.getBoundingClientRect().height ?? 0
  distance.value = Math.max(0, dy)
  // Small reversals at the threshold should not restart the mark's settle animation.
  armed.value = dy >= (armed.value ? disarmBelow : threshold)
}

async function release(event: TouchEvent) {
  if (!origin) return
  const ready = state.value === 'release' && !event.touches.length && canPull(origin.element)
  cancel()
  if (!ready) return
  if (event.cancelable) event.preventDefault()
  result.value = 'refreshing'
  // Start the read immediately and keep the feedback visible even for a fast response.
  const [success] = await Promise.all([
    props.refresh().catch(() => false),
    new Promise((resolve) => setTimeout(resolve, 480)),
  ])
  if (disposed || !props.target?.isConnected) return
  result.value = success ? 'done' : 'failed'
  dismiss()
}

const target = () => props.target
useEventListener(target, 'touchstart', begin, { passive: true })
onScopeDispose(() => {
  disposed = true
  cancel()
})
useEventListener(target, 'touchend', release, { passive: false })
useEventListener(target, 'touchcancel', cancel)
</script>

<template>
  <div
    ref="tray"
    class="tile-pull shrink-0"
    :class="{ dragging: distance > 0 }"
    :style="{ height: height + 'px' }"
    :data-state="height ? state : 'idle'"
    aria-live="polite"
    aria-atomic="true"
  >
    <Transition name="retract">
      <div v-if="height" class="pull-stage" :style="{ opacity: result ? 1 : Math.min(progress * 2, 1) }">
        <TileRefreshMark :state="state" :progress="result || armed ? 1 : progress" />
        <span
          class="pull-caption text-sm leading-tight font-semibold"
          :data-captions="captions"
          :class="state === 'failed' ? 'text-destructive' : 'text-primary'"
        >
          <ArrowDown
            aria-hidden="true"
            class="size-4 motion-safe:transition-transform"
            :class="{ 'rotate-180': state === 'release', invisible: result }"
          />
          <span>{{ slow ? t('desk.refreshSlow') : t(context + '.pullRefresh.' + state) }}</span>
        </span>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.tile-pull {
  position: relative;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
}
.pull-stage {
  position: absolute;
  inset: auto 0 0;
  height: 100%;
  max-height: 86px;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 0.75rem;
  padding-inline: 0.75rem;
  overflow-wrap: anywhere;
  background: radial-gradient(ellipse closest-side, var(--season-wash), transparent);
}
.pull-caption {
  display: grid;
  min-width: 0;
  min-height: 2.5em;
  align-items: center;
  grid-template-columns: 1rem minmax(0, auto);
  column-gap: 0.375rem;
}
.pull-caption > span,
.pull-caption::before {
  grid-area: 1 / 2;
}
/* Reserve the widest translation and the arrow slot, even when the visible message wraps. */
.pull-caption::before {
  content: attr(data-captions);
  white-space: pre;
  height: 0;
  overflow: hidden;
  visibility: hidden;
}
@media (prefers-reduced-motion: no-preference) {
  .tile-pull {
    --retract-easing: cubic-bezier(0.4, 0, 0.25, 1);
  }
  .retract-leave-active {
    /* Vue applies the leave target after the height transition has already started. */
    transition: opacity 220ms var(--retract-easing);
  }
  .pull-stage.retract-leave-to {
    opacity: 0 !important;
  }
  .tile-pull:not(.dragging) {
    transition: height 260ms var(--retract-easing);
  }
}
</style>

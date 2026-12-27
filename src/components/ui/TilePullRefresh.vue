<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { ArrowDown, Check, CircleAlert } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { RefreshContext } from '@/composables/usePageRefresh'
import TileJuggler from './TileJuggler.vue'

const props = defineProps<{
  target?: HTMLElement
  context: RefreshContext
  busy: boolean
  refresh: () => Promise<boolean>
}>()
const { t } = useI18n()
const threshold = 104
const restHeight = 86
const distance = ref(0)
const result = ref<'refreshing' | 'done' | 'failed'>()
const progress = computed(() => Math.min(1, distance.value / threshold))
const state = computed(() => result.value ?? (progress.value === 1 ? 'release' : 'pull'))
const height = computed(() =>
  result.value ? restHeight : progress.value * restHeight + Math.min(24, Math.max(0, distance.value - threshold) * 0.2),
)
let origin: { x: number; y: number; element: Element } | undefined
let disposed = false
const { start: dismiss } = useTimeoutFn(
  () => {
    result.value = undefined
  },
  720,
  { immediate: false },
)

function cancel() {
  props.target?.removeEventListener('touchmove', move)
  origin = undefined
  distance.value = 0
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
  distance.value = Math.max(0, dy)
}

async function release(event: TouchEvent) {
  if (!origin) return
  const ready = state.value === 'release' && !event.touches.length && canPull(origin.element)
  cancel()
  if (!ready) return
  if (event.cancelable) event.preventDefault()
  result.value = 'refreshing'
  // Start the read immediately. Keep a fast response visible for one short toss.
  const [success] = await Promise.all([
    props.refresh().catch(() => false),
    new Promise((resolve) => setTimeout(resolve, 650)),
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
    class="tile-pull shrink-0"
    :class="{ dragging: distance > 0 }"
    :style="{ height: height + 'px' }"
    :data-state="height ? state : 'idle'"
    aria-live="polite"
    aria-atomic="true"
  >
    <Transition name="retract">
      <div v-if="height" class="pull-stage" :style="{ opacity: result ? 1 : Math.min(progress * 2, 1) }">
        <TileJuggler :state="state" :progress="result ? 1 : progress" />
        <span
          class="inline-flex min-w-28 items-center justify-center gap-1.5 text-sm font-semibold [&>svg]:shrink-0"
          :class="state === 'failed' ? 'text-destructive' : 'text-primary'"
        >
          <Check v-if="state === 'done'" aria-hidden="true" class="size-4" />
          <CircleAlert v-else-if="state === 'failed'" aria-hidden="true" class="size-4" />
          <ArrowDown
            v-else-if="!result"
            aria-hidden="true"
            class="size-4 motion-safe:transition-transform"
            :class="{ 'rotate-180': state === 'release' }"
          />
          {{ t(context + '.pullRefresh.' + state) }}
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
  gap: 0.5rem;
  background: radial-gradient(ellipse closest-side, hsl(var(--primary) / 0.07), transparent);
}
@media (prefers-reduced-motion: no-preference) {
  .retract-leave-active {
    transition: opacity 150ms ease-out;
  }
  .pull-stage.retract-leave-to {
    opacity: 0 !important;
  }
  .tile-pull:not(.dragging) {
    transition: height 230ms cubic-bezier(0.22, 0.8, 0.22, 1);
  }
}
</style>

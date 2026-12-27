<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { ArrowDown, Check, CircleAlert } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import TileJuggler from './TileJuggler.vue'

const props = defineProps<{
  target?: HTMLElement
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
let origin: { x: number; y: number } | undefined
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

function begin(event: TouchEvent) {
  cancel()
  if (result.value || window.scrollY > 0 || event.touches.length !== 1 || event.defaultPrevented) return
  if (
    !(event.target instanceof Element) ||
    event.target.closest('.sample-rail, .cart-dock, input, textarea, select, [contenteditable], [role="dialog"]')
  )
    return
  const touch = event.touches[0]!
  origin = { x: touch.clientX, y: touch.clientY }
  // Only a possible pull at the top needs a blocking listener.
  props.target?.addEventListener('touchmove', move, { passive: false })
}

function move(event: TouchEvent) {
  if (!origin) return
  if (event.touches.length !== 1 || !event.cancelable || event.defaultPrevented) return cancel()
  const touch = event.touches[0]!
  const dy = touch.clientY - origin.y
  // Decide on the first move. Never take over a scroll that started lower on the page.
  if (!distance.value && (dy <= Math.abs(touch.clientX - origin.x) || window.scrollY > 0)) return cancel()
  event.preventDefault()
  distance.value = Math.max(0, dy)
}

async function release(event: TouchEvent) {
  if (!origin) return
  const ready = state.value === 'release' && !event.touches.length
  cancel()
  if (!ready) return
  if (event.cancelable) event.preventDefault()
  result.value = 'refreshing'
  // Start the read immediately. Keep a fast response visible for one short toss.
  const [success] = await Promise.all([
    props.refresh().catch(() => false),
    new Promise((resolve) => setTimeout(resolve, 650)),
  ])
  if (!props.target?.isConnected) return
  result.value = success ? 'done' : 'failed'
  dismiss()
}

const target = () => props.target
useEventListener(target, 'touchstart', begin, { passive: true })
onScopeDispose(cancel)
useEventListener(target, 'touchend', release, { passive: false })
useEventListener(target, 'touchcancel', cancel)
</script>

<template>
  <div
    class="catalog-pull !mt-0"
    :class="{ dragging: distance > 0 }"
    :style="{ height: height + 'px' }"
    :data-state="height ? state : 'idle'"
    role="status"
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
          {{ t('catalogUi.pullRefresh.' + state) }}
        </span>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.catalog-pull {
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
  .catalog-pull:not(.dragging) {
    transition: height 230ms cubic-bezier(0.22, 0.8, 0.22, 1);
  }
}
</style>

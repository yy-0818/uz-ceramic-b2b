<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDocumentVisibility, useElementBounding, useEventListener, useMediaQuery } from '@vueuse/core'

// Keep even the translucent fields clear when the panel resizes or scrolls.
const props = defineProps<{ panel: HTMLElement | undefined }>()
const layer = ref<HTMLElement>()
const panel = useElementBounding(() => props.panel, { updateTiming: 'next-frame' })
const origin = useElementBounding(layer, { updateTiming: 'next-frame' })
useEventListener(window.visualViewport, ['resize', 'scroll'], () => {
  panel.update()
  origin.update()
})
const clipPath = computed(() => {
  const x = panel.left.value - origin.left.value + 'px'
  const y = panel.top.value - origin.top.value + 'px'
  const r = panel.right.value - origin.left.value + 'px'
  const b = panel.bottom.value - origin.top.value + 'px'
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x} ${y}, ${x} ${b}, ${r} ${b}, ${r} ${y}, ${x} ${y})`
})

const mobile = useMediaQuery('(max-width: 900px)')
const visibility = useDocumentVisibility()
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
// Stable, staggered positions keep the same snow field between auth screens.
const flakes = Array.from({ length: 48 }, (_, i) => {
  const depth = ((i * 17 + 5) % 23) / 23
  const progress = ((i * 29 + 9) % 101) / 101
  const size = i % 9 === 0 ? 11 + depth * 8 : 1.5 + depth * 3
  const seconds = 32 - depth * 14
  return {
    left: `${(i * 37 + 31) % 101}%`,
    width: `${size}px`,
    opacity: 0.24 + depth * 0.42,
    '--drift': `${(depth - 0.5) * 54}px`,
    '--rest': `${progress * 90 + 10}%`,
    animationDuration: `${seconds}s`,
    animationDelay: `-${progress * seconds}s`,
  }
})
</script>

<template>
  <div
    ref="layer"
    class="snowfall"
    :style="{ clipPath }"
    :class="{ still: saveData || visibility !== 'visible' }"
    aria-hidden="true"
  >
    <i v-for="i in mobile ? 20 : flakes.length" :key="i" :style="flakes[i - 1]" />
  </div>
</template>

<style scoped>
.snowfall {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  overflow: hidden;
  mask-image: linear-gradient(transparent 4rem, #000 9rem);
}
i {
  position: absolute;
  top: -24px;
  aspect-ratio: 1;
  background: radial-gradient(circle, #fff 22%, #defffdb8 45%, transparent 72%);
  border-radius: 50%;
  animation: fall linear infinite;
}
i:nth-child(9n + 1) {
  background: url('@/assets/season/snowflake.svg') center / contain no-repeat;
}
@keyframes fall {
  45% {
    transform: translate(var(--drift), calc(45vh + 21px)) rotate(105deg);
  }
  100% {
    transform: translate(0, calc(100vh + 48px)) rotate(235deg);
  }
}
.still i {
  animation-play-state: paused;
}
@media (prefers-reduced-motion: reduce) {
  i {
    top: var(--rest);
    animation-name: none;
    animation-play-state: paused;
  }
}
@media (forced-colors: active) {
  .snowfall {
    display: none;
  }
}
</style>

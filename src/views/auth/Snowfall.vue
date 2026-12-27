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
// Stagger the fall from first paint. Larger flakes move faster than the distant powder.
const flakes = Array.from({ length: 120 }, (_, i) => {
  const depth = Math.random()
  const crystal = i % 8 === 0
  const size = crystal ? 10 + depth * 11 : 1.6 + depth * 4
  const seconds = 23 - depth * 12
  return {
    left: `${Math.random() * 104 - 2}%`,
    width: `${size}px`,
    opacity: 0.28 + depth * 0.6,
    '--drift': `${(Math.random() - 0.5) * 95}px`,
    animationDuration: `${seconds}s`,
    animationDelay: `-${Math.random() * seconds}s`,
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
    <i v-for="i in mobile ? 48 : flakes.length" :key="i" :style="flakes[i - 1]" />
  </div>
</template>

<style scoped>
.snowfall {
  position: fixed;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
i {
  position: absolute;
  top: -24px;
  aspect-ratio: 1;
  background: #f5ffff;
  border-radius: 50%;
  box-shadow: 0 0 5px #ddffffab;
  animation: fall linear infinite;
}
i:nth-child(8n + 1) {
  background: url('@/assets/season/snowflake.svg') center / contain no-repeat;
  box-shadow: none;
}
i:nth-child(5n) {
  filter: blur(1.2px);
}
@keyframes fall {
  0% {
    transform: translate(0, 0) rotate(0deg);
  }
  25% {
    transform: translate(var(--drift), calc(25vh + 12px)) rotate(55deg);
  }
  50% {
    transform: translate(-8px, calc(50vh + 24px)) rotate(120deg);
  }
  75% {
    transform: translate(var(--drift), calc(75vh + 36px)) rotate(180deg);
  }
  100% {
    transform: translate(8px, calc(100vh + 48px)) rotate(255deg);
  }
}
.still i {
  animation-play-state: paused;
}
@media (prefers-reduced-motion: reduce) {
  i {
    animation-play-state: paused;
  }
}
@media (forced-colors: active) {
  .snowfall {
    display: none;
  }
}
</style>

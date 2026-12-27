<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { usePreferredReducedMotion, useRafFn } from '@vueuse/core'

const props = defineProps<{
  progress: number
  state: 'pull' | 'release' | 'refreshing' | 'done' | 'failed'
}>()
const id = useId()
const reduced = usePreferredReducedMotion()
const phase = ref(0)
const { pause, resume } = useRafFn(
  ({ delta }) => {
    phase.value = (phase.value + Math.min(delta, 50) / 1480) % 1
  },
  { immediate: false },
)
watch(
  () => props.state === 'refreshing' && reduced.value !== 'reduce',
  (running) => {
    if (running) resume()
    else pause()
  },
  { immediate: true },
)

const finished = computed(() => props.state === 'done' || props.state === 'failed')
const lift = computed(() => (reduced.value === 'reduce' ? 1 : props.progress))
const beat = computed(() => (finished.value ? 0 : Math.sin(6 * Math.PI * phase.value)))
const glazes = ['#e5a450', '#44bfa6', '#f1e3cc']
// Each tile travels in a high arc from palm to palm, then passes back below the face.
function toss(i: number) {
  const cycle = (phase.value + i / 3) % 1
  const high = cycle < 0.78
  const t = high ? cycle / 0.78 : (cycle - 0.78) / 0.22
  const x = high ? 18 + 92 * t : 110 - 92 * t
  const y = 61 + 4 * t * (1 - t) * (high ? -42 - 7 * lift.value : 13)
  return `translate(${x} ${y}) rotate(${-14 + 180 * t})`
}
</script>

<template>
  <svg viewBox="0 0 128 96" class="h-full w-28 shrink-0" aria-hidden="true">
    <defs>
      <linearGradient :id="id" x2="0.2" y2="1">
        <stop stop-color="#33b89a" />
        <stop offset="1" stop-color="#05644f" />
      </linearGradient>
    </defs>
    <ellipse cx="64" cy="90" rx="33" ry="3.5" fill="#164d43" opacity=".13" />
    <path
      v-if="!finished"
      d="M18 61Q64 -37 110 61"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-dasharray="1 5"
      class="text-primary"
      :opacity="lift * 0.32"
    />
    <g :transform="`translate(0 ${2 * beat})`">
      <path
        d="M50 81l-4 5h8m24-5 4 5h-8"
        stroke="#075d50"
        stroke-width="7"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <path
        d="M41 44q-7-6-4-16 10 2 15 12m35 4q7-6 4-16-10 2-15 12"
        fill="#efbd72"
        stroke="#a96931"
        stroke-width="1.5"
      />
      <path
        :d="`M40 68Q28 79 18 ${69 - 4 * beat}M88 68Q100 79 110 ${69 + 4 * beat}`"
        fill="none"
        stroke="#087662"
        stroke-width="8"
        stroke-linecap="round"
      />
      <rect x="36" y="34" width="56" height="50" rx="17" :fill="`url(#${id})`" stroke="#075e50" stroke-width="2" />
      <path
        d="M42 49q2-10 13-10h16"
        stroke="#b2f6da"
        stroke-width="3"
        stroke-linecap="round"
        opacity=".6"
        fill="none"
      />
      <g v-if="state === 'done'" stroke="white" stroke-width="4" stroke-linecap="round" fill="none">
        <path d="M46 54q5-9 11 0m14 0q6-9 11 0" />
      </g>
      <g v-else v-for="x in [52, 76]" :key="x">
        <ellipse :cx="x" cy="52" rx="8" ry="9" fill="#fffdf2" />
        <g :transform="`translate(${x + beat * 1.8} ${state === 'failed' ? 54 : 52 - lift * 2})`">
          <circle r="4.8" fill="#07362e" />
          <circle cx="1.5" cy="-1.7" r="1.5" fill="white" />
        </g>
      </g>
      <path d="M44 62h4m32 0h4" stroke="#ffbf9a" stroke-width="3.5" stroke-linecap="round" />
      <path
        :d="state === 'failed' ? 'M59 65q5-6 10 0' : 'M57 61q7 10 14 0'"
        stroke="#023d36"
        stroke-width="2.7"
        stroke-linecap="round"
        fill="none"
      />
      <g fill="#ccf1db">
        <rect x="59" y="70" width="4.5" height="4.5" rx="1" />
        <rect x="65" y="70" width="4.5" height="4.5" rx="1" />
        <rect x="59" y="76" width="4.5" height="4.5" rx="1" />
        <rect x="65" y="76" width="4.5" height="4.5" rx="1" fill="#f5cd8f" />
      </g>
    </g>
    <g v-if="!finished">
      <g v-for="(color, i) in glazes" :key="color" :transform="toss(i)">
        <rect x="-8" y="-6" width="16" height="16" rx="3.5" fill="#275c54" />
        <rect x="-8" y="-8" width="16" height="16" rx="3.5" :fill="color" stroke="#275c54" stroke-width="1.2" />
        <path d="M-6 1l5-3 2-4m-5 12 3-3 3-1 4-4" stroke="white" stroke-width="1.6" opacity=".75" fill="none" />
      </g>
    </g>
    <g v-else-if="state === 'done'" class="sparkles">
      <path
        d="M64 4l3 10 9 3-9 3-3 10-3-10-9-3 9-3zM17 31l2 6 6 2-6 2-2 6-2-6-6-2 6-2zm93 0 2 6 6 2-6 2-2 6-2-6-6-2 6-2z"
        fill="#e7a344"
      />
    </g>
  </svg>
</template>
<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .sparkles {
    transform-origin: 50% 35%;
    animation: sparkle 420ms ease-out;
  }
  @keyframes sparkle {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
    60% {
      transform: scale(1.1);
    }
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { Check, CircleAlert } from 'lucide-vue-next'
import { brandIcon } from '@/composables/useSeason'

const props = defineProps<{
  progress: number
  state: 'pull' | 'release' | 'refreshing' | 'done' | 'failed'
}>()
const finished = computed(() => props.state === 'done' || props.state === 'failed')
</script>

<template>
  <span data-refresh-mark class="seal" :class="state" :data-progress="Math.round(progress * 100)" aria-hidden="true">
    <svg v-if="state === 'pull' || state === 'release'" class="outline-track" viewBox="0 0 60 60" fill="none">
      <rect x="4" y="4" width="52" height="52" rx="16" stroke="currentColor" opacity=".13" />
      <rect
        x="4"
        y="4"
        width="52"
        height="52"
        rx="16"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        pathLength="100"
        stroke-dasharray="100"
        :stroke-dashoffset="100 * (1 - progress)"
      />
    </svg>
    <img class="stamp" :src="brandIcon" alt="" width="40" height="40" />
    <!-- Keep the four tiles mounted while they settle under the result. -->
    <span class="mosaic" :style="{ '--art': 'url(' + brandIcon + ')', '--spread': 1 - progress }">
      <span v-for="n in 4" :key="n" class="tile" />
      <svg class="spark" viewBox="0 0 24 24" fill="#ffca69">
        <path d="M12 0Q13 11 24 12Q13 13 12 24Q11 13 0 12Q11 11 12 0Z" />
      </svg>
    </span>
    <span v-if="finished" class="result">
      <Check v-if="state === 'done'" :stroke-width="3" :size="25" />
      <CircleAlert v-else :stroke-width="2.5" :size="25" />
    </span>
    <svg v-if="state === 'release' || state === 'done'" viewBox="0 0 68 56" class="glints" fill="currentColor">
      <path d="M8 3Q9 10 15 11Q9 12 8 19Q7 12 1 11Q7 10 8 3ZM61 34Q62 40 67 41Q62 42 61 48Q60 42 55 41Q60 40 61 34Z" />
    </svg>
  </span>
</template>

<style scoped>
.seal {
  display: flex;
  position: relative;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 60px;
  height: min(100%, 60px);
  color: hsl(var(--primary));
}
.outline-track,
.glints {
  position: absolute;
  height: 100%;
  width: 100%;
  overflow: visible;
}
.glints {
  color: var(--season-highlight);
  width: 120%;
}
.stamp,
.mosaic,
.result {
  height: 66.6667%;
  width: auto;
  aspect-ratio: 1;
  border-radius: 25%;
}
.stamp,
.result {
  box-shadow: 0 2px 5px #001c1826;
}
.mosaic {
  display: none;
  perspective: 110px;
}
.spark {
  position: absolute;
  inset: 38%;
  width: 24%;
  opacity: calc(1 - var(--spread) * 3);
}
.result {
  position: absolute;
  display: grid;
  place-items: center;
  color: hsl(var(--primary-foreground));
  background: hsl(var(--primary));
}
.done .stamp,
.failed .stamp {
  display: none;
}
.failed .result {
  color: hsl(var(--destructive-foreground));
  background: hsl(var(--destructive));
}

@media (prefers-reduced-motion: no-preference) {
  .pull .stamp,
  .refreshing .stamp {
    display: none;
  }
  .seal:not(.release) .mosaic {
    display: grid;
    grid-template: 1fr 1fr / 1fr 1fr;
  }
  .done .mosaic,
  .failed .mosaic {
    opacity: 0;
    transition: opacity 120ms ease-out;
  }
  .tile {
    --x: -1;
    --y: -1;
    --beat: 0ms;
    background: var(--art) left top / 200% 200% no-repeat;
    border-radius: 50% 14% 36% 14%;
    box-shadow: 0 1px 1px #003f372e;
  }
  .tile:nth-child(2) {
    --x: 1;
    --beat: 75ms;
    background-position: right top;
    border-radius: 14% 50% 14% 36%;
  }
  .tile:nth-child(3) {
    --y: 1;
    --beat: 225ms;
    background-position: left bottom;
    border-radius: 14% 36% 14% 50%;
  }
  .tile:nth-child(4) {
    --x: 1;
    --y: 1;
    --beat: 150ms;
    background-position: right bottom;
    border-radius: 36% 14% 50% 14%;
  }
  /* The four corners follow the finger in both directions without a timed transition. */
  .pull .tile {
    transform: translate(calc(var(--spread) * var(--x) * 27%), calc(var(--spread) * var(--y) * 27%))
      rotate(calc(var(--spread) * -75deg)) scale(calc(1 - var(--spread) * 0.54));
  }
  .refreshing .tile {
    /* Each corner is back in place before the 480ms fast-response handoff. */
    animation: ripple 640ms var(--beat) ease-in-out infinite;
    box-shadow:
      0 2px 3px #002d2938,
      inset 0 1px 2px #ffffff6e;
  }
  .refreshing .spark {
    animation: polish 640ms ease-in-out infinite;
  }
  .release .stamp,
  .glints {
    animation: settle 260ms cubic-bezier(0.22, 1.35, 0.4, 1);
  }
  .result {
    animation: confirm 200ms ease-out;
  }
  .done .result :deep(path) {
    stroke-dasharray: 26;
    animation: sign 300ms ease-out;
  }
}
@keyframes ripple {
  0%,
  38%,
  100% {
    transform: none;
  }
  17% {
    transform: translate3d(calc(var(--x) * 21%), calc(var(--y) * 21%), 9px)
      rotate3d(var(--y), calc(-1 * var(--x)), 0, -56deg);
  }
  31% {
    transform: translate3d(0, 0, 2px) rotate3d(var(--y), calc(-1 * var(--x)), 0, 10deg);
  }
}
@keyframes polish {
  45% {
    transform: rotate(45deg) scale(0.55);
  }
  80% {
    transform: rotate(90deg) scale(1.25);
  }
  to {
    transform: rotate(90deg);
  }
}
@keyframes settle {
  from {
    opacity: 0.6;
    transform: scale(0.8);
  }
}
@keyframes confirm {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}
@keyframes sign {
  from {
    stroke-dashoffset: 26;
  }
}
</style>

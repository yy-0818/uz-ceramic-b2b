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
    <svg class="orbit" viewBox="0 0 56 56" fill="none" stroke-width="2.75" stroke-linecap="round">
      <circle cx="28" cy="28" r="25" stroke="currentColor" opacity=".13" />
      <circle
        class="arc"
        cx="28"
        cy="28"
        r="25"
        transform="rotate(-90 28 28)"
        pathLength="100"
        stroke="currentColor"
        :stroke-dasharray="state === 'refreshing' ? '30 20' : '100'"
        :stroke-dashoffset="100 * (1 - progress)"
      />
    </svg>
    <span v-if="finished" class="result">
      <Check v-if="state === 'done'" :stroke-width="3" class="size-6" />
      <CircleAlert v-else :stroke-width="2.5" class="size-6" />
    </span>
    <img v-else :src="brandIcon" alt="" width="33" height="33" :style="{ '--lift': 0.72 + progress * 0.28 }" />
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
  width: 54px;
  height: min(100%, 54px);
  color: hsl(var(--primary));
}
.orbit,
.glints {
  position: absolute;
  height: 100%;
  overflow: visible;
}
.orbit {
  width: 100%;
}
.glints {
  color: var(--season-highlight);
  width: 120%;
}
.seal img {
  height: 60%;
  max-height: 33px;
  width: auto;
  aspect-ratio: 1;
  border-radius: 25%;
  box-shadow: 0 2px 5px #001c1821;
}
.result {
  display: grid;
  place-items: center;
  height: 65%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: hsl(var(--primary) / 0.12);
}
.failed {
  color: hsl(var(--destructive));
}
.failed .result {
  background: hsl(var(--destructive) / 0.1);
}
.refreshing .arc {
  stroke: color-mix(in srgb, var(--season-accent) 68%, currentColor);
}
@media (prefers-reduced-motion: no-preference) {
  .pull img {
    transform: scale(var(--lift));
  }
  .refreshing .orbit {
    animation: orbit 1.05s linear infinite;
  }
  .release img,
  .result,
  .glints {
    animation: settle 320ms cubic-bezier(0.22, 1.45, 0.4, 1);
  }
}
@keyframes orbit {
  to {
    transform: rotate(360deg);
  }
}
@keyframes settle {
  from {
    opacity: 0.6;
    transform: scale(0.72);
  }
}
</style>

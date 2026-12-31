<script setup lang="ts">
import { season } from '@/composables/useSeason'
import bauble from '@/assets/season/new-year.svg'
import lantern from '@/assets/season/spring-festival.svg'
import tulip from '@/assets/season/navruz.svg'
</script>

<template>
  <div class="trim" :class="season" aria-hidden="true">
    <div v-for="end in ['left', 'right']" :key="end" :class="end">
      <img :src="season === 'new-year' ? bauble : season === 'spring-festival' ? lantern : tulip" alt="" />
      <i />
    </div>
  </div>
</template>

<style scoped>
.trim {
  pointer-events: none;
  position: absolute;
  inset: auto 0 -1px;
  height: 1px;
  color: var(--gilt);
  background: linear-gradient(90deg, #eed3a175, #ffdd9473 12%, #ffda861c 38%, #ffda861c 62%, #ffdd9473 88%, #eed3a175);
  font-size: clamp(23px, min(3.2vw, 4.8vh), 42px);
}
.trim::before,
.trim::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.32em;
  aspect-ratio: 1;
  transform: translate(-50%, -50%) rotate(45deg);
  background: #0a453b;
  border: 1px solid currentColor;
}
.trim::after {
  width: 0.13em;
  background: currentColor;
  box-shadow: 0 0 9px #ffe5b264;
}
.left,
.right {
  position: absolute;
  top: 0;
  width: 1.85em;
  height: 1.92em;
  background:
    linear-gradient(#f2d994, #ca9a4d) 27% top / 1px 0.79em no-repeat,
    linear-gradient(#e1b965, #ffe9b6) 88% top / 1px 0.51em no-repeat;
}
.left {
  left: 1.4%;
}
.right {
  right: 1.4%;
  transform: scaleX(-1);
}
img,
i {
  position: absolute;
}
img {
  width: 1em;
  top: 0.74em;
  left: 0;
  filter: drop-shadow(0 3px 3px #00221866);
  transform-origin: 50% 0;
}
i {
  top: 0.54em;
  right: 0.06em;
  width: 0.35em;
  aspect-ratio: 1;
  transform: rotate(45deg);
  border: 1px solid #efd498;
  box-shadow: inset 0 0 0 0.06em #074238;
  background: linear-gradient(90deg, #ffebae, #ca9a4d);
}
.spring-festival img {
  width: 1.1em;
  left: -0.05em;
}
.navruz :is(.left, .right) {
  background: none;
}
.navruz img {
  transform: rotate(-15deg);
  top: 0.21em;
}
.navruz i {
  top: 0.16em;
  right: 0.34em;
  width: 0.68em;
  background: url('@/assets/season/navruz.svg') center / contain no-repeat;
  border: 0;
  box-shadow: none;
  transform: rotate(20deg);
}
@media (prefers-reduced-motion: no-preference) and (hover: hover) {
  .trim:not(.navruz) img {
    animation: settle 2.4s ease-in-out;
  }
  .trim:not(.navruz) .right img {
    animation-delay: 120ms;
  }
  @keyframes settle {
    0% {
      transform: rotate(-9deg);
    }
    32% {
      transform: rotate(6deg);
    }
    66% {
      transform: rotate(-3deg);
    }
  }
}
@media (max-width: 900px) {
  .trim {
    font-size: clamp(18px, 6.2vw, 28px);
  }
}
@media (max-height: 680px) {
  .trim {
    font-size: 18px;
  }
}
@media (forced-colors: active) {
  .trim {
    display: none;
  }
}
</style>

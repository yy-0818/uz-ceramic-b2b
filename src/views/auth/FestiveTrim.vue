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
  background: linear-gradient(90deg, #f7d989b0, #ffde930e 50%, #f7d989b0);
  font-size: clamp(22px, min(3vw, 4.6vh), 42px);
}
.trim::before {
  content: '';
  position: absolute;
  inset: -5px 0;
  background: radial-gradient(circle, #fffeea 1px, #ffcf68 1.6px, #ffb43655 2.5px, transparent 6px) center / 64px 100%;
  filter: drop-shadow(0 0 5px #ffba45ad);
}
.left,
.right {
  position: absolute;
  top: 0;
  width: 2.25em;
  height: 2em;
  background:
    linear-gradient(#eddba9, #c19453) 22% top / 1px 1em no-repeat,
    linear-gradient(#eddba9, #c19453) 83% top / 1px 0.55em no-repeat;
}
.left {
  left: 1.2%;
}
.right {
  right: 1.2%;
  transform: scaleX(-1);
}
img,
i {
  position: absolute;
  filter: drop-shadow(0 4px 4px #00201755);
}
img {
  width: 1em;
  top: 0.94em;
  left: 0;
}
i {
  top: 0.48em;
  right: 0.05em;
  width: 0.64em;
  height: 0.68em;
  background: linear-gradient(120deg, #e5ab41 20%, #fff8c5 44%, #ffdf8b 50%, #c68429 51%, #ffde78 80%);
  clip-path: polygon(50% 0%, 64% 33%, 100% 38%, 74% 64%, 81% 100%, 50% 83%, 19% 100%, 26% 64%, 0% 38%, 36% 33%);
}
.navruz :is(.left, .right) {
  background: none;
}
.navruz img {
  transform: rotate(-16deg);
  top: 0.05em;
}
.navruz i {
  top: 0.38em;
  right: 0.52em;
  background: url('@/assets/season/navruz.svg') center/contain no-repeat;
  clip-path: none;
  transform: rotate(20deg);
}
@media (max-width: 900px) {
  .trim {
    font-size: clamp(18px, 5.8vw, 28px);
  }
  .trim::before {
    background-size: 36px 100%;
  }
}
@media (min-width: 901px) and (max-height: 740px) {
  .trim {
    font-size: 24px;
  }
}
@media (min-width: 901px) and (max-height: 700px) {
  .right {
    display: none;
  }
}
@media (forced-colors: active) {
  .trim {
    display: none;
  }
}
</style>

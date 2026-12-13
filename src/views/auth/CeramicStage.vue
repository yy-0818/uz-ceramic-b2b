<script setup lang="ts">
import { ref } from 'vue'
const finishes = ['#f1e6d2', '#204c43', '#bc8763']
const selected = ref(0)
</script>
<template>
  <section class="atelier" aria-label="ZP Ceramic">
    <div class="scene" aria-hidden="true">
      <div class="stack">
        <div
          v-for="(color, i) in finishes"
          :key="color"
          class="slab"
          :style="{ '--stone': color, '--level': 1 - ((i - selected + 3) % 3) }"
        >
          <svg viewBox="0 0 600 400" preserveAspectRatio="none">
            <defs>
              <filter :id="'vein' + i" x="-20%" y="-30%" width="140%" height="160%" color-interpolation-filters="sRGB">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency=".006 .014"
                  numOctaves="5"
                  :seed="i + 4"
                  result="grain"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="grain"
                  scale="255"
                  xChannelSelector="R"
                  yChannelSelector="G"
                />
              </filter>
            </defs>
            <g :filter="'url(#vein' + i + ')'" fill="none">
              <path
                d="M-120 320L420 -100 M100 510L740 50 M330 510L720 245"
                stroke="#fff"
                opacity=".27"
                stroke-width="48"
              />
              <path
                d="M-120 320L420 -100 M100 510L740 50 M330 510L720 245"
                :stroke="i ? '#ffebbb' : '#806741'"
                opacity=".62"
                stroke-width="3"
              />
              <path
                d="M-120 310L420 -130 M110 515L740 50 M290 510L720 235"
                stroke="#fff"
                opacity=".72"
                stroke-width="6"
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
    <div class="controls">
      <button
        v-for="(color, i) in finishes"
        :key="color"
        type="button"
        :aria-pressed="selected === i"
        @click="selected = i"
      >
        <i :style="{ backgroundColor: color }" />
        0{{ i + 1 }}
      </button>
    </div>
  </section>
</template>
<style scoped>
.atelier {
  width: 100%;
  color: #fff9e8;
  container-type: inline-size;
}
.controls {
  display: flex;
  align-items: center;
  gap: 1rem;
  letter-spacing: 0.17em;
  font-size: 0.74rem;
}
.scene {
  height: min(74cqw, 58vh);
  display: grid;
  place-items: center;
  position: relative;
  padding-top: min(10cqw, 8vh);
}
.scene::before {
  content: 'CERAMIC';
  position: absolute;
  top: 3%;
  font:
    min(12cqw, 9vh)/1 Georgia,
    serif;
  letter-spacing: -0.055em;
  color: #faf4db;
}
.stack {
  width: min(54cqw, 40vh);
  aspect-ratio: 1.5;
  transform-style: preserve-3d;
  transform: rotateX(calc(56deg + var(--pitch, 0deg))) rotateZ(calc(-31deg + var(--turn, 0deg)));
  transition: transform 0.45s ease-out;
}
.slab {
  position: absolute;
  inset: 0;
  transform: translateZ(calc(var(--level) * min(9cqw, 6vh))) rotate(calc(var(--level) * 6deg));
  transition: transform 0.88s cubic-bezier(0.22, 0.8, 0.18, 1);
  background: var(--stone);
  border-radius: 5px;
  box-shadow:
    0 1px #ffffff95 inset,
    0 2px #b5a992,
    0 5px #867f70,
    0 26px 42px #00171199;
}
.slab svg {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(135deg, #ffffff57, transparent 55%, #0002);
}
.controls {
  justify-content: center;
}
button {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  height: 44px;
  padding: 0 1rem;
  border-radius: 30px;
  border: 1px solid #fff4;
  transition: background 0.25s;
}
button[aria-pressed='true'],
button:hover {
  background: #fff2;
  border-color: #fff;
}
i {
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  border: 1px solid #fff7;
}
@media (prefers-reduced-motion: no-preference) {
  .scene::before {
    transform: translate(calc(var(--dx, 0px) * -0.45), calc(var(--dy, 0px) * -0.45));
    transition: transform 0.65s ease-out;
  }
  .stack {
    translate: var(--dx, 0px) var(--dy, 0px);
    transition:
      transform 0.45s ease-out,
      translate 0.55s ease-out;
  }
  .scene {
    animation: float 6s ease-in-out infinite;
  }
  @keyframes float {
    50% {
      translate: 0 -2%;
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .stack {
    transform: rotateX(56deg) rotateZ(-31deg);
  }
  .slab {
    transition: none;
  }
}
@media (max-width: 900px) {
  .atelier {
    align-self: stretch;
    display: grid;
    grid-template-rows: 1fr auto;
  }
  .scene {
    height: auto;
    min-height: clamp(138px, 21svh, 240px);
  }
  .stack {
    width: min(49cqw, 20svh);
  }
  .slab {
    transform: translateZ(calc(var(--level) * 4svh)) rotate(calc(var(--level) * 6deg));
  }
  .scene::before {
    display: none;
  }
  .scene {
    padding-top: 0;
  }
  .controls {
    gap: 0.5rem;
  }
}
@media (max-width: 900px) and (max-height: 740px) {
  .scene {
    min-height: 108px;
  }
  .stack {
    width: min(38cqw, 14svh);
  }
  .slab {
    transform: translateZ(calc(var(--level) * 14px));
  }
}
</style>

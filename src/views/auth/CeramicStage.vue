<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import marble from '@/assets/auth/12J010400001372.webp'
import graphite from '@/assets/auth/A12F097.webp'
import sand from '@/assets/auth/A12F098.webp'

// Public products.image_url snapshots. The marble sheet has three portrait faces.
const products = [marble, graphite, sand]
const host = ref<HTMLElement>()
const ready = ref(false)
const pointer = { x: 0, y: 0 }
defineExpose({
  tilt(x: number, y: number) {
    pointer.x = x
    pointer.y = y
  },
})
let dispose: (() => void) | undefined
onMounted(async () => {
  const images = Array.from(host.value!.querySelectorAll('img'))
  try {
    const [{ mountTiles }] = await Promise.all([import('./loginTiles'), ...images.map((image) => image.decode())])
    if (!host.value) return
    dispose = mountTiles(host.value, images, pointer, () => {
      ready.value = false
    })
    ready.value = true
  } catch {
    // Keep the same product faces visible without WebGL.
    ready.value = false
  }
})
onBeforeUnmount(() => dispose?.())
</script>
<template>
  <section class="atelier" aria-label="ZP Ceramic">
    <span class="ceramic-title" aria-hidden="true">CERAMIC</span>
    <div ref="host" class="scene" aria-hidden="true">
      <div v-show="!ready" class="fallback">
        <div v-for="(src, i) in products" :key="src" :style="{ '--level': 1 - i }"><img :src="src" alt="" /></div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.atelier {
  width: 100%;
  container-type: inline-size;
  display: grid;
  justify-items: center;
}
.ceramic-title {
  font:
    min(12cqw, 9vh)/1 Georgia,
    serif;
  letter-spacing: -0.055em;
  color: #faf4db;
}
.scene {
  position: relative;
  container-type: inline-size;
  width: min(96cqw, 76vh);
  aspect-ratio: 1.54;
  filter: drop-shadow(0 18px 15px #001d1980);
}
.scene :deep(canvas) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.fallback {
  position: absolute;
  inset: 23% 15%;
  transform-style: preserve-3d;
  transform: rotateX(54deg) rotateZ(28deg);
}
.fallback div {
  position: absolute;
  inset: 0;
  transform: translateZ(calc(var(--level) * 8cqw));
  box-shadow:
    0 3px #bbb4a7,
    0 16px 32px #00191288;
  overflow: hidden;
}
.fallback img {
  width: 100%;
  height: 110%;
  max-width: none;
}
.fallback div:first-child img {
  position: absolute;
  width: 150%;
  height: 220%;
  left: -31%;
  top: -60%;
  transform: rotate(90deg);
}
@media (max-width: 900px) {
  .ceramic-title {
    font-size: min(12cqw, 5svh, 3.5rem);
    margin-bottom: 1svh;
  }
  .scene {
    width: min(85cqw, 34svh);
  }
}
@media (max-width: 900px) and (max-height: 740px) {
  .ceramic-title {
    font-size: clamp(1.5rem, 4.5svh, 2rem);
    margin-bottom: 0.25rem;
  }
  .scene {
    width: min(70cqw, 25svh);
  }
}
@media (max-width: 900px) and (max-height: 600px) {
  .scene {
    width: min(70cqw, 19svh);
  }
}
</style>

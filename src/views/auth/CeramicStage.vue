<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref } from 'vue'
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
const artwork = ref(false)
let timer: number | undefined
let waiting: ResizeObserver | undefined
function cancelPendingArt() {
  window.clearTimeout(timer)
  waiting?.disconnect()
}
onMounted(() => {
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } })
    .connection
  if (connection?.saveData) return
  if (matchMedia('(max-width: 900px)').matches || /2g|3g/.test(connection?.effectiveType ?? '')) {
    window.addEventListener('submit', cancelPendingArt, true)
    timer = window.setTimeout(loadArt, 5000)
  } else void loadArt()
})
async function loadArt() {
  // A keyboard or a short viewport can collapse the sample completely.
  // Defer the dynamic import and texture allocation until it has a drawable size.
  if (!host.value || artwork.value) return
  if (!host.value.clientHeight || !host.value.clientWidth) {
    waiting ??= new ResizeObserver(() => {
      if (host.value?.clientWidth && host.value.clientHeight) void loadArt()
    })
    waiting.observe(host.value)
    return
  }
  waiting?.disconnect()
  artwork.value = true
  await nextTick()
  if (!host.value) return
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
}
onBeforeUnmount(() => {
  cancelPendingArt()
  window.removeEventListener('submit', cancelPendingArt, true)
  dispose?.()
})
</script>
<template>
  <section class="atelier" aria-label="TilePort Ceramic">
    <span class="ceramic-title" aria-hidden="true">CERAMIC</span>
    <div ref="host" class="scene" aria-hidden="true">
      <div v-show="!ready" class="fallback">
        <div v-for="(src, i) in products" :key="src" :style="{ '--level': 1 - i }">
          <img v-if="artwork" fetchpriority="low" :src="src" alt="" />
        </div>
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
  background: linear-gradient(125deg, #bbb4a7, #eeeae2 48%, #d6cfc3 50%, #faf7ef);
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

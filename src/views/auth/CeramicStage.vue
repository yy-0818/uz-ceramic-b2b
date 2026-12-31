<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref } from 'vue'
import marble from '@/assets/auth/12J010400001372-1024.webp'
import graphite from '@/assets/auth/A12F097-1024.webp'
import sand from '@/assets/auth/A12F098-1024.webp'
import marbleSmall from '@/assets/auth/12J010400001372-512.webp'
import graphiteSmall from '@/assets/auth/A12F097-512.webp'
import sandSmall from '@/assets/auth/A12F098-512.webp'

// Both sizes are prepared by scripts/login-textures.mjs. Pick one set per scene.
const connection = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection
const slow = /2g|3g/.test(connection?.effectiveType ?? '')
// The network estimate can change while the entry modules load. Reuse the face already requested.
const hint = document.querySelector('link[data-login-face]')
const prepared = hint?.getAttribute('href')
const compact = prepared === marbleSmall || (prepared !== marble && (matchMedia('(max-width: 900px)').matches || slow))
hint?.removeAttribute('data-login-face')
const products = compact ? [marbleSmall, graphiteSmall, sandSmall] : [marble, graphite, sand]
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
let cancelled = false
let waiting: ResizeObserver | undefined
function cancelPendingArt() {
  cancelled = true
  waiting?.disconnect()
}
onMounted(() => {
  if (connection?.saveData) return
  window.addEventListener('submit', cancelPendingArt, true)
  void loadArt()
})
// The keyboard can collapse the scene even between decoding and the first WebGL frame.
function drawableHost() {
  if (cancelled || !host.value) return
  if (host.value.clientWidth && host.value.clientHeight) return host.value
  waiting ??= new ResizeObserver(() => {
    if (!host.value?.clientWidth || !host.value.clientHeight) return
    waiting?.disconnect()
    void loadArt()
  })
  waiting.observe(host.value)
}
async function loadArt() {
  const element = drawableHost()
  if (!element) return
  artwork.value = true
  await nextTick()
  if (cancelled) return
  const images = Array.from(element.querySelectorAll('img'))
  try {
    // On constrained links give the image preview the full connection first.
    const decoded = Promise.all(images.map((image) => image.decode()))
    if (slow) {
      await decoded
      if (!drawableHost()) return
    }
    const [, { mountTiles }] = await Promise.all([decoded, import('./loginTiles')])
    if (!drawableHost()) return
    dispose = mountTiles(element, images, pointer, (visible) => {
      ready.value = visible
    })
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
          <img v-if="artwork" :fetchpriority="i === 0 ? 'high' : 'low'" decoding="async" :src="src" alt="" />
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
  inset: 0;
  isolation: isolate;
}
.fallback div {
  position: absolute;
  /* Match the initial orthographic projection and stagger in loginTiles. */
  inset: 22.48% 14.29%;
  background: linear-gradient(125deg, #bbb4a7, #eeeae2 48%, #d6cfc3 50%, #faf7ef);
  transform: translateY(calc(var(--level) * -19.07% - 0.6%)) scaleY(0.6)
    rotate(calc(28.075deg - var(--level) * 3.724deg));
  z-index: var(--level);
  box-shadow: 0.33cqw 0.63cqw #bbb4a7;
  overflow: hidden;
}
.fallback img {
  width: 100%;
  height: 100%;
}
.fallback div:first-child::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse, transparent, #94520b10);
}
.fallback div:not(:first-child) img {
  filter: brightness(0.91);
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

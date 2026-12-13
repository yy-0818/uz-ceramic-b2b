<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const canvas = ref<HTMLCanvasElement>()
const waves: { x: number; y: number; time: number }[] = []
let frame = 0
let width = 0,
  height = 0
let context: CanvasRenderingContext2D | null = null
const duration = 1250
function disturb(event: PointerEvent) {
  if (!context) return
  const now = performance.now()
  const last = waves.at(-1)
  if (last && now - last.time < 36) return
  waves.push({ x: event.clientX, y: event.clientY, time: now })
  if (!frame) frame = requestAnimationFrame(draw)
}
defineExpose({ disturb })

function draw(now: number) {
  frame = 0
  const ctx = context
  if (!ctx) return
  while (waves.length && now - waves[0]!.time >= duration) waves.shift()
  const fronts = waves.map(({ x, y, time }) => {
    const t = Math.max(0, (now - time) / duration)
    return { x, y, radius: 34 + 215 * t, amplitude: 9 * Math.min(1, t * 14) * (1 - t) ** 2 }
  })
  // Refract both axes through the same wave field so intersections stay joined.
  const point = (x: number, y: number, start: boolean) => {
    let u = 0,
      v = 0
    for (const wave of fronts) {
      const dx = x - wave.x,
        dy = y - wave.y
      const square = dx * dx + dy * dy
      if (square > 360 * 360) continue
      const distance = Math.sqrt(square)
      const phase = (distance - wave.radius) / 35
      if (Math.abs(phase) > 3) continue
      const offset = (wave.amplitude * Math.cos(phase * 1.7) * Math.exp(-phase * phase * 0.55)) / (distance + 20)
      u += dx * offset
      v += dy * offset
    }
    const scale = 1 / Math.sqrt(1 + (u * u + v * v) / 1600)
    if (start) ctx.moveTo(x + u * scale, y + v * scale)
    else ctx.lineTo(x + u * scale, y + v * scale)
  }
  ctx.clearRect(0, 0, width, height)
  ctx.beginPath()
  for (let x = ((width / 2) % 48) - 48; x < width + 48; x += 48) {
    for (let y = -48; y <= height + 56; y += 8) point(x, y, y === -48)
  }
  for (let y = ((height / 2) % 48) - 48; y < height + 48; y += 48) {
    for (let x = -48; x <= width + 56; x += 8) point(x, y, x === -48)
  }
  ctx.strokeStyle = 'rgba(1,28,25,.23)'
  ctx.stroke()
  if (waves.length) frame = requestAnimationFrame(draw)
}
function resize() {
  const el = canvas.value
  if (!el || !context) return
  width = window.innerWidth
  height = window.innerHeight
  const ratio = Math.min(2, window.devicePixelRatio, Math.sqrt(6000000 / (width * height)))
  el.width = Math.round(width * ratio)
  el.height = Math.round(height * ratio)
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  cancelAnimationFrame(frame)
  waves.length = 0
  draw(performance.now())
}
onMounted(() => {
  context = canvas.value?.getContext('2d') ?? null
  resize()
  window.addEventListener('resize', resize)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', resize)
})
</script>
<template>
  <canvas ref="canvas" aria-hidden="true" class="fixed inset-0 w-full h-full pointer-events-none -z-10" />
</template>

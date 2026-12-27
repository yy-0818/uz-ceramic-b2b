<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { onBeforeUnmount, onMounted, ref } from 'vue'

const canvas = ref<HTMLCanvasElement>()
const trail: { x: number; y: number; time: number }[] = []
let frame = 0
let width = 0,
  height = 0
let context: CanvasRenderingContext2D | null = null
const duration = 940
const pointer = { x: 0, y: 0 }
let optics: ReturnType<typeof import('./glassOptics').createGlassOptics> | undefined
let observer: ResizeObserver | undefined
let lenses: HTMLElement[] = []
function disturb(event: PointerEvent) {
  if (!context || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const origin = context.canvas.getBoundingClientRect()
  pointer.x = event.clientX - origin.left
  pointer.y = event.clientY - origin.top
  const now = performance.now()
  const last = trail.at(-1)
  if (!last || (now - last.time >= 45 && Math.hypot(pointer.x - last.x, pointer.y - last.y) >= 6)) {
    trail.push({ ...pointer, time: now })
  }
  redraw()
}
defineExpose({ disturb })

function draw(now: number) {
  frame = 0
  const ctx = context
  if (!ctx) return
  while (trail.length && now - trail[0]!.time >= duration) trail.shift()
  const waves = trail.map(({ x, y, time }) => {
    const t = Math.max(0, (now - time) / duration)
    const radius = 22 + 205 * t
    return { x, y, radius, limit: (radius + 96) ** 2, amplitude: 10 * (1 - Math.exp(-22 * t)) * (1 - t) ** 1.5 }
  })
  // The fixed canvas and the visual viewport may have different origins on mobile.
  const origin = ctx.canvas.getBoundingClientRect()
  const bounds = lenses.map((el) => {
    const rect = el.getBoundingClientRect()
    rect.x -= origin.left
    rect.y -= origin.top
    const radius = Math.min(rect.height / 2, parseFloat(getComputedStyle(el).borderRadius))
    return { rect, radius }
  })
  // A crest travels through adjacent grid lines, followed by a softer trough.
  const point = (x: number, y: number, start: boolean) => {
    let u = 0,
      v = 0
    for (const wave of waves) {
      const dx = x - wave.x,
        dy = y - wave.y
      const d2 = dx * dx + dy * dy
      if (d2 > wave.limit) continue
      const distance = Math.sqrt(d2)
      const phase = (distance - wave.radius) / 38
      if (Math.abs(phase) > 2.5) continue
      const displacement = (wave.amplitude * (1 - 1.6 * phase * phase) * Math.exp(-phase * phase)) / (distance + 12)
      u += dx * displacement
      v += dy * displacement
    }
    // Limit overlapping waves smoothly during slow pointer movements.
    const scale = 1 / Math.sqrt(1 + (u * u + v * v) / 144)
    x += u * scale
    y += v * scale
    // Bend the grid along the inward normal of the rounded glass bezel.
    if (!optics)
      for (const { rect, radius } of bounds) {
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
        const dx = x - Math.max(rect.left + radius, Math.min(x, rect.right - radius))
        const dy = y - Math.max(rect.top + radius, Math.min(y, rect.bottom - radius))
        const distance = Math.hypot(dx, dy)
        if (distance > 0 && distance < radius) {
          const bend = 0.33 * Math.sin((Math.PI * distance) / radius)
          x -= dx * bend
          y -= dy * bend
        }
      }
    if (start) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  // Paint the background into the same buffer as the ripples for optical sampling.
  ctx.save()
  ctx.scale(width, height)
  const base = ctx.createRadialGradient(0.3, 0.5, 0, 0.3, 0.5, 0.82)
  base.addColorStop(0, '#28775e')
  base.addColorStop(0.52, '#074432')
  base.addColorStop(1, '#012720')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 1, 1)
  ctx.restore()
  ctx.beginPath()
  for (let x = ((width / 2) % 48) - 48; x < width + 48; x += 48) {
    for (let y = -48; y <= height + 56; y += 8) point(x, y, y === -48)
  }
  for (let y = ((height / 2) % 48) - 48; y < height + 48; y += 48) {
    for (let x = -48; x <= width + 56; x += 8) point(x, y, x === -48)
  }
  ctx.strokeStyle = 'rgba(1,28,25,.23)'
  ctx.stroke()
  if (optics && !matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)').matches) {
    for (const { rect, radius } of bounds) {
      if (rect.bottom > 0 && rect.top < height) optics.draw(ctx, rect, radius, pointer)
    }
  }
  if (trail.length) frame = requestAnimationFrame(draw)
}
function redraw() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function resize() {
  const el = canvas.value
  if (!el || !context) return
  width = el.clientWidth
  height = el.clientHeight
  if (!width || !height) return
  const ratio = Math.min(2, window.devicePixelRatio, Math.sqrt(6000000 / (width * height)))
  el.width = Math.round(width * ratio)
  el.height = Math.round(height * ratio)
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  cancelAnimationFrame(frame)
  trail.length = 0
  draw(performance.now())
}
// A keyboard pan or an inner scroll moves the lenses even if their sizes stay the same.
useEventListener(window, 'scroll', redraw, { capture: true, passive: true })
useEventListener(window.visualViewport, ['resize', 'scroll'], redraw)
onMounted(() => {
  context = canvas.value?.getContext('2d') ?? null
  lenses = Array.from(canvas.value!.parentElement!.querySelectorAll<HTMLElement>('.auth-lens'))
  observer = new ResizeObserver(resize)
  observer.observe(canvas.value!)
  lenses.forEach((el) => observer!.observe(el))
  resize()
  window.addEventListener('resize', resize)
  import('./glassOptics')
    .then(({ createGlassOptics }) => {
      if (!canvas.value) return
      optics = createGlassOptics()
      redraw()
    })
    .catch(() => {
      /* Canvas refraction remains available without WebGL. */
    })
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  optics?.dispose()
  observer?.disconnect()
  window.removeEventListener('resize', resize)
})
</script>
<template>
  <canvas ref="canvas" aria-hidden="true" class="fixed inset-0 w-full h-full pointer-events-none -z-10" />
</template>

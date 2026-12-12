<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(
  defineProps<{ modelValue: number; min: number; max: number; step?: number; label: string }>(),
  { step: 1 },
)
const emit = defineEmits<{ 'update:modelValue': [number] }>()
const input = ref<HTMLInputElement | null>(null)
let pointerId: number | undefined
function update(event: PointerEvent) {
  if (!input.value) return
  const bounds = input.value.getBoundingClientRect()
  const inset = Math.min(12, bounds.width / 4)
  const progress = Math.max(
    0,
    Math.min(1, (event.clientX - bounds.left - inset) / Math.max(1, bounds.width - inset * 2)),
  )
  const value = props.min + Math.round((progress * (props.max - props.min)) / props.step) * props.step
  emit('update:modelValue', Number(Math.min(props.max, Math.max(props.min, value)).toFixed(3)))
}
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  event.preventDefault()
  pointerId = event.pointerId
  input.value?.focus({ preventScroll: true })
  input.value?.setPointerCapture(event.pointerId)
  update(event)
}
function move(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  event.preventDefault()
  update(event)
}
function end(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  pointerId = undefined
  if (input.value?.hasPointerCapture(event.pointerId)) input.value.releasePointerCapture(event.pointerId)
}
</script>

<template>
  <input
    ref="input"
    class="preview-range h-11 w-full min-w-0 accent-primary"
    type="range"
    :aria-label="label"
    :min="min"
    :max="max"
    :step="step"
    :value="modelValue"
    @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="end"
    @pointercancel="end"
    @lostpointercapture="pointerId = undefined"
  />
</template>

<style scoped>
.preview-range {
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  cursor: ew-resize;
}
.preview-range::-webkit-slider-thumb {
  width: 24px;
  height: 24px;
}
.preview-range::-moz-range-thumb {
  width: 24px;
  height: 24px;
}
.preview-range:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 2px;
  border-radius: 8px;
}
</style>

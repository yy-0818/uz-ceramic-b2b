<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowRight, ChevronLeft, ClipboardList, X } from 'lucide-vue-next'
import { useTradeWords } from './words'
const props = defineProps<{ root: HTMLElement; sample: string; canFill: boolean }>()
const emit = defineEmits<{ finish: [fill: boolean] }>()
const w = useTradeWords()
const steps = [
  ['draft', 'draft', 'draftTip'],
  ['paste', 'paste', 'startList'],
  ['total', 'total', 'checkList'],
  ['check', 'recheck', 'finishList'],
] as const
const index = ref(0)
const step = computed(() => steps[index.value]!)
const last = computed(() => index.value === steps.length - 1)
const dialog = ref<HTMLDialogElement>()
const card = ref<HTMLElement>()
const spot = ref<HTMLElement>()
const target = () => props.root.querySelector<HTMLElement>('[data-tour="' + step.value[0] + '"]')
let frame = 0
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
function position() {
  const el = target(),
    box = card.value,
    ring = spot.value
  if (!el || !box || !ring) return
  const r = el.getBoundingClientRect()
  const width = document.documentElement.clientWidth,
    height = window.innerHeight
  const gap = 18,
    margin = 12
  const bottom = height - r.bottom - gap - margin,
    top = r.top - gap - margin
  const below = bottom >= box.scrollHeight || bottom >= top
  const space = below ? bottom : top
  box.style.maxHeight = Math.max(110, space) + 'px'
  const y = below ? r.bottom + gap : r.top - gap - box.offsetHeight
  const x = clamp(r.left + (r.width - box.offsetWidth) / 2, margin, width - box.offsetWidth - margin)
  box.style.left = x + 'px'
  box.style.top = clamp(y, margin, height - margin - box.offsetHeight) + 'px'
  Object.assign(ring.style, {
    left: r.left - 4 + 'px',
    top: r.top - 4 + 'px',
    width: r.width + 8 + 'px',
    height: r.height + 8 + 'px',
  })
}
function schedule() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(position)
}
function showStep() {
  const el = target()
  if (!el) return finish(false)
  const r = el.getBoundingClientRect()
  if (r.top < 70 || r.bottom > window.innerHeight - 100) el.scrollIntoView({ block: 'center', behavior: 'instant' })
  if (card.value) card.value.scrollTop = 0
  position()
  card.value?.querySelector<HTMLButtonElement>('.continue')?.focus({ preventScroll: true })
}
function finish(fill = false) {
  dialog.value?.close()
  emit('finish', fill)
}
watch(index, showStep, { flush: 'post' })
const observer = new ResizeObserver(schedule)
onMounted(async () => {
  dialog.value?.showModal()
  await nextTick()
  showStep()
  observer.observe(props.root)
  window.addEventListener('resize', schedule)
  window.addEventListener('scroll', schedule, true)
})
onBeforeUnmount(() => {
  observer.disconnect()
  window.removeEventListener('resize', schedule)
  window.removeEventListener('scroll', schedule, true)
  cancelAnimationFrame(frame)
  dialog.value?.close()
})
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="purchase-tour"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
      @cancel.prevent="finish()"
      @click.self="finish()"
    >
      <div ref="spot" class="spot" aria-hidden="true" />
      <section ref="card" class="tour-card">
        <header>
          <span>{{ w('guide') }} · {{ index + 1 }} / {{ steps.length }}</span>
          <button :aria-label="w('close')" @click="finish()"><X :size="17" /></button>
        </header>
        <div class="progress" aria-hidden="true">
          <i v-for="(_, i) in steps" :key="i" :class="{ filled: i <= index }" />
        </div>
        <div :key="index" class="copy" aria-live="polite">
          <h3 id="tour-title">{{ w(step[1]) }}</h3>
          <p id="tour-body">{{ w(step[2]) }}</p>
          <div v-if="index === 1" class="example">
            <pre>{{ sample }}</pre>
            <small>{{ w('replaceModels') }}</small>
          </div>
        </div>
        <button v-if="last && canFill" class="fill" @click="finish(true)">
          <ClipboardList :size="16" />
          {{ w('tryList') }}
        </button>
        <footer>
          <button v-if="index" @click="index--">
            <ChevronLeft :size="16" />
            {{ w('tourBack') }}
          </button>
          <button v-else @click="finish()">{{ w('tourSkip') }}</button>
          <button class="continue" @click="last ? finish() : index++">
            {{ last ? w('tourDone') : w('tourNext') }}
            <ArrowRight v-if="!last" :size="16" />
          </button>
        </footer>
      </section>
    </dialog>
  </Teleport>
</template>
<style scoped>
.purchase-tour {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
  color: hsl(var(--foreground));
  overflow: hidden;
  overscroll-behavior: contain;
}
.purchase-tour::backdrop {
  background: transparent;
}
.spot {
  position: absolute;
  border-radius: 12px;
  box-shadow:
    0 0 0 3px hsl(var(--card)),
    0 0 0 100vmax rgb(5 24 21/0.54);
  pointer-events: none;
}
.tour-card {
  position: absolute;
  width: min(360px, calc(100% - 24px));
  overflow: auto;
  padding: 12px 18px 16px;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  box-shadow: var(--shadow-dialog);
  font-size: 14px;
  line-height: 1.55;
}
header,
footer,
.progress {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
header {
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  font-weight: 600;
}
header button {
  margin-right: -8px;
}
.progress i {
  height: 3px;
  border-radius: 4px;
  flex: 1;
  background: hsl(var(--muted));
}
.progress .filled {
  background: hsl(var(--primary));
}
h3 {
  font-size: 18px;
  font-weight: 650;
  margin: 14px 0 4px;
}
p,
small {
  color: hsl(var(--muted-foreground));
}
.example {
  margin-top: 12px;
  background: hsl(var(--muted));
  padding: 10px;
  border-radius: 9px;
}
pre {
  white-space: pre-wrap;
  font-size: 13px;
  margin-bottom: 6px;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border-radius: 9px;
  min-height: 38px;
  padding: 6px 10px;
  font-weight: 550;
}
button:not(.continue):hover {
  background: hsl(var(--muted));
}
button:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 2px;
}
footer,
.fill {
  margin-top: 14px;
}
.fill {
  width: 100%;
  background: hsl(var(--primary) / 0.09);
  color: hsl(var(--primary));
}
.continue:hover {
  filter: brightness(1.08);
}
.continue {
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  padding-inline: 15px;
}
@media (prefers-reduced-motion: no-preference) {
  .copy {
    animation: enter 0.18s ease-out;
  }
  .progress i,
  button {
    transition: background-color 0.18s;
  }
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
}
</style>

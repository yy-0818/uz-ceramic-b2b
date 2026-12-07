import { onActivated, onDeactivated, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'

// One observer and one clock for every carousel; only visible galleries subscribe.
const targets = new Map<Element, (visible: boolean) => void>()
let observer: IntersectionObserver | undefined
const ticks = new Set<() => void>()
let clock: ReturnType<typeof setInterval> | undefined
function subscribe(tick: () => void) {
  ticks.add(tick)
  clock ??= setInterval(() => {
    if (document.hidden) return
    for (const callback of ticks) callback()
  }, 5000)
  return () => {
    ticks.delete(tick)
    if (!ticks.size) {
      clearInterval(clock)
      clock = undefined
    }
  }
}
export function useVisibleCarousel(element: Ref<HTMLElement | null>, count: Ref<number>, advance: () => void) {
  const visible = ref(false)
  const loaded = ref(false)
  const active = ref(true)
  const paused = ref(false)
  const reducedMotion = ref(false)
  let stopTick: (() => void) | undefined
  let motion: MediaQueryList | undefined
  let observedElement: HTMLElement | null = null
  const updateMotion = () => {
    reducedMotion.value = motion?.matches ?? false
  }
  watch(
    [visible, active, paused, reducedMotion, count],
    () => {
      stopTick?.()
      stopTick = undefined
      if (visible.value && active.value && !paused.value && !reducedMotion.value && count.value > 1)
        stopTick = subscribe(advance)
    },
    { immediate: true },
  )
  onMounted(() => {
    motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    updateMotion()
    motion?.addEventListener('change', updateMotion)
    observedElement = element.value
    if (!element.value) return
    if (!('IntersectionObserver' in window)) {
      loaded.value = visible.value = true
      return
    }
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) targets.get(entry.target)?.(entry.isIntersecting)
    })
    targets.set(element.value, (value) => {
      visible.value = value
      if (value) loaded.value = true
    })
    observer.observe(element.value)
  })
  onActivated(() => {
    active.value = true
  })
  onDeactivated(() => {
    active.value = false
  })
  onUnmounted(() => {
    stopTick?.()
    motion?.removeEventListener('change', updateMotion)
    if (observedElement) {
      observer?.unobserve(observedElement)
      targets.delete(observedElement)
    }
    if (!targets.size) {
      observer?.disconnect()
      observer = undefined
    }
  })
  return { loaded, paused }
}

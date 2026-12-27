import type { ObjectDirective } from 'vue'

// The marker travels with the scroll contents. Only the edge fades need scroll events.
const cleanups = new WeakMap<HTMLElement, () => void>()
function marker(el: HTMLElement) {
  const active = el.querySelector<HTMLElement>('[aria-pressed="true"]')
  el.style.setProperty('--choice-x', (active?.offsetLeft ?? 0) + 'px')
  el.style.setProperty('--choice-width', (active?.offsetWidth ?? 0) + 'px')
}
export const vChoiceRail: ObjectDirective<HTMLElement> = {
  mounted(el) {
    function edges() {
      el.style.setProperty('--fade-start', el.scrollLeft > 2 ? '16px' : '0px')
      el.style.setProperty('--fade-end', el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? '16px' : '0px')
    }
    const update = () => {
      marker(el)
      edges()
    }
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(el)
    for (const button of el.children) observer?.observe(button)
    el.addEventListener('scroll', edges, { passive: true })
    update()
    cleanups.set(el, () => {
      observer?.disconnect()
      el.removeEventListener('scroll', edges)
    })
  },
  updated: marker,
  unmounted(el) {
    cleanups.get(el)?.()
    cleanups.delete(el)
  },
}

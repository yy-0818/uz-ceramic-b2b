import type { ObjectDirective } from 'vue'

export const motionAllowed = () =>
  typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
const running = new WeakMap<HTMLElement, Animation>()
// Animate the final value once. Keep totals readable even during fast edits.
export const vChange: ObjectDirective<HTMLElement, string | number | boolean | undefined> = {
  updated(el, { value, oldValue }) {
    if (value === oldValue || !el.animate || !motionAllowed() || document.hidden) return
    running.get(el)?.cancel()
    if (value === false || value === undefined) return
    const dy = typeof value === 'number' && typeof oldValue === 'number' && value < oldValue ? -4 : 4
    const animation = el.animate(
      value === true
        ? [{ backgroundColor: 'hsl(var(--primary) / .16)' }, { backgroundColor: getComputedStyle(el).backgroundColor }]
        : [
            { translate: '0 ' + dy + 'px', opacity: 0.65 },
            { translate: '0 0', opacity: 1 },
          ],
      { duration: value === true ? 650 : 190, easing: 'cubic-bezier(.2,.7,.25,1)' },
    )
    // Replacing or unmounting a value cancels the previous animation.
    void animation.finished?.catch((error) => {
      if (error.name !== 'AbortError') throw error
    })
    running.set(el, animation)
  },
  unmounted(el) {
    running.get(el)?.cancel()
  },
}

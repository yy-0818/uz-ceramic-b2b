import { computed, onMounted, watch, type Ref } from 'vue'
import { createSharedComposable, useMediaQuery, useScreenSafeArea } from '@vueuse/core'

const useMenuViewport = createSharedComposable(() => {
  const phone = useMediaQuery('(max-width: 767px)')
  const sideways = useMediaQuery('(min-width: 520px) and (max-height: 480px)')
  const constrained = computed(() => phone.value || sideways.value)
  const safe = useScreenSafeArea()
  // VueUse writes the env() variables during setup. Read them after the first render too.
  onMounted(safe.update)
  const inset = (value: string) => 12 + (parseFloat(value) || 0)
  const placement = computed(() =>
    constrained.value
      ? {
          // Flip to the roomier side first, then shift along both axes before clipping items.
          prioritizePosition: true,
          sticky: 'always' as const,
          hideWhenDetached: true,
          collisionPadding: {
            top: inset(safe.top.value),
            right: inset(safe.right.value),
            bottom: inset(safe.bottom.value),
            left: inset(safe.left.value),
          },
        }
      : { collisionPadding: 12 },
  )
  return { phone, sideways, constrained, placement }
})

export function useActionMenu(
  active: Ref<boolean | string>,
  anchor: () => Element | null | undefined,
  close: () => void,
) {
  const viewport = useMenuViewport()
  let detached = false
  // Observe just the active trigger, including clipping by nested lists. Hiding the
  // floating layer alone would leave it expanded when the user scrolls back.
  watch(
    [active, viewport.constrained],
    ([opened, constrained], _, cleanup) => {
      if (!opened) return
      detached = false
      if (!constrained || typeof IntersectionObserver === 'undefined') return
      const button = anchor()
      if (!button) return
      const observer = new IntersectionObserver(([entry]) => {
        if (entry && !entry.isIntersecting && active.value === opened) {
          detached = true
          close()
        }
      })
      observer.observe(button)
      cleanup(() => observer.disconnect())
    },
    { flush: 'post' },
  )
  function onCloseAutoFocus(event: Event) {
    // Focusing the detached button would scroll the list back to the old row.
    if (detached) event.preventDefault()
  }
  return { ...viewport, onCloseAutoFocus }
}

import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { useEventListener, useIntervalFn } from '@vueuse/core'

// Only automatic refreshes advance tick. A manual read consumes queued work
// immediately, but must never adopt a response from before the gesture.
export function useDeskUpdates(pulling: Ref<boolean>, editing: Ref<boolean>) {
  const tick = ref(0)
  let timer: ReturnType<typeof setTimeout> | undefined
  let changedDuringPull = false

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    changedDuringPull = false
  }

  function schedule(orderChanged = false) {
    if (editing.value || document.hidden) return
    if (pulling.value) {
      if (orderChanged) changedDuringPull = true
      return
    }
    // Foreground, online and poll often arrive together. Keep the existing
    // settling window for order changes, even in a burst of notifications.
    if (timer !== undefined && !orderChanged) return
    clearTimeout(timer)
    timer = setTimeout(
      () => {
        timer = undefined
        if (!document.hidden && !editing.value && !pulling.value) tick.value++
      },
      orderChanged ? 400 : 150,
    )
  }

  watch(
    pulling,
    (active) => {
      if (active) cancel()
      else if (changedDuringPull) {
        changedDuringPull = false
        schedule(true)
      }
    },
    { flush: 'sync' },
  )
  watch(editing, cancel, { flush: 'sync' })
  const refresh = () => schedule()
  useIntervalFn(refresh, 60000)
  useEventListener(document, 'visibilitychange', refresh)
  useEventListener(window, 'online', refresh)
  onScopeDispose(cancel)
  return { tick, cancel, orderChanged: () => schedule(true) }
}

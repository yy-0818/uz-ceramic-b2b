import { onScopeDispose, ref } from 'vue'

// Preview buttons and sort handles use the same source indexes. Only a long
// press starts a touch drag, so a regular tap can still select a position.
export function useShortcutDrag(move: (from: number, to: number) => void) {
  const source = ref<number>()
  const target = ref<number>()
  let hold: ReturnType<typeof setTimeout> | undefined
  let touch: { id: number; x: number; y: number } | undefined
  let suppressUntil = 0

  function clear() {
    clearTimeout(hold)
    touch = undefined
    source.value = target.value = undefined
  }
  onScopeDispose(clear)

  function start(event: DragEvent, index: number) {
    if (touch) {
      event.preventDefault()
      return
    }
    source.value = index
    event.dataTransfer?.setData('application/x-tileport-shortcut', String(index))
  }
  function over(event: DragEvent, index: number) {
    if (source.value === undefined) return
    event.preventDefault()
    target.value = index
  }
  function drop(index: number | undefined) {
    const from = source.value
    clear()
    if (from !== undefined && index !== undefined && from !== index) move(from, index)
  }

  function press(event: PointerEvent, index: number) {
    if (event.pointerType === 'mouse' || !event.isPrimary) return
    clear()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY }
    hold = setTimeout(() => {
      source.value = index
    }, 300)
  }
  function hit(event: PointerEvent) {
    const node = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-pin],[data-slot]')
    if (node && (event.currentTarget as HTMLElement).closest('section')?.contains(node))
      return Number(node.dataset.pin ?? node.dataset.slot)
  }
  function track(event: PointerEvent) {
    if (!touch || touch.id !== event.pointerId) return
    if (source.value !== undefined) target.value = hit(event)
    else if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10) clearTimeout(hold)
  }
  function release(event: PointerEvent) {
    if (touch?.id !== event.pointerId) return
    if (source.value !== undefined || Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10)
      suppressUntil = event.timeStamp + 450
    drop(hit(event))
  }
  function cancelPress(event: PointerEvent) {
    // A native mouse drag also dispatches pointercancel after dragstart.
    if (touch?.id === event.pointerId) clear()
  }
  function ignoreClick(event: MouseEvent) {
    return event.detail !== 0 && event.timeStamp < suppressUntil
  }
  return { source, target, clear, start, over, drop, press, track, release, cancelPress, ignoreClick }
}

import { onMounted, onBeforeUnmount } from 'vue'
// A hidden tab should never keep requesting the directory.
export function useLedgerRefresh(refresh: () => void) {
  let timer: number,
    last = Date.now()
  function resume() {
    if (document.hidden || Date.now() - last < 30000) return
    last = Date.now()
    refresh()
  }
  onMounted(() => {
    timer = window.setInterval(resume, 120000)
    document.addEventListener('visibilitychange', resume)
  })
  onBeforeUnmount(() => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', resume)
  })
}

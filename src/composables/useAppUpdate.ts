import { onMounted, onBeforeUnmount } from 'vue'

export function useAppUpdate(
  currentVersion = import.meta.env.APP_VERSION,
  enabled = import.meta.env.PROD,
  reload = () => window.location.reload(),
) {
  const reloadKey = 'app:auto-update-version'
  let refreshing = false
  let timer: ReturnType<typeof setInterval> | undefined
  let request: AbortController | undefined
  let stopped = false

  async function check() {
    if (stopped || refreshing || request || document.visibilityState === 'hidden' || !navigator.onLine) return
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!response.ok) return
      const data: unknown = await response.json()
      const version = (data as { version?: unknown } | null)?.version
      if (!stopped && typeof version === 'string' && version.trim()) {
        if (version === currentVersion) {
          sessionStorage.removeItem(reloadKey)
        } else if (sessionStorage.getItem(reloadKey) !== version) {
          // A stale HTML response must not cause a reload loop.
          sessionStorage.setItem(reloadKey, version)
          refreshing = true
          reload()
        }
      }
    } catch {
      // Offline, deployment errors and cancelled requests must not interrupt work.
    } finally {
      clearTimeout(timeout)
      if (request === controller) request = undefined
    }
  }

  onMounted(() => {
    if (!enabled) return
    void check()
    timer = setInterval(() => void check(), 60_000)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
  })
  onBeforeUnmount(() => {
    stopped = true
    clearInterval(timer)
    request?.abort()
    window.removeEventListener('focus', check)
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  })
}

import { onUnmounted, watch } from 'vue'
import { useAuth } from './useAuth'
import { memberControl } from '@/lib/members'
export function useOrderUpdates(order: () => string | undefined, refresh: () => Promise<void>) {
  const login = useAuth()
  let version: string | undefined
  let pending = false
  let disposed = false
  async function check() {
    if (pending || document.hidden || login.role.value !== 'customer' || login.account.value?.parent_id) return
    pending = true
    const id = order()
    try {
      const next = await memberControl<string>('version', id)
      if (disposed || order() !== id || typeof next !== 'string') return
      if (version !== undefined && version !== next) await refresh()
      version = next
    } catch {
      /* Keep the current view and retry after reconnect. */
    } finally {
      pending = false
    }
  }
  watch(
    order,
    () => {
      version = undefined
      void check()
    },
    { immediate: true },
  )
  const timer = window.setInterval(check, 8000)
  document.addEventListener('visibilitychange', check)
  onUnmounted(() => {
    disposed = true
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
  })
}

import { watch } from 'vue'
import { getAuthState, refreshStaffAccess } from './useAuth'
import { supabase } from '@/lib/supabase'

// One subscription per signed-in browser tab, independent of the current route.
export function useLiveStaffAccess() {
  const { appUser } = getAuthState()
  watch(
    () => {
      const user = appUser.value
      return user && (user.role === 'admin' || user.role === 'guest') ? user.id : null
    },
    (id, _, cleanup) => {
      if (!id) return
      let stopped = false
      let pending: AbortController | undefined
      let connected = false
      let lastRead = 0
      const refresh = async () => {
        if (stopped) return
        pending?.abort()
        const controller = new AbortController()
        pending = controller
        const timeout = setTimeout(() => controller.abort(), 10000)
        try {
          await refreshStaffAccess(id, controller.signal)
          if (pending === controller) lastRead = controller.signal.aborted ? 0 : Date.now()
        } catch {
          // Retry on the next fallback tick without treating network failure as a revocation.
          if (pending === controller) lastRead = 0
        } finally {
          clearTimeout(timeout)
          if (pending === controller) pending = undefined
        }
      }
      const resume = () => {
        if (!document.hidden && !pending) void refresh()
      }
      const channel = supabase
        .channel('staff-access:' + id)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'staff_access_revision', filter: 'user_id=eq.' + id },
          () => void refresh(),
        )
        .subscribe((status) => {
          connected = status === 'SUBSCRIBED'
          if (connected) void refresh()
        })
      const timer = setInterval(() => {
        if (!connected || Date.now() - lastRead >= 30000) resume()
      }, 5000)
      window.addEventListener('focus', resume)
      window.addEventListener('online', resume)
      window.addEventListener('pageshow', resume)
      document.addEventListener('visibilitychange', resume)
      cleanup(() => {
        stopped = true
        pending?.abort()
        clearInterval(timer)
        window.removeEventListener('focus', resume)
        window.removeEventListener('online', resume)
        window.removeEventListener('pageshow', resume)
        document.removeEventListener('visibilitychange', resume)
        void supabase.removeChannel(channel)
      })
    },
    { immediate: true },
  )
}

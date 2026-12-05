import { useRouter } from 'vue-router'
import { getAuthState } from './useAuth'
import { homeByRole } from '@/router/navigation'

/** Use app history when available; direct links get a valid, permitted fallback. */
export function usePageBack(fallback?: string | (() => string)) {
  const router = useRouter()
  return () => {
    const role = getAuthState().appUser.value?.role
    const previous = window.history.state?.back
    if (typeof previous === 'string' && previous.startsWith('/') && !previous.startsWith('//')) {
      const target = router.resolve(previous)
      if (
        target.matched.length &&
        !target.meta.public &&
        target.path !== router.currentRoute.value.path &&
        (!target.meta.roles || (role && target.meta.roles.includes(role)))
      ) {
        router.back()
        return
      }
    }
    const parent = typeof fallback === 'function' ? fallback() : fallback
    void router.replace(parent ?? router.currentRoute.value.meta.parent ?? homeByRole(role))
  }
}

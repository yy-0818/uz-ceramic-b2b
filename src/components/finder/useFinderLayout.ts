import { computed } from 'vue'
import { useLocalStorage, useWindowSize } from '@vueuse/core'
import { useAuth } from '@/composables/useAuth'

// Both loading stages and the mounted finder must honour the same per-device preference.
export function useFinderLayout(uid: string) {
  const { width } = useWindowSize()
  const phone = computed(() => width.value < 768)
  const admin = useAuth().appUser.value?.role === 'admin'
  const key = 'finder:' + uid + ':'
  const mobileMode = useLocalStorage(key + 'phone', admin ? 'list' : 'grid')
  const desktopMode = useLocalStorage(key + 'desktop', admin ? 'table' : 'grid')
  const mode = computed({
    get: () => (phone.value ? mobileMode.value : desktopMode.value),
    set: (v: string) => {
      if (phone.value) mobileMode.value = v
      else desktopMode.value = v
    },
  })
  return { width, phone, mode }
}

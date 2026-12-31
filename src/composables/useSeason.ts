import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { seasonAt, seasonalIcon, seasonToneAt } from '@/lib/season'

const currentTime = shallowRef(new Date())
export const season = computed(() => seasonAt(currentTime.value))
export const seasonTone = computed(() => seasonToneAt(currentTime.value))
export const year = computed(() =>
  currentTime.value.toLocaleDateString('en', { timeZone: 'Asia/Tashkent', year: 'numeric' }),
)
export const brandIcon = computed(() => seasonalIcon(season.value))
export const snowy = computed(() => ['winter', 'new-year', 'spring-festival'].includes(season.value))

// One clock for the entire SPA, including tabs left open overnight or restored from bfcache.
export function useSeason() {
  let timer: number
  function refresh() {
    clearTimeout(timer)
    const now = new Date()
    currentTime.value = now
    document.documentElement.dataset.season = seasonTone.value
    // Midnight in Tashkent is 19:00 UTC.
    const next = new Date(now)
    next.setUTCHours(19, 0, 0, 0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1)
    timer = window.setTimeout(refresh, next.getTime() - now.getTime())
  }
  refresh()
  window.addEventListener('pageshow', refresh)
  document.addEventListener('visibilitychange', refresh)
  onUnmounted(() => {
    clearTimeout(timer)
    window.removeEventListener('pageshow', refresh)
    document.removeEventListener('visibilitychange', refresh)
  })
  watch(
    brandIcon,
    (src) => {
      for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"],link[rel="apple-touch-icon"]')) {
        link.href = link.rel === 'icon' ? src : seasonalIcon(season.value, 180)
      }
    },
    { immediate: true },
  )
}

/**
 * useTheme —— 全局深色/浅色模式
 *
 * 行为：
 * - 三态：'light' | 'dark'（用户显式选择）
 * - 持久化到 localStorage（key = 'app:theme'）
 * - 首次加载由 main.ts 调用 initTheme()（在 Vue 挂载前同步执行，避免 FOUC）
 *   后续所有组件共享同一个 module-level ref，无需重复 onMounted
 * - 通过在 <html> 上 toggle 'dark' class 触发 main.css 中已定义好的
 *   HSL tokens 切换；整个 UI 自动适配。
 *
 * 用法（仅在需要响应式主题状态时调用，ThemeToggle 需初始化，其他组件按需）：
 *   import { useTheme } from '@/composables/useTheme'
 *   const { theme, isDark, toggle, setTheme } = useTheme()
 */
import { ref, computed, nextTick, watch } from 'vue'

export type Theme = 'light' | 'dark'
const STORAGE_KEY = 'app:theme'
const DEFAULT_THEME: Theme = 'light'

const theme = ref<Theme>(DEFAULT_THEME)
let themeTransition: ViewTransition | undefined

function applyTheme(t: Theme) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (t === 'dark') root.classList.add('dark')
  else root.classList.remove('dark')
  root.style.colorScheme = t
}

function readStored(): Theme | null {
  if (typeof localStorage === 'undefined') return null
  const v = localStorage.getItem(STORAGE_KEY)
  return v === 'light' || v === 'dark' ? v : null
}

function persist(t: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, t)
  } catch {
    /* ignore */
  }
}

// 所有使用 useTheme() 的组件共享同一个 watcher
watch(theme, (t) => applyTheme(t))

export function useTheme() {
  const isDark = computed(() => theme.value === 'dark')

  const setTheme = (t: Theme) => {
    theme.value = t
    persist(t)
  }

  const toggle = async (event?: MouseEvent) => {
    if (themeTransition) return
    const target = theme.value === 'dark' ? 'light' : 'dark'
    const trigger = event?.currentTarget
    if (
      typeof document === 'undefined' ||
      !document.startViewTransition ||
      !(trigger instanceof HTMLElement) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setTheme(target)
      return
    }

    const bounds = trigger.getBoundingClientRect()
    const x = event?.detail ? event.clientX : bounds.left + bounds.width / 2
    const y = event?.detail ? event.clientY : bounds.top + bounds.height / 2
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    const root = document.documentElement
    root.classList.add('theme-transition')
    const transition = document.startViewTransition(async () => {
      setTheme(target)
      await nextTick()
    })
    themeTransition = transition

    try {
      await transition.ready
      root.animate(
        {
          clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
        },
        {
          duration: 500,
          easing: 'cubic-bezier(0.25, 0, 0.2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      )
    } catch {
      transition.skipTransition()
    } finally {
      await transition.finished.finally(() => {
        themeTransition = undefined
        root.classList.remove('theme-transition')
      })
    }
  }

  return { theme, isDark, setTheme, toggle }
}

/** 供 main.ts 在挂载前同步初始化，避免页面 FOUC（白闪） */
export function initTheme() {
  if (typeof document === 'undefined') return
  const stored = readStored()
  const t = stored ?? DEFAULT_THEME
  theme.value = t
  applyTheme(t)
}

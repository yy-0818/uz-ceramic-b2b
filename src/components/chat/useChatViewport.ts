import { onBeforeUnmount, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'

export function useChatViewport(desk: Ref<HTMLElement | undefined>) {
  const viewport = window.visualViewport
  if (!viewport) return
  let origin: { width: number; height: number; x: number; y: number } | undefined
  let panel: HTMLElement | undefined
  let timer: number | undefined

  function restore() {
    if (!panel) return
    panel.removeAttribute('data-chat-keyboard')
    panel.style.removeProperty('--chat-top')
    panel.style.removeProperty('--chat-height')
    panel = undefined
    if (origin) window.scrollTo({ left: origin.x, top: origin.y, behavior: 'instant' })
  }

  const fit = () => {
    if (!origin || !desk.value) return
    if (origin.width !== window.innerWidth) {
      origin.width = window.innerWidth
      origin.height = viewport.height
    }
    if (viewport.scale !== 1 || Math.max(origin.height, window.innerHeight) - viewport.height < 100) {
      restore()
      return
    }
    panel = desk.value.closest<HTMLElement>('#global-chat-panel') ?? desk.value
    panel.setAttribute('data-chat-keyboard', '')
    panel.style.setProperty('--chat-top', viewport.offsetTop + 'px')
    panel.style.setProperty('--chat-height', viewport.height + 'px')
  }
  useEventListener(desk, 'focusin', (event) => {
    if (!(event.target instanceof HTMLElement && event.target.matches('input, textarea'))) return
    if (!window.matchMedia('(max-width: 767px), (pointer: coarse)').matches) return
    clearTimeout(timer)
    origin ??= { width: window.innerWidth, height: viewport.height, x: window.scrollX, y: window.scrollY }
    fit()
  })
  useEventListener(desk, 'focusout', () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      restore()
      origin = undefined
    }, 350)
  })
  useEventListener(viewport, ['resize', 'scroll'], fit)
  useEventListener(window, 'resize', fit)
  onBeforeUnmount(() => {
    clearTimeout(timer)
    restore()
  })
}

import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { initializeLocale, i18n, useI18n, setLocale } from './lib/i18n'
import { initSentry } from './lib/sentry'
import { initTheme } from './composables/useTheme'
import { registerPermissionDirective } from './directives/permission'

import './assets/main.css'
import './assets/season.css'
import './assets/loading.css'

// Safari can ignore viewport scale limits for native pinch gestures.
document.addEventListener(
  'gesturestart',
  (event) => {
    if (window.matchMedia('(pointer: coarse)').matches) event.preventDefault()
  },
  { passive: false },
)

// 同步初始化主题：必须在 mount 前，避免首屏白闪
initTheme()

const app = createApp(App)

app.config.globalProperties.$t = i18n.global.t
app.config.globalProperties.$i18n = i18n
app.config.globalProperties.$setLocale = setLocale
app.config.globalProperties.$useI18n = useI18n

// Monitoring must never hold up the first navigation.
void initSentry({ app, router })
const languageReady = initializeLocale()
app.use(router)
registerPermissionDirective(app)

// Keep the HTML shell through session restoration and lazy route imports.
void Promise.all([languageReady, router.isReady()])
  .then(() => {
    app.mount('#app')
    const shell = document.getElementById('startup')
    shell?.dispatchEvent(new Event('startup-ready'))
    shell?.remove()
  })
  .catch((error) => {
    document.getElementById('startup')?.dispatchEvent(new Event('startup-failed'))
    console.error('[startup] Initial navigation failed', error)
  })

// PWA: 注册 service worker（仅生产 + 浏览器支持）
if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => {
      // 不要 throw — PWA 是可选的，失败也不影响主业务
      console.warn('[pwa] sw register failed', e)
    })
  })
}

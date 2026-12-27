/**
 * 轻量 Service Worker —— PWA 离线 shell + 静态资源缓存
 *
 * 策略：
 *   - HTML（/）：network-first（让用户看到最新版本，离线时降级到 cache）
 *   - 静态资源（/assets/, 图标）：
 *       cache-first（命中即返回）
 *   - API（/rest/, /auth/, /functions/）：永远不缓存
 *
 * 注意：
 *   - 部署新版本时 SW 检测到 hash 改变，会自动更新
 *   - 用户刷新页面后拿到新 assets
 */
const SW_VERSION = 'v3'
const STATIC_CACHE = `static-${SW_VERSION}`
const HTML_CACHE = `html-${SW_VERSION}`

const ALLOW_STATIC = /\/icon-.*\.png$|^\/favicon/

// 静态资源 → cache-first
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  // 只处理同源
  if (url.origin !== self.location.origin) return
  // 不缓存 API
  if (url.pathname.includes('/rest/') || url.pathname.includes('/auth/') || url.pathname.includes('/functions/')) return

  // Revalidate the stable manifest URL so the previous season cannot stick in cache.
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(manifestFirst(req))
    return
  }

  // 静态资源
  if (ALLOW_STATIC.test(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(STATIC_CACHE, req))
    return
  }

  if (req.mode === 'navigate') event.respondWith(networkFirst(HTML_CACHE, req))
})

async function manifestFirst(req) {
  const cache = await caches.open(STATIC_CACHE)
  try {
    const resp = await fetch(req, { cache: 'no-cache' })
    if (resp.ok && /application\/(manifest\+)?json/i.test(resp.headers.get('content-type') ?? '')) {
      await cache.put(req, resp.clone())
      return resp
    }
    return (await cache.match(req)) || resp
  } catch {
    return (await cache.match(req)) || new Response('Offline', { status: 503 })
  }
}

async function cacheFirst(cacheName, req) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(req)
  if (hit) return hit
  try {
    const resp = await fetch(req)
    const isBundle = new URL(req.url).pathname.startsWith('/assets/')
    const isHtml = /^text\/html\b/i.test(resp.headers.get('content-type') ?? '')
    if (isBundle && isHtml) return new Response('Asset not found', { status: 404 })
    if (resp.ok) await cache.put(req, resp.clone())
    return resp
  } catch (e) {
    return new Response('Offline', { status: 503 })
  }
}

async function networkFirst(cacheName, req) {
  const cache = await caches.open(cacheName)
  try {
    const resp = await fetch(req, { cache: 'no-cache' })
    if (resp.ok) {
      // 只缓存首页的 HTML（其它路由的 HTML 实际都一样）
      await cache.put('/', resp.clone())
    }
    return resp
  } catch (e) {
    const hit = await cache.match('/')
    if (hit) return hit
    return new Response(
      `<!doctype html><html><body><h1>TilePort</h1>
       <p>当前离线，且未缓存。可尝试刷新或检查网络。</p>
       </body></html>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  }
}

// install: 立刻生效（跳过 waiting）
self.addEventListener('install', (event) => {
  self.skipWaiting()
})

// activate: 接管页面
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // 清理旧版本 cache
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((k) => /^(static|html)-v\d+$/.test(k) && k !== STATIC_CACHE && k !== HTML_CACHE)
          .map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})

// Push contains no customer names, amounts or conversation text.
self.addEventListener('push', (event) => {
  const { body, link, tag } = event.data?.json() ?? {}
  event.waitUntil(
    self.registration.showNotification('TilePort', {
      body,
      tag,
      icon: '/icon-192.png',
      data: { link },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data?.link
  const target = new URL('/notifications', self.location.origin)
  if (
    typeof path === 'string' &&
    /^\/(chat\?room=[a-z0-9:-]+|orders\/[a-f0-9-]+|receipts\?[a-z0-9&=.-]+)$/i.test(path)
  ) {
    target.href = self.location.origin + path
  }
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window' })
      const tab = tabs.find((client) => client.url === target.href)
      if (tab) return tab.focus()
      return self.clients.openWindow(target.href)
    })(),
  )
})

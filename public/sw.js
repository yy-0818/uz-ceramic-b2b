/**
 * 轻量 Service Worker —— PWA 离线 shell + 静态资源缓存
 *
 * 策略：
 *   - HTML（/）：network-first（让用户看到最新版本，离线时降级到 cache）
 *   - 安装清单、固定路径图标：校验线上版本，离线用上一次成功结果
 *   - 静态资源（/assets/）：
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

const BRAND_ICON = /^\/icon-[\w-]+\.(png|svg)$/

// 静态资源 → cache-first
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  // 只处理同源
  if (url.origin !== self.location.origin) return
  // 不缓存 API
  if (url.pathname.includes('/rest/') || url.pathname.includes('/auth/') || url.pathname.includes('/functions/')) return

  // Branding uses stable URLs. Revalidate without deleting the offline shell or hashed bundles.
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(revalidate(event, /application\/(manifest\+)?json/i))
    return
  }
  if (BRAND_ICON.test(url.pathname)) {
    event.respondWith(revalidate(event, /^image\/(png|svg\+xml)\b/i))
    return
  }

  // 静态资源
  if (url.pathname.startsWith('/favicon') || url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(event))
    return
  }

  if (req.mode === 'navigate') event.respondWith(networkFirst(event))
})

// Storage is optional. On mobile a busy/disabled CacheStorage must not block
// every module in a new deployment, or turn a usable response into a 503.
async function cached(name, key) {
  let timer
  try {
    return await Promise.race([
      caches.open(name).then((cache) => cache.match(key)),
      new Promise((resolve) => { timer = setTimeout(resolve, 350) }),
    ])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

function save(event, name, key, response) {
  // Clone before returning the live stream. Only the worker waits for the write.
  const copy = response.clone()
  event.waitUntil(
    Promise.resolve().then(() => caches.open(name)).then((cache) => cache.put(key, copy)).catch(() => {}),
  )
}

async function revalidate(event, type) {
  const req = event.request
  try {
    const resp = await fetch(req, { cache: 'no-cache' })
    if (resp.ok && type.test(resp.headers.get('content-type') ?? '')) {
      save(event, STATIC_CACHE, req, resp)
      return resp
    }
    return (await cached(STATIC_CACHE, req)) || resp
  } catch {
    return (await cached(STATIC_CACHE, req)) || new Response('Offline', { status: 503 })
  }
}

async function cacheFirst(event) {
  const req = event.request
  const hit = await cached(STATIC_CACHE, req)
  if (hit) return hit
  try {
    const resp = await fetch(req)
    const isBundle = new URL(req.url).pathname.startsWith('/assets/')
    const isHtml = /^text\/html\b/i.test(resp.headers.get('content-type') ?? '')
    if (isBundle && isHtml) return new Response('Asset not found', { status: 404 })
    if (resp.ok) save(event, STATIC_CACHE, req, resp)
    return resp
  } catch {
    return new Response('Offline', { status: 503 })
  }
}

async function networkFirst(event) {
  try {
    const resp = await fetch(event.request, { cache: 'no-cache' })
    if (resp.ok && /^text\/html\b/i.test(resp.headers.get('content-type') ?? '')) {
      save(event, HTML_CACHE, '/', resp)
    }
    return resp
  } catch {
    const hit = await cached(HTML_CACHE, '/')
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
      const keys = await caches.keys().catch(() => [])
      await Promise.all(
        keys
          .filter((k) => /^(static|html)-v\d+$/.test(k) && k !== STATIC_CACHE && k !== HTML_CACHE)
          .map((k) => caches.delete(k).catch(() => false)),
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

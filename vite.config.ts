import { defineConfig, type Connect, type IndexHtmlTransformContext } from 'vite'
import manifestResponse, { config as manifestRoute } from './middleware'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// Use the same installation metadata in local development and production.
function serveManifest({ middlewares }: { middlewares: Connect.Server }) {
  middlewares.use(manifestRoute.matcher, async (_req, res) => {
    const response = manifestResponse()
    response.headers.forEach((value, key) => res.setHeader(key, value))
    res.end(await response.text())
  })
}

// Follow static imports only. The HTML entry already preloads its own dependencies.
function loginAssets(bundle: NonNullable<IndexHtmlTransformContext['bundle']>) {
  const visited = new Set<string>()
  const modules: string[] = []
  const styles = new Set<string>()
  const hero: Record<string, string> = {}
  function visit(file: string, preload: boolean) {
    const chunk = bundle[file]
    if (chunk?.type !== 'chunk' || visited.has(file)) return
    visited.add(file)
    if (preload) {
      modules.push('/' + file)
      chunk.viteMetadata?.importedCss.forEach((css) => styles.add('/' + css))
    }
    for (const dependency of chunk.imports) visit(dependency, preload)
  }
  let login: string | undefined
  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk') {
      if (item.isEntry) {
        // Vite's dynamic-import helper looks for a link, not the entry script.
        // Mark it up front so WebKit doesn't fetch it a second time with the tile module.
        if (item.facadeModuleId?.endsWith('/index.html')) modules.push('/' + item.fileName)
        visit(item.fileName, false)
      }
      if (item.facadeModuleId?.endsWith('/src/views/auth/LoginPage.vue')) login = item.fileName
    } else {
      for (const name of item.originalFileNames) {
        const width = name.match(/(?:^|\/)src\/assets\/auth\/12J010400001372-(512|1024)\.webp$/)?.[1]
        if (width) hero[width] = '/' + item.fileName
      }
    }
  }
  if (login) visit(login, true)
  return { modules, styles: [...styles], hero }
}

let authUrl: string | undefined
const appVersion = randomUUID()

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'seasonal-manifest',
      configureServer: serveManifest,
      configurePreviewServer: serveManifest,
      async generateBundle() {
        // Fallback for static hosts without Vercel middleware.
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: await manifestResponse().text() })
      },
    },
    {
      name: 'auth-preconnect',
      transformIndexHtml() {
        const url = authUrl
        if (!url || !/^https?:/.test(url)) return []
        return [
          {
            tag: 'link',
            attrs: { rel: 'preconnect', href: new URL(url).origin, crossorigin: 'anonymous' },
            injectTo: 'head-prepend',
          },
        ]
      },
      configResolved(config) {
        authUrl = config.env.VITE_SUPABASE_URL
      },
    },
    {
      name: 'paint-startup-before-styles',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html, { bundle }) {
          // Start the selected dictionary alongside the entry script.
          const dictionaries: Record<string, string> = {}
          for (const chunk of Object.values(bundle ?? {})) {
            if (chunk.type !== 'chunk') continue
            const lang = chunk.facadeModuleId?.match(/\/src\/locales\/(ru|uz|zh|en)\.ts$/)?.[1]
            if (lang) dictionaries[lang] = '/' + chunk.fileName
          }
          html = html.replace('/* locale-assets */ {}', JSON.stringify(dictionaries))
          if (bundle) html = html.replace('/* login-assets */ {}', JSON.stringify(loginAssets(bundle)))
          // Vite places entry CSS in the head, blocking even the inline startup screen.
          const styles = html.match(/<link rel="stylesheet"[^>]*>/g)
          const mount = '<div id="app">'
          if (!styles || !html.includes(mount)) return html
          return styles.reduce((page, tag) => page.replace(tag, ''), html).replace(mount, styles.join('') + mount)
        },
      },
    },
    {
      name: 'app-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: appVersion }) })
      },
    },
  ],
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(appVersion) },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: { port: 5173, host: true },
  build: {
    rollupOptions: {
      output: {
        // Merge tiny shared modules (especially icons) without eagerly loading entire feature bundles.
        experimentalMinChunkSize: 2 * 1024,
        manualChunks(id) {
          // Keep dictionary facades stable for the single-language preload above.
          const locale = id.match(/\/src\/locales\/(zh|ru|en|uz)\.ts$/)
          if (locale) return locale[1]
          if (id.includes('/node_modules/@supabase/')) return 'supabase'
        },
      },
    },
    // 生成 source map for 生产 Sentry 反混淆
    // 注：vite build 默认开启 sourcemap（hidden: false => inline=false, generatate=true）
    // 用 'hidden' 让最终 bundle 不带 //# sourceMappingURL 注释（隐私）
    // Sentry 仍然可以通过 .map 文件上传到 sentry.io 用
    sourcemap: process.env.NODE_ENV === 'production' ? 'hidden' : true,
  },
})

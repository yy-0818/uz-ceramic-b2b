import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const appVersion = randomUUID()

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'paint-startup-before-styles',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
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
        manualChunks(id) {
          if (id.includes('/node_modules/@supabase/')) return 'supabase'
          if (id.includes('/src/locales/')) return 'translations'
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

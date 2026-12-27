import manifest from './manifest.json' with { type: 'json' }
import { seasonAt, seasonalIcon } from './src/lib/season.js'

// Preserve the URL used by existing installations, including checks without a page or service worker.
export const config = { matcher: '/manifest.webmanifest', runtime: 'nodejs' }

export default function middleware() {
  const season = seasonAt(new Date())
  const icons = manifest.icons.map((icon) => ({
    ...icon,
    src: seasonalIcon(season, icon.sizes === '512x512' ? 512 : 192),
  }))
  return new Response(JSON.stringify({ ...manifest, icons }), {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  })
}

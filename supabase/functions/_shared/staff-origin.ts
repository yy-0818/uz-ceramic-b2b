// Vite may choose a different port when its default port is occupied.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function staffOriginAllowed(origin: string): boolean {
  if (!origin) return false
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    if (url.username || url.password) return false
    return LOOPBACK_HOSTS.has(url.hostname) || url.hostname.endsWith('.vercel.app')
  } catch {
    return false
  }
}

import { readPlan, type Plan } from './roomPlan'
import type { Sample, Elevation } from './facade'

// Only public product textures are portable. Never load a URL supplied by a viewer.
const bucket =
  (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '') + '/storage/v1/object/public/product-images/'
export type Snapshot = {
  main: Sample
  accent?: Sample
  light: number
  view: '3D' | Elevation
}

function material(s: Sample): Sample | undefined {
  if (!s || typeof s.url !== 'string') return
  const path = s.url.startsWith(bucket) ? s.url.slice(bucket.length) : ''
  if (
    !/^\/showroom\/[\w-]+\.webp$/.test(s.url) &&
    (!/^[\w/-]+\.(webp|png|jpe?g|avif)$/i.test(path) || !bucket.startsWith('http'))
  )
    return
  if (s.finish !== undefined && !['glossy', 'satin', 'matte'].includes(s.finish)) return
  const size = s.size
  if (
    size !== undefined &&
    (!size || ![size.width, size.height].every((n) => Number.isFinite(n) && n >= 50 && n <= 6000))
  )
    return
  return { url: s.url, finish: s.finish, size: size && { width: size.width, height: size.height } }
}

export function sharedShowroom(raw: unknown): (Plan & Snapshot) | undefined {
  if (typeof raw !== 'string') return
  const plan = readPlan(raw)
  if (!plan) return
  const data: Snapshot = JSON.parse(raw)
  const main = material(data.main)
  const accent = plan.wall && data.accent ? material(data.accent) : undefined
  if (
    !main ||
    (plan.wall && !accent) ||
    ![0, 1, 2].includes(data.light) ||
    !['3D', 'front', 'rear', 'lobby'].includes(data.view)
  )
    return
  return { ...plan, main, accent, light: data.light, view: data.view }
}

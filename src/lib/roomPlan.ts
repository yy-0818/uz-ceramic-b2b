import { defaultPaving, type ShowroomLayout } from './tilePreviewFaces'
export const spaces = ['living', 'bedroom', 'kitchen', 'bath', 'shop', 'terrace', 'facade'] as const
export type Space = Exclude<(typeof spaces)[number], 'facade'>
export const defaults = { length: 5, width: 4, height: 2.8, loss: 8, openings: 0 }
export type Measure = typeof defaults
export const patioViews = ['garden', 'steps', 'paving'] as const
export type PatioView = (typeof patioViews)[number]
export function patioStairs(length: number) {
  return {
    width: Math.min(4.8, length * 0.72),
    landingWidth: length + 1,
    landingDepth: 2.8,
    run: 0.35,
    rise: 0.16,
    count: 3,
  }
}
export type Plan = {
  light?: number
  patioView?: PatioView
  floor: string
  wall: string
  space: (typeof spaces)[number]
  measure: Measure
  split: ShowroomLayout
}
export function areas(m: Measure, space?: Plan['space']) {
  if (
    !Object.values(m).every(Number.isFinite) ||
    Math.min(m.width, m.length, m.height) <= 0 ||
    Math.max(m.width, m.length, m.height) > 1000 ||
    m.loss < 0 ||
    m.loss > 100 ||
    m.openings < 0
  )
    return
  const wall = (space === 'terrace' ? m.length : 2 * (m.length + m.width)) * m.height - m.openings
  if (wall < 0) return
  const stairs = patioStairs(m.length)
  const extra =
    space === 'terrace' ? stairs.width * stairs.run * stairs.count + stairs.landingWidth * stairs.landingDepth : 0
  return { floor: m.length * m.width + extra, wall }
}
export function cartons(area: number, loss: number, rate: number) {
  if (
    !(rate > 0) ||
    !Number.isFinite(rate) ||
    !Number.isFinite(area) ||
    area <= 0 ||
    !Number.isFinite(loss) ||
    loss < 0
  )
    return 0
  return Math.ceil((area * (100 + loss)) / (100 * rate) - 1e-9)
}
export function readPlan(raw: string): Plan | undefined {
  try {
    if (raw.length > 2400) return
    const { floor, wall, space, measure, split, patioView, light } = JSON.parse(raw)
    if (typeof floor !== 'string' || !floor || typeof wall !== 'string' || !spaces.includes(space)) return
    const { length, width, height, loss, openings } = measure
    const m = { length, width, height, loss, openings }
    if (!areas(m, space)) return
    const { columns, rows } = split
    if (![columns, rows].every((n) => Number.isInteger(n) && n >= 0 && n <= 9)) return
    const {
      patternSeed = 0,
      gap,
      grout,
      staggered,
      reflection,
      cropX,
      cropY,
      cropZoom,
      size,
    } = split.settings ?? defaultPaving
    if (
      !Number.isSafeInteger(patternSeed) ||
      patternSeed < 0 ||
      patternSeed > 0x7fffffff ||
      ![gap, cropX, cropY, cropZoom].every(Number.isFinite) ||
      gap < 0 ||
      gap > 8 ||
      cropX < 0 ||
      cropX > 100 ||
      cropY < 0 ||
      cropY > 100 ||
      cropZoom < 1 ||
      cropZoom > 10 ||
      typeof grout !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(grout)
    )
      return
    if (size && ![size.width, size.height].every((n) => Number.isFinite(n) && n >= 50 && n <= 6000)) return
    return {
      ...([0, 1, 2].includes(light) ? { light } : {}),
      ...(space === 'terrace' && patioViews.includes(patioView) ? { patioView } : {}),
      floor,
      wall,
      space,
      measure: m,
      split: {
        columns,
        rows,
        settings: {
          gap,
          grout,
          patternSeed,
          staggered: !!staggered,
          reflection: !!reflection,
          cropX,
          cropY,
          cropZoom,
          size: size ? { width: size.width, height: size.height } : undefined,
        },
      },
    }
  } catch {
    return
  }
}
export type Point = { x: number; y: number }
// Project a unit rectangle onto four clockwise corners, with no folds.
export function projection(points: Point[], w: number, h: number) {
  if (!w || !h || points.length !== 4) return
  const corners = points.map((p) => ({ x: p.x * w, y: p.y * h }))
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4],
      c = corners[(i + 2) % 4]
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 1) return
  }
  const [a, b, c, d] = corners
  const x = b.x - c.x,
    y = b.y - c.y,
    u = d.x - c.x,
    v = d.y - c.y
  const s = a.x - b.x + c.x - d.x,
    t = a.y - b.y + c.y - d.y
  const g = (s * v - u * t) / (x * v - u * y),
    k = (x * t - s * y) / (x * v - u * y)
  return [
    (b.x - a.x + g * b.x) / w,
    (b.y - a.y + g * b.y) / w,
    0,
    g / w,
    (d.x - a.x + k * d.x) / h,
    (d.y - a.y + k * d.y) / h,
    0,
    k / h,
    0,
    0,
    1,
    0,
    a.x,
    a.y,
    0,
    1,
  ]
}

export type RoomSize = Pick<Measure, 'length' | 'width' | 'height'>
export function roomSize({ length, width, height }: RoomSize) {
  if (![length, width, height].every((n) => Number.isFinite(n) && n > 0 && n <= 1000)) return
  return { length, width, height }
}
// The back wall stays at z=-3 so fittings keep a fixed clearance from it.
export function roomBounds({ length, width, height }: RoomSize) {
  return { half: length / 2, front: width - 3, center: width / 2 - 3, top: height }
}

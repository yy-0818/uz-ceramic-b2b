import { describe, it, expect } from 'vitest'
import { roomBounds, roomSize, areas, cartons, defaults, projection, readPlan } from '../src/lib/roomPlan'
import { defaultPaving } from '../src/lib/tilePreviewFaces'
describe('showroom plans', () => {
  it('includes the lower landing and three tiled treads without counting the stone risers', () => {
    expect(areas({ ...defaults, openings: 2 }, 'terrace')).toEqual({ floor: 40.58, wall: 12 })
    expect(areas({ ...defaults, length: 8 }, 'terrace')?.floor).toBeCloseTo(32 + 4.8 * 1.05 + 9 * 2.8)
    expect(areas({ ...defaults, openings: 15 }, 'terrace')).toBeUndefined()
  })
  it('keeps metric room bounds anchored and ignores incomplete dimensions', () => {
    expect(roomBounds({ length: 6, width: 5, height: 3 })).toEqual({ half: 3, center: -0.5, front: 2, top: 3 })
    for (const length of [0, NaN, -1, 1001]) expect(roomSize({ ...defaults, length })).toBeUndefined()
  })
  it('deducts openings before waste and rounds whole cartons once', () => {
    const a = areas({ ...defaults, openings: 2.4 })!
    expect(a.wall).toBeCloseTo(48)
    expect(cartons(a.floor, 8, 1.44)).toBe(15)
    expect(cartons(a.wall, 8, 1.44)).toBe(36)
    expect(cartons(a.wall, 9, 1.44)).toBe(37)
    expect(cartons(a.floor, 8, 0)).toBe(0)
    expect(areas({ ...defaults, openings: 99 })).toBeUndefined()
  })
  it('preserves catalog settings and rejects broken links', () => {
    const plan = {
      space: 'shop',
      floor: 'a',
      wall: 'b',
      measure: defaults,
      split: { rows: 2, columns: 1, settings: { ...defaultPaving, patternSeed: 9321, staggered: true } },
    }
    expect(readPlan(JSON.stringify(plan))).toEqual(plan)
    for (const data of [
      { space: 'x' },
      { split: { ...plan.split, settings: { ...defaultPaving, patternSeed: -1 } } },
      { measure: { ...defaults, width: -1 } },
      { split: { columns: 999, rows: 1 } },
      { split: { ...plan.split, settings: { ...defaultPaving, grout: 'url(external)' } } },
    ])
      expect(readPlan(JSON.stringify({ ...plan, ...data }))).toBeUndefined()
    expect(readPlan('not-json')).toBeUndefined()
  })
  it('maps all four corners and rejects folds', () => {
    const points = [
      { x: 0.15, y: 0.2 },
      { x: 0.7, y: 0.3 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.8 },
    ]
    const m = projection(points, 400, 300)!
    ;[
      [0, 0],
      [400, 0],
      [400, 300],
      [0, 300],
    ].forEach(([x, y], i) => {
      const z = m[3] * x + m[7] * y + 1
      expect((m[0] * x + m[4] * y + m[12]) / z).toBeCloseTo(points[i].x * 400)
      expect((m[1] * x + m[5] * y + m[13]) / z).toBeCloseTo(points[i].y * 300)
    })
    expect(projection(points.reverse(), 400, 300)).toBeUndefined()
  })
})

import { expect, it } from 'vitest'
import { suggestShades } from '@/components/finder/tools'

const shades = [
  { color_code: 'D1', available: 4 },
  { color_code: 'D2', available: 40 },
  { color_code: '', available: 20 },
  { color_code: 'D3', available: 0 },
]

it('uses the fewest shades when mixing is allowed and does not reorder the catalog', () => {
  expect(suggestShades(shades, 15)).toEqual({ lines: [{ code: 'D2', boxes: 15 }], missing: 0 })
  expect(suggestShades(shades, 43)).toEqual({
    lines: [
      { code: 'D2', boxes: 40 },
      { code: '', boxes: 3 },
    ],
    missing: 0,
  })
  expect(shades[0].color_code).toBe('D1')
})

it('never swaps a specific shade or suggests a partial order when stock changes', () => {
  expect(suggestShades(shades, 5, 'D1')).toEqual({ lines: [], missing: 1 })
  expect(suggestShades(shades, 5, 'D3')).toEqual({ lines: [], missing: 5 })
  expect(suggestShades(shades, 21, '')).toEqual({ lines: [], missing: 1 })
  expect(suggestShades(shades, 70)).toEqual({ lines: [], missing: 6 })
})

it('rejects invalid quantities rather than rounding or ordering a negative amount', () => {
  for (const count of [0, -4, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(suggestShades(shades, count)).toEqual({ lines: [], missing: 0 })
  }
})

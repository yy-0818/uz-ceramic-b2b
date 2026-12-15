import { expect, it } from 'vitest'
import { finishes, surface } from '../src/lib/tileFinish'

it('uses the price product group before offline defaults and ignores treatment suffixes', () => {
  const groups = new Map([
    ['12J', '12柔光'],
    ['60P', '600哑光'],
    ['12M', '未分组'],
  ])
  expect(surface(' 12j;处理;5', groups)).toEqual({ finish: 'satin', span: 1200 })
  expect(surface('60P', groups)).toEqual({ finish: 'matte', span: 600 })
  expect(surface('12M', groups).finish).toBeUndefined()
  expect(surface('36E', groups).finish).toBeUndefined()
  expect(surface('12GL', groups).finish).toBe('matte')
  expect(surface('12G', groups).finish).toBe('glossy')
  expect(surface('60S；处理；5.5', groups).finish).toBe('glossy')
})
it('keeps matte reflections below satin and glossy', () => {
  expect(finishes.matte.roughness).toBeGreaterThan(finishes.satin.roughness)
  expect(finishes.satin.roughness).toBeGreaterThan(finishes.glossy.roughness)
  expect(finishes.matte.reflection).toBeLessThan(finishes.satin.reflection)
  expect(finishes.satin.reflection).toBeLessThan(finishes.glossy.reflection)
})

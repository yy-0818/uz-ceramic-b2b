import { expect, it } from 'vitest'
import { catalogCategoryLabel } from '../src/lib/catalogCategoryLabel'

it.each([
  ['12S;处理;6.5', '12S;处理'],
  ['12J;处理;5', '12J;处理'],
  ['12S；处理； ６．５；', '12S；处理'],
  ['12F;6,5', '12F'],
  ['12F;3;6.5', '12F'],
  ['12DE', '12DE'],
  ['12F;A3', '12F;A3'],
])('formats category %s as %s', (raw, expected) => {
  expect(catalogCategoryLabel(raw)).toBe(expected)
})

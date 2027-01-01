import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getMobileNav, saveMobileNav } from '@/lib/mobileNav'

const defaults = ['/catalog', '/inventory', '/finance/balances']
const available = [...defaults, '/chat', '/orders', '/workspace']
const id = 'buyer'
const key = 'tileport:nav:' + id
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('preserves legacy ordering, removes duplicates and leaves the last slot for the workspace', () => {
  localStorage.setItem(key, JSON.stringify(['/workspace', '/x', '/chat', '/chat', ...defaults, '/orders']))
  expect(getMobileNav(id, defaults, available)).toEqual({ paths: ['/chat', ...defaults], showLabels: false })
})

it('does not freeze defaults or grant access when only changing labels', () => {
  saveMobileNav(id, undefined, true)
  const limited = ['/catalog', '/workspace']
  expect(getMobileNav(id, defaults, limited)).toEqual({ paths: ['/catalog'], showLabels: true })
  expect(getMobileNav(id, ['/orders'], available).paths).toEqual(['/orders'])
  expect(getMobileNav('other', defaults, available).showLabels).toBe(false)
  saveMobileNav(id, ['/inventory', '/orders', '/catalog'], false)
  expect(getMobileNav(id, defaults, limited).paths).toEqual(['/catalog'])
  saveMobileNav(id, undefined, true)
  expect(getMobileNav(id, defaults, available).paths).toEqual(['/inventory', '/orders', '/catalog'])
})

it('distinguishes clearing the bar from resetting it and tolerates a corrupt preference', () => {
  saveMobileNav(id, [], true)
  expect(getMobileNav(id, defaults, available)).toEqual({ paths: [], showLabels: true })
  saveMobileNav(id, null, false)
  expect(localStorage.getItem(key)).toBeNull()
  localStorage.setItem(key, '{')
  expect(getMobileNav(id, defaults, available)).toEqual({ paths: defaults, showLabels: false })
})

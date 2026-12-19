import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import type { UserRole } from '@/types/database'

const auth = vi.hoisted(() => ({
  uid: null as string | null,
  role: null as UserRole | null,
  superAdmin: false,
  ensure: vi.fn(async () => {}),
}))
vi.mock('@/composables/useAuth', () => ({
  ensureAuth: auth.ensure,
  getAuthState: () => ({
    authUser: { value: auth.uid ? { id: auth.uid } : null },
    appUser: { value: auth.role ? { id: auth.uid, role: auth.role, is_super_admin: auth.superAdmin } : null },
  }),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() } },
}))
import { createAppRouter } from '@/router'
import { loginRedirect } from '@/router/navigation'

describe('role-aware routing', () => {
  beforeEach(() => {
    auth.uid = 'user'
    auth.role = 'admin'
    auth.superAdmin = false
    auth.ensure.mockClear()
  })

  it.each([
    ['admin', '/admin/products'],
    ['guest', '/guest/products'],
    ['customer', '/catalog'],
    ['fin_customer', '/catalog'],
  ] as [UserRole, string][])('lands %s on %s and resolves forbidden pages without looping', async (role, home) => {
    auth.role = role
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    expect(router.currentRoute.value.path).toBe(home)
    await router.push('/admin/staff')
    expect(router.currentRoute.value.path).toBe(role === 'admin' ? '/settings' : home)
  })

  it('allows guest browsing and blocks sensitive deep links', async () => {
    auth.role = 'guest'
    const router = createAppRouter(createMemoryHistory())
    for (const path of ['/catalog', '/inventory', '/guest/products']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe(path)
    }
    for (const path of [
      '/orders',
      '/orders/123',
      '/checkout',
      '/prices',
      '/finance',
      '/admin/products',
      '/settings/permissions',
    ]) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/guest/products')
    }
  })
  it('allows the super administrator to access staff management', async () => {
    auth.superAdmin = true
    const router = createAppRouter(createMemoryHistory())
    await router.push('/admin/staff')
    expect(router.currentRoute.value.path).toBe('/settings/staff')
  })

  it('preserves a protected deep link for login and supports the legacy /admin URL', async () => {
    const router = createAppRouter(createMemoryHistory())
    auth.uid = null
    auth.role = null
    await router.push('/orders/abc?source=chat')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/orders/abc?source=chat')
    auth.uid = 'admin'
    auth.role = 'admin'
    await router.push('/admin')
    expect(router.currentRoute.value.path).toBe('/admin/products')
  })

  it('allows explicit catalog access for admins and keeps recovery routes public', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/catalog')
    expect(router.currentRoute.value.path).toBe('/catalog')
    auth.ensure.mockClear()
    auth.uid = null
    auth.role = null
    await router.push('/reset-password')
    expect(router.currentRoute.value.path).toBe('/reset-password')
    expect(auth.ensure).not.toHaveBeenCalled()
  })

  it('accepts an internal login return path and rejects invalid targets', () => {
    expect(loginRedirect('/orders/a?from=chat#items')).toBe('/orders/a?from=chat#items')
    for (const target of [
      undefined,
      ['/orders'],
      '//example.com',
      '/\\example.com',
      '/login',
      '/reset-password?token=x',
    ]) {
      expect(loginRedirect(target)).toBe('/')
    }
  })

  it('preserves a recovery token sent to the Site URL without requiring login', async () => {
    auth.uid = null
    auth.role = null
    const router = createAppRouter(createMemoryHistory())
    await router.push('/?token_hash=email-token&type=recovery')

    expect(router.currentRoute.value.path).toBe('/reset-password')
    expect(router.currentRoute.value.query).toEqual({ token_hash: 'email-token', type: 'recovery' })
    expect(auth.ensure).not.toHaveBeenCalled()
  })
})

it('redirects the retired review URL to orders without an audit route', async () => {
  auth.uid = 'admin'
  auth.role = 'admin'
  const router = createAppRouter(createMemoryHistory())
  expect(router.hasRoute('audit')).toBe(false)
  await router.push('/audit')
  expect(router.currentRoute.value.path).toBe('/orders')
})

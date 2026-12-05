import { afterEach, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'

afterEach(() => vi.unstubAllEnvs())

it('can resolve protected routes to login when Supabase has not been configured', async () => {
  vi.resetModules()
  vi.stubEnv('VITE_SUPABASE_URL', '')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
  const { bootstrapError, supabase } = await import('@/lib/supabase')
  expect(bootstrapError).toBeTruthy()
  const { data } = supabase.auth.onAuthStateChange(() => {})
  expect(data.subscription.unsubscribe).toBeTypeOf('function')
  const { createAppRouter } = await import('@/router')
  const router = createAppRouter(createMemoryHistory())
  await router.push('/orders/example')
  expect(router.currentRoute.value.path).toBe('/login')
  expect(router.currentRoute.value.query.redirect).toBe('/orders/example')
})

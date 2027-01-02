/* eslint-disable vue/one-component-per-file -- Tests exercise lifecycles across multiple consumers. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'

const mocks = vi.hoisted(() => ({
  currentSession: null as any,
  listeners: [] as ((event: string, session: any) => void)[],
  unsubscribe: vi.fn(),
  reset: vi.fn(),
  resetCart: vi.fn(),
  profile: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async () => ({ data: null, error: null }),
    functions: {
      invoke: async () => ({
        data: {
          accounts: [
            { id: `account-${mocks.currentSession?.user.id}`, account_name: 'Live customer', status: 'active' },
          ],
          retrieved_at: new Date().toISOString(),
        },
        error: null,
      }),
    },
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: (callback: any) => {
        mocks.listeners.push(callback)
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } }
      },
      signOut: mocks.signOut,
    },
    from: (table: string) => ({
      select: () => ({
        eq: (field: string, id: string) => ({
          single: async () =>
            table === 'users'
              ? mocks.profile(id)
              : { data: { id: field === 'user_id' ? `account-${id}` : id, account_name: 'Account' }, error: null },
        }),
      }),
    }),
  },
}))
vi.mock('@/lib/sentry', () => ({ setUserContext: vi.fn(), reportError: vi.fn() }))
vi.mock('@/composables/useOrders', () => ({ resetOrders: mocks.reset }))
vi.mock('@/composables/useProducts', () => ({ resetProducts: mocks.reset }))
vi.mock('@/composables/useAccountProducts', () => ({ resetAccountProducts: mocks.reset }))
vi.mock('@/composables/useAccounts', () => ({ resetAccounts: mocks.reset }))
vi.mock('@/composables/useFinance', () => ({ resetFinance: mocks.reset }))
vi.mock('@/composables/useCart', () => ({ resetCart: mocks.resetCart }))
vi.mock('@/composables/useChat', () => ({ resetChat: mocks.reset }))
vi.mock('@/composables/useOrderStatusCache', () => ({ resetOrderStatusCache: mocks.reset }))

const sessionFor = (id: string) => ({ user: { id } })
const emit = (event: string, session: any) => {
  mocks.currentSession = session
  for (const callback of mocks.listeners) callback(event, session)
}

describe('shared auth lifecycle', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.currentSession = sessionFor('first')
    mocks.listeners = []
    mocks.getSession.mockImplementation(async () => ({ data: { session: mocks.currentSession }, error: null }))
    mocks.profile.mockImplementation(async (id: string) => ({
      data: { id, role: 'admin', account_id: `account-${id}` },
      error: null,
    }))
    vi.stubGlobal('localStorage', {
      values: new Map<string, string>(),
      getItem(key: string) {
        return this.values.get(key) ?? null
      },
      setItem(key: string, value: string) {
        this.values.set(key, value)
      },
      removeItem(key: string) {
        this.values.delete(key)
      },
      clear() {
        this.values.clear()
      },
    })
    localStorage.clear()
  })

  it('only signs out this browser session', async () => {
    const { useAuth, ensureAuth } = await import('@/composables/useAuth')
    await ensureAuth()
    const wrapper = mount(
      defineComponent({
        setup() {
          return useAuth()
        },
        render() {
          return h('div')
        },
      }),
    )
    await wrapper.vm.signOut()
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    wrapper.unmount()
  })

  it('keeps the existing user and cart when the SDK reports a transient missing initial session', async () => {
    const { ensureAuth, getAuthState, refreshStaffAccess } = await import('@/composables/useAuth')
    await ensureAuth()
    const original = getAuthState().appUser.value
    for (const callback of mocks.listeners) callback('INITIAL_SESSION', null)
    const failure = { name: 'AuthRetryableFetchError', status: 0 }
    mocks.getSession.mockResolvedValueOnce({ data: { session: null }, error: failure })
    await expect(refreshStaffAccess('first', new AbortController().signal)).rejects.toBe(failure)
    expect(getAuthState().appUser.value).toBe(original)
    expect(mocks.signOut).not.toHaveBeenCalled()
    expect(mocks.resetCart).not.toHaveBeenCalled()
    expect(mocks.profile).toHaveBeenCalledOnce()
  })

  it('merges wake events, waits out a failed refresh, and cancels pending work on sign-out', async () => {
    mocks.currentSession = { ...sessionFor('first'), expires_at: Date.now() / 1000 + 3600 }
    const { ensureAuth, getAuthState, useSessionResume } = await import('@/composables/useAuth')
    await ensureAuth()
    const wrapper = mount(
      defineComponent({
        setup() {
          useSessionResume()
          return () => h('div')
        },
      }),
    )
    vi.useFakeTimers()
    try {
      mocks.getSession.mockClear().mockRejectedValueOnce(new TypeError('offline'))
      window.dispatchEvent(new Event('pageshow'))
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(100)
      expect(mocks.getSession).toHaveBeenCalledOnce()
      expect(getAuthState().authUser.value?.id).toBe('first')
      await vi.advanceTimersByTimeAsync(61_000)
      expect(mocks.getSession).toHaveBeenCalledTimes(2)
      expect(mocks.profile).toHaveBeenCalledOnce()
      expect(mocks.resetCart).not.toHaveBeenCalled()
      window.dispatchEvent(new Event('online'))
      emit('SIGNED_OUT', null)
      await vi.advanceTimersByTimeAsync(100)
      expect(mocks.getSession).toHaveBeenCalledTimes(2)
      expect(getAuthState().appUser.value).toBeNull()
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('keeps one auth listener after a consuming page unmounts and clears on external sign-out', async () => {
    const { ensureAuth, getAuthState, useAuth } = await import('@/composables/useAuth')
    await ensureAuth()
    // Hydrating the same browser login must preserve its persisted cart.
    expect(mocks.resetCart).not.toHaveBeenCalled()
    const show = ref(true)
    const child = defineComponent({
      setup() {
        useAuth()
        return () => h('div')
      },
    })
    const wrapper = mount(
      defineComponent({
        setup() {
          useAuth()
          return () => (show.value ? h(child) : h('span'))
        },
      }),
    )
    await flushPromises()
    show.value = false
    await flushPromises()
    expect(mocks.unsubscribe).not.toHaveBeenCalled()
    expect(mocks.listeners).toHaveLength(1)
    const profile = getAuthState().appUser.value
    emit('TOKEN_REFRESHED', sessionFor('first'))
    await flushPromises()
    expect(getAuthState().appUser.value).toBe(profile)
    expect(mocks.resetCart).not.toHaveBeenCalled()
    emit('SIGNED_OUT', null)
    expect(getAuthState().appUser.value).toBeNull()
    expect(getAuthState().account.value).toBeNull()
    expect(mocks.resetCart).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('ignores a previous identity profile that finishes after an account switch', async () => {
    let release!: (value: any) => void
    mocks.profile.mockImplementation((id: string) =>
      id === 'first'
        ? new Promise((resolve) => {
            release = resolve
          })
        : Promise.resolve({ data: { id, role: 'finance', account_id: `account-${id}` }, error: null }),
    )
    const { ensureAuth, getAuthState } = await import('@/composables/useAuth')
    const initial = ensureAuth()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    emit('SIGNED_IN', sessionFor('second'))
    // The original ensureAuth is still waiting for the old request.
    release({ data: { id: 'first', role: 'admin', account_id: 'account-first' }, error: null })
    await initial
    await ensureAuth()
    expect(getAuthState().appUser.value?.id).toBe('second')
    expect(getAuthState().account.value?.id).toBe('account-second')
    expect(mocks.resetCart).toHaveBeenCalledOnce()
  })

  it('loads an account-backed customer and ignores a persisted profile from another login', async () => {
    localStorage.setItem('appUser', JSON.stringify({ id: 'old-admin', role: 'admin' }))
    mocks.profile.mockResolvedValue({ data: null, error: null })
    const { ensureAuth, getAuthState } = await import('@/composables/useAuth')
    expect(getAuthState().appUser.value).toBeNull()
    await ensureAuth()
    expect(getAuthState().appUser.value?.role).toBe('customer')
    expect(getAuthState().appUser.value?.id).toBe('first')
    expect(localStorage.getItem('appUser')).toBeNull()
  })

  it('navigates with a current identity without waiting for another SDK session request', async () => {
    mocks.currentSession = { ...sessionFor('first'), expires_at: Date.now() / 1000 + 3600 }
    const { ensureAuth, getAuthState } = await import('@/composables/useAuth')
    await ensureAuth()
    mocks.getSession.mockClear()
    await ensureAuth()
    await ensureAuth()
    expect(mocks.getSession).not.toHaveBeenCalled()
    emit('SIGNED_OUT', null)
    await ensureAuth()
    expect(mocks.getSession).toHaveBeenCalledOnce()
    expect(getAuthState().appUser.value).toBeNull()
  })
})

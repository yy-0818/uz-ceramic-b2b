import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

const authMocks = vi.hoisted(() => ({
  locale: { value: 'zh' },
  resetPasswordForEmail: vi.fn(),
  initialize: vi.fn(),
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: { auth: authMocks } }))
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  useI18n: () => ({ locale: authMocks.locale, t: (key: string) => key }),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

import ForgotPasswordPage from '@/views/auth/ForgotPasswordPage.vue'
import ResetPasswordPage from '@/views/auth/ResetPasswordPage.vue'

enableAutoUnmount(afterEach)

describe('password recovery pages', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    window.history.replaceState({}, '', '/reset-password')
    authMocks.resetPasswordForEmail.mockResolvedValue({ error: null })
    authMocks.initialize.mockResolvedValue({ error: null })
    authMocks.verifyOtp.mockResolvedValue({ data: { session: { access_token: 'verified-session' } }, error: null })
    authMocks.exchangeCodeForSession.mockResolvedValue({
      data: { session: { access_token: 'exchanged-session' } },
      error: null,
    })
    authMocks.getSession.mockResolvedValue({ data: { session: { access_token: 'recovery-session' } }, error: null })
    authMocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
    authMocks.updateUser.mockResolvedValue({ data: { user: { id: 'staff-1' } }, error: null })
    authMocks.signOut.mockResolvedValue({ error: null })
  })

  it.each(['ru', 'uz', 'en', 'zh'])('uses the selected language %s when sending recovery mail', async (lang) => {
    const wrapper = mount(ForgotPasswordPage)
    authMocks.locale.value = lang
    await wrapper.get('input[type="email"]').setValue('staff@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(authMocks.resetPasswordForEmail).toHaveBeenCalledWith('staff@example.com', {
      redirectTo: new URL(`/reset-password?lang=${lang}`, window.location.origin).toString(),
    })
    expect(wrapper.text()).toContain('auth.recoveryEmailSent')
  })

  it('updates the password using the active recovery session', async () => {
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()
    await wrapper.get('#new-password').setValue('NewPassword123')
    await wrapper.get('#new-password-again').setValue('NewPassword123')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(authMocks.updateUser).toHaveBeenCalledWith({ password: 'NewPassword123' })
    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: 'global' })
    expect(wrapper.text()).toContain('auth.passwordUpdated')
  })

  it('does not update a password until confirmation matches', async () => {
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()
    await wrapper.get('#new-password').setValue('NewPassword123')
    await wrapper.get('#new-password-again').setValue('DifferentPassword123')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(authMocks.updateUser).not.toHaveBeenCalled()
  })

  it('verifies a token hash from a custom recovery email before showing the password form', async () => {
    window.history.replaceState({}, '', '/reset-password?token_hash=email-token&type=recovery')
    authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(authMocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'email-token', type: 'recovery' })
    expect(wrapper.find('#new-password').exists()).toBe(true)
    expect(authMocks.getSession).not.toHaveBeenCalled()
  })

  it('reports a failed token verification even when another account is logged in', async () => {
    window.history.replaceState({}, '', '/reset-password?token_hash=expired-token&type=recovery')
    authMocks.verifyOtp.mockResolvedValue({ data: { session: null }, error: new Error('Token has expired') })
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toBe('Token has expired')
    expect(authMocks.getSession).not.toHaveBeenCalled()
  })

  it('rejects a token hash for a different authentication flow', async () => {
    window.history.replaceState({}, '', '/reset-password?token_hash=signup-token&type=signup')
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(wrapper.text()).toContain('auth.recoveryLinkInvalid')
    expect(authMocks.verifyOtp).not.toHaveBeenCalled()
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('exchanges a code that the SDK did not consume', async () => {
    window.history.replaceState({}, '', '/reset-password?code=recovery-code')
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(authMocks.exchangeCodeForSession).toHaveBeenCalledWith('recovery-code')
    expect(wrapper.find('#new-password').exists()).toBe(true)
  })

  it('does not exchange an authorization code twice after automatic SDK initialization', async () => {
    window.history.replaceState({}, '', '/reset-password?code=recovery-code')
    authMocks.initialize.mockImplementation(async () => {
      window.history.replaceState({}, '', '/reset-password')
      return { error: null }
    })
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(authMocks.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(wrapper.find('#new-password').exists()).toBe(true)
  })

  it('surfaces URL initialization failures instead of treating a stored login as recovery', async () => {
    authMocks.initialize.mockResolvedValue({ error: new Error('Unable to verify recovery session') })
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('Unable to verify recovery session')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(authMocks.getSession).not.toHaveBeenCalled()
  })

  it('rejects an expired email callback even if an existing login is still valid', async () => {
    window.history.replaceState({}, '', '/reset-password#error=access_denied&error_code=otp_expired')
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(wrapper.text()).toContain('auth.recoveryLinkInvalid')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(authMocks.getSession).not.toHaveBeenCalled()
  })

  it('keeps a recovery session received while the initial session request is pending', async () => {
    let resolveSession!: (value: unknown) => void
    authMocks.getSession.mockImplementation(() => new Promise((resolve) => (resolveSession = resolve)))
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()
    const callback = authMocks.onAuthStateChange.mock.calls[0][0]
    callback('PASSWORD_RECOVERY', { access_token: 'recovered-session' })
    resolveSession({ data: { session: null }, error: null })
    await flushPromises()

    expect(wrapper.find('#new-password').exists()).toBe(true)
    callback('SIGNED_OUT', null)
    await flushPromises()
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('shows the resend action when there is no recovery session', async () => {
    authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    const wrapper = mount(ResetPasswordPage)
    await flushPromises()

    expect(wrapper.text()).toContain('auth.requestAnotherRecoveryEmail')
    expect(wrapper.find('form').exists()).toBe(false)
  })
})

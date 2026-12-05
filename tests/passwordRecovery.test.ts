import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const authMocks = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: { auth: authMocks } }))
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

import ForgotPasswordPage from '@/views/auth/ForgotPasswordPage.vue'
import ResetPasswordPage from '@/views/auth/ResetPasswordPage.vue'

describe('password recovery pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authMocks.resetPasswordForEmail.mockResolvedValue({ error: null })
    authMocks.getSession.mockResolvedValue({ data: { session: { access_token: 'recovery-session' } }, error: null })
    authMocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
    authMocks.updateUser.mockResolvedValue({ data: { user: { id: 'staff-1' } }, error: null })
    authMocks.signOut.mockResolvedValue({ error: null })
  })

  it('sends the reset email with the app password form as redirect target', async () => {
    const wrapper = mount(ForgotPasswordPage)
    await wrapper.get('input[type="email"]').setValue('staff@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(authMocks.resetPasswordForEmail).toHaveBeenCalledWith('staff@example.com', {
      redirectTo: new URL('/reset-password', window.location.origin).toString(),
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
    expect(authMocks.signOut).toHaveBeenCalledOnce()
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
})

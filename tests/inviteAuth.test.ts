// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveInviteAuthUser } from '../supabase/functions/_shared/invite-auth'
const invite = 'invite-id'
const email = 'buyer@example.com'
const password = 'original-password'
const attempt = { creation_key: 'private-key', auth_user_id: null as string | null }
const user = {
  id: 'user-id',
  email,
  app_metadata: { customer_invite_id: invite, customer_invite_creation_key: attempt.creation_key },
}
let admin: any
let verifyPassword: ReturnType<typeof vi.fn>
beforeEach(() => {
  verifyPassword = vi.fn().mockResolvedValue(true)
  admin = {
    auth: {
      admin: {
        createUser: vi.fn(),
        listUsers: vi.fn(),
        getUserById: vi.fn(),
        updateUserById: vi.fn(),
        deleteUser: vi.fn(),
      },
      signInWithPassword: vi.fn().mockResolvedValue({ data: { user }, error: null }),
    },
  }
})
describe('invitation-owned Auth creation and recovery', () => {
  it('creates customer metadata and an immutable server-owned attempt marker', async () => {
    admin.auth.admin.createUser.mockResolvedValue({ data: { user }, error: null })
    expect(await resolveInviteAuthUser(admin, invite, attempt, email, password, verifyPassword)).toEqual({
      userId: user.id,
      mode: 'create',
    })
    expect(admin.auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        user_metadata: { role: 'customer', full_name: email },
        app_metadata: user.app_metadata,
      }),
    )
  })
  it('recovers a lost creation response, including Auth users beyond the first page', async () => {
    admin.auth.admin.createUser.mockResolvedValue({ data: null, error: { message: 'already registered' } })
    admin.auth.admin.listUsers
      .mockResolvedValueOnce({
        data: { users: Array.from({ length: 1000 }, (_, n) => ({ email: `other${n}@example.com` })) },
        error: null,
      })
      .mockResolvedValueOnce({ data: { users: [user] }, error: null })
    expect(await resolveInviteAuthUser(admin, invite, attempt, email, password, verifyPassword)).toEqual({
      userId: user.id,
      mode: 'retry',
    })
    expect(admin.auth.admin.listUsers).toHaveBeenLastCalledWith({ page: 2, perPage: 1000 })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled()
  })
  it('rejects an unrelated existing email without resetting or rebinding it', async () => {
    admin.auth.admin.createUser.mockResolvedValue({ error: { status: 422, code: 'email_exists' } })
    admin.auth.admin.listUsers.mockResolvedValue({ data: { users: [{ id: 'staff', email, app_metadata: {} }] } })
    await expect(resolveInviteAuthUser(admin, invite, attempt, email, password, verifyPassword)).rejects.toThrow(
      '该邮箱已注册',
    )
    expect(admin.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })
  it('resumes a claimed user by ID and verifies the original password', async () => {
    admin.auth.admin.getUserById.mockResolvedValue({ data: { user } })
    const claimed = { ...attempt, auth_user_id: user.id }
    expect(await resolveInviteAuthUser(admin, invite, claimed, email, password, verifyPassword)).toMatchObject({
      mode: 'retry',
    })
    expect(admin.auth.admin.createUser).not.toHaveBeenCalled()
    verifyPassword.mockResolvedValue(false)
    await expect(
      resolveInviteAuthUser(admin, invite, claimed, email, 'changed-password', verifyPassword),
    ).rejects.toThrow('首次提交的密码')
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })
  it('does not adopt a claimed user from another invitation or hide Auth lookup errors', async () => {
    admin.auth.admin.getUserById.mockResolvedValue({ data: { user: { ...user, app_metadata: {} } } })
    await expect(
      resolveInviteAuthUser(admin, invite, { ...attempt, auth_user_id: user.id }, email, password, verifyPassword),
    ).rejects.toThrow('不匹配')
    admin.auth.admin.createUser.mockResolvedValue({ error: { message: 'timeout' } })
    admin.auth.admin.listUsers.mockResolvedValue({ error: new Error('lookup failed') })
    await expect(resolveInviteAuthUser(admin, invite, attempt, email, password, verifyPassword)).rejects.toThrow(
      'lookup failed',
    )
  })
})

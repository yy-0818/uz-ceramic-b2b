/** Recover only users created by this invitation's server-owned Auth attempt. */
export async function resolveInviteAuthUser(
  admin: any,
  inviteId: string,
  attempt: {
    creation_key: string
    auth_user_id: string | null
  },
  email: string,
  password: string,
  verifyPassword: (email: string, password: string, userId: string) => Promise<boolean>,
): Promise<{ userId: string; mode: 'create' | 'retry' }> {
  const matches = (user: any) =>
    user?.email?.trim().toLowerCase() === email &&
    user.app_metadata?.customer_invite_id === inviteId &&
    user.app_metadata?.customer_invite_creation_key === attempt.creation_key

  let existing: any = null
  if (attempt.auth_user_id) {
    const { data, error } = await admin.auth.admin.getUserById(attempt.auth_user_id)
    if (error) throw error
    existing = data?.user
    if (!matches(existing)) throw new Error('邀请预留的登录账号不匹配，请联系管理员')
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { role: 'customer', full_name: email },
      app_metadata: { customer_invite_id: inviteId, customer_invite_creation_key: attempt.creation_key },
    })
    if (!error && data?.user?.id) return { userId: data.user.id, mode: 'create' }
    // A failed/lost create response may still have committed. Scan all pages;
    // email alone never authorizes adopting or resetting an existing account.
    if (
      error?.status >= 400 &&
      error.status < 500 &&
      !/already|registered|exists/i.test(error.message ?? '') &&
      !['email_exists', 'user_already_exists'].includes(error.code)
    ) {
      throw new Error(error.message ?? '登录账号创建失败')
    }
    for (let page = 1; page <= 100; page++) {
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
      if (listError) throw listError
      const users = listed?.users ?? []
      existing = users.find((user: any) => user.email?.trim().toLowerCase() === email)
      if (existing || users.length < 1000) break
    }
    if (!existing) throw new Error('暂时无法确认登录账号创建结果，请稍后使用相同密码重试')
    if (!matches(existing)) throw new Error('该邮箱已注册。邀请不会重置已有账号密码或更改绑定，请联系管理员核实')
  }
  // Retrying must prove possession of the original password; an invitation
  // cannot be reused as a password-reset capability, even after completion.
  if (!(await verifyPassword(email, password, existing.id))) {
    throw new Error('请使用首次提交的密码重试，或联系管理员通过密码重置流程恢复登录')
  }
  return { userId: existing.id, mode: 'retry' }
}

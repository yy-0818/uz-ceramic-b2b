import { ref } from 'vue'
import { sessionFetch, supabase } from '@/lib/supabase'

export interface CustomerInvite {
  id: string
  account_id: string
  token: string
  expires_at: string
  used_at: string | null
  created_at: string
}

export async function manageAccess(
  target: string,
  action: 'balance' | 'prices' | 'invite' | 'reset',
  enabled?: boolean,
) {
  const { data, error } = await supabase.rpc(
    'manage_customer_access' as never,
    { target, action, enabled: enabled ?? null } as never,
  )
  if (error) throw new Error(error.message)
  return data as unknown as string
}

export function useCustomerAuth() {
  const loading = ref(false)
  const error = ref<string | null>(null)

  const createInvite = async (id: string) => {
    const token = await manageAccess(id, 'invite')
    return { token, url: window.location.origin + '/customer-invite?token=' + token }
  }

  const validateInvite = async (
    token: string,
  ): Promise<{ accountId: string; expiresAt: string; loginEmail: string } | null> => {
    const { data, error: e } = await supabase.rpc('get_customer_invite_info' as never, { p_token: token } as never)
    if (e) throw e
    const info = data as { account_id: string; expires_at: string; login_email: string } | null
    if (!info) return null
    return { accountId: info.account_id, expiresAt: info.expires_at, loginEmail: info.login_email.trim() }
  }

  const completeInvite = async (token: string, password: string, loginEmail: string): Promise<void> => {
    loading.value = true
    try {
      const fnUrl = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim()
      const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()
      if (!fnUrl) {
        throw new Error('邀请完成功能未启用（缺 VITE_SUPABASE_FUNCTIONS_URL）。请管理员先帮客户设密码。')
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      // apikey header：complete-invite 网关 verify_jwt=false，但仍透传 apikey
      // 让 Supabase Auth API 自身速率限制 + 后端日志关联生效
      if (anonKey) headers['apikey'] = anonKey
      const res = await fetch(`${fnUrl}/complete-invite`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token, password, login_email: loginEmail }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        // 诊断日志：完整暴露 server 返回的 error，方便定位 function 内 500 的根因
        console.error('[complete-invite] non-ok:', res.status, j)
        throw new Error(j.error || `邀请完成失败 (HTTP ${res.status})`)
      }
    } finally {
      loading.value = false
    }
  }

  /**
   * admin 重置密码：拿到一个新的临时密码返回
   * 真实调用 Edge Function（service_role 修改密码）
   * 前端必须带上 admin 的 session token（Edge Function 内部校验 admin 角色）
   */
  const resetPassword = async (parentId: string): Promise<string> => {
    loading.value = true
    try {
      const fnUrl = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim()
      if (!fnUrl) {
        throw new Error('重置密码功能未启用（缺 VITE_SUPABASE_FUNCTIONS_URL）')
      }
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session?.access_token) {
        throw new Error('需要登录管理员账号才能重置密码')
      }
      const res = await sessionFetch(`${fnUrl}/reset-customer-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ parent_id: parentId }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || '重置失败')
      }
      const { temp_password } = await res.json()
      return temp_password
    } finally {
      loading.value = false
    }
  }

  /**
   * 父账号绑定登录邮箱（创建/复用 auth user）
   * 同上：需要 Edge Function（service_role）+ admin token
   */
  const bindLoginEmail = async (parentId: string, email: string, password: string): Promise<void> => {
    loading.value = true
    try {
      const fnUrl = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim()
      if (!fnUrl) {
        throw new Error('绑定邮箱功能未启用')
      }
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session?.access_token) {
        throw new Error('需要登录管理员账号')
      }
      const res = await sessionFetch(`${fnUrl}/bind-customer-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ parent_id: parentId, email, password }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || '绑定失败')
      }
    } finally {
      loading.value = false
    }
  }

  /** 客户登录（直接调 supabase.auth.signInWithPassword） */
  const signIn = async (email: string, password: string) => {
    const { data, error: e } = await supabase.auth.signInWithPassword({ email, password })
    if (e) throw e
    return data
  }

  return {
    loading,
    error,
    createInvite,
    validateInvite,
    completeInvite,
    resetPassword,
    bindLoginEmail,
    signIn,
  }
}

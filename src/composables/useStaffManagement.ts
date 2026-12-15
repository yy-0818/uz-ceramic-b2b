import { pageRead, invalidatePages } from '@/lib/pageCache'
import { ref, type Ref } from 'vue'
import { sessionFetch, supabase } from '@/lib/supabase'
import { reportIfInteresting } from '@/lib/sentry'

export type StaffRole = 'super_admin' | 'admin' | 'guest' | 'pending'

export interface StaffMember {
  id: string
  email: string | null
  full_name: string | null
  phone: string | null
  role: StaffRole
  is_active: boolean // 由 created_at + last_sign_in_at 推算，简化版本
  created_at: string
  last_sign_in_at: string | null
}

const STAFF_ROLES: StaffRole[] = ['super_admin', 'admin', 'guest', 'pending']

interface UseStaffManagement {
  members: Ref<StaffMember[]>
  loading: Ref<boolean>
  error: Ref<string | null>
  setRole(userId: string, role: CreateMemberInput['role']): Promise<{ error: string | null }>
  fetchMembers(force?: boolean): Promise<void>
  createMember(input: CreateMemberInput): Promise<{ ok: boolean; userId?: string; error?: string }>
  resetPassword(userId: string): Promise<{ ok: boolean; tempPassword?: string; email?: string; error?: string }>
  roles: typeof STAFF_ROLES
}

export interface CreateMemberInput {
  email: string
  password: string
  role: 'admin' | 'guest'
  full_name: string
  phone?: string
}

export async function provisionAccount(
  input: Omit<CreateMemberInput, 'role'> & { role: CreateMemberInput['role'] | 'test_customer' },
): Promise<{ ok: boolean; userId?: string; error?: string }> {
  try {
    // 1. 拿到当前 session 的 JWT（admin 必须已登录；该 function 自己再校一遍）
    const { data: sessionData } = await supabase.auth.getSession()
    const accessToken = sessionData.session?.access_token
    if (!accessToken) {
      return { ok: false, error: '当前未登录' }
    }

    // 2. 调用 edge function
    const fnUrl = `${import.meta.env.VITE_SUPABASE_FUNCTIONS_URL}/create-staff-user`
    const resp = await sessionFetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
      },
      body: JSON.stringify(input),
    })
    const result = await resp.json().catch(() => ({}))
    if (!resp.ok) {
      return { ok: false, error: result?.error ?? `HTTP ${resp.status}` }
    }
    return { ok: true, userId: result.user_id }
  } catch (e: any) {
    reportIfInteresting(e, { phase: 'provisionAccount', email: input.email })
    return { ok: false, error: e?.message ?? '创建失败' }
  }
}

export function useStaffManagement(): UseStaffManagement {
  const members = ref<StaffMember[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  const fetchMembers = async (force = false): Promise<void> => {
    loading.value = true
    error.value = null
    try {
      const list = await pageRead(
        'staff:list',
        120000,
        async () => {
          const { data, error: e } = await supabase
            .from('users')
            .select('id, full_name, phone, role, is_super_admin, created_at')
            .in('role', ['admin', 'guest', 'checker', 'warehouse', 'finance'])
            .eq('staff_disabled', false)
            .order('created_at', { ascending: false })
          if (e) throw e
          return data
        },
        force,
      )
      const rows = (list ?? []) as Array<{
        id: string
        full_name: string | null
        phone: string | null
        role: string
        is_super_admin: boolean
        created_at: string
      }>
      members.value = rows.map((u) => ({
        id: u.id,
        email: null, // 创建后由 function 回填；MVP 不展示给管理员（避免泄漏）
        full_name: u.full_name,
        phone: u.phone,
        role: u.is_super_admin ? 'super_admin' : u.role === 'admin' || u.role === 'guest' ? u.role : 'pending',
        is_active: true, // 默认视为 active；删除/禁用留 0026 staff mgmt migration 做
        created_at: u.created_at,
        last_sign_in_at: null,
      }))
    } catch (e: any) {
      error.value = e?.message ?? '拉取员工列表失败'
      reportIfInteresting(e, { phase: 'fetchStaffMembers' })
    } finally {
      loading.value = false
    }
  }

  const createMember = async (input: CreateMemberInput) => {
    error.value = null
    const result = await provisionAccount(input)
    if (result.ok) {
      invalidatePages('staff')
      await fetchMembers(true)
    }
    return result
  }

  /** Admin 重置员工密码：调 reset-staff-password edge function, 拿到 temp password */
  const resetPassword = async (
    userId: string,
  ): Promise<{ ok: boolean; tempPassword?: string; email?: string; error?: string }> => {
    error.value = null
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) {
        return { ok: false, error: '当前未登录' }
      }
      const fnUrl = `${import.meta.env.VITE_SUPABASE_FUNCTIONS_URL}/reset-staff-password`
      const resp = await sessionFetch(fnUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
        },
        body: JSON.stringify({ user_id: userId }),
      })
      const result = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: result?.error ?? `HTTP ${resp.status}` }
      }
      return { ok: true, tempPassword: result.temp_password, email: result.email }
    } catch (e: any) {
      reportIfInteresting(e, { phase: 'resetStaffPassword', userId })
      return { ok: false, error: e?.message ?? '重置密码失败' }
    }
  }

  const setRole = async (userId: string, role: CreateMemberInput['role']) => {
    const { error } = await supabase.rpc('set_staff_role', { p_user_id: userId, p_role: role } as never)
    if (!error) {
      invalidatePages('staff')
      await fetchMembers(true)
    }
    return { error: error?.message ?? null }
  }

  return { members, loading, error, fetchMembers, createMember, resetPassword, setRole, roles: STAFF_ROLES }
}

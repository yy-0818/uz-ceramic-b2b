// Provision an employee through the trusted auth.users insert trigger.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { staffOriginAllowed } from '../_shared/staff-origin.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PROVISIONABLE_ROLES = ['admin', 'clerk', 'guest', 'test_customer']
const PASSWORD_MIN = 8

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405)
  }

  const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? ''
  if (!staffOriginAllowed(origin)) {
    return json({ error: 'forbidden origin', got: origin }, 403)
  }

  // 1. 验证 JWT：调用方必须已登录
  const authHeader = req.headers.get('authorization') ?? ''
  const jwt = authHeader.replace(/^Bearer\s+/i, '')
  if (!jwt) {
    return json({ error: 'missing authorization header' }, 401)
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid json body' }, 400)
  }

  const { email, password, role, full_name, phone } = body ?? {}
  if (!email || !password || !role || !full_name) {
    return json({ error: 'email/password/role/full_name 都是必填' }, 400)
  }
  if (!PROVISIONABLE_ROLES.includes(role)) {
    return json({ error: `role 必须为以下之一: ${PROVISIONABLE_ROLES.join('/')}` }, 400)
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) {
    return json({ error: `password 长度至少 ${PASSWORD_MIN} 位` }, 400)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'email 格式不正确' }, 400)
  }

  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

  try {
    // Authorize from the database, independent of session metadata.
    const { data: callerUser, error: callerErr } = await supabaseAdmin.auth.getUser(jwt)
    if (callerErr || !callerUser?.user) {
      return json({ error: 'invalid authorization token' }, 401)
    }
    const { data: callerProfile, error: profileErr } = await supabaseAdmin
      .from('users')
      .select('role,is_super_admin,staff_disabled')
      .eq('id', callerUser.user.id)
      .single()
    if (profileErr || !callerProfile) {
      return json({ error: 'caller profile not found' }, 401)
    }
    if (callerProfile.role !== 'admin' || callerProfile.is_super_admin !== true || callerProfile.staff_disabled) {
      return json({ error: '需高级管理员权限' }, 403)
    }

    // 3. 创建 auth user
    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name, phone: phone || null },
      app_metadata: { staff_role: role },
    })

    if (createErr) {
      if (createErr.code === 'email_exists' || createErr.code === 'user_already_exists') {
        return json({ error: '邮箱已注册' }, 409)
      }
      return json({ error: `createUser failed: ${createErr.message}` }, 500)
    }
    const userId = created?.user?.id
    if (!userId) return json({ error: 'no user id returned' }, 500)

    const { data: profile, error: provisionError } = await supabaseAdmin
      .from('users')
      .select('role,is_clerk')
      .eq('id', userId)
      .maybeSingle()
    if (
      provisionError ||
      (role === 'clerk' ? profile?.role !== 'admin' || !profile.is_clerk : profile?.role !== role)
    ) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
      if (cleanupError) console.error('[create-staff-user] cleanup failed', userId, cleanupError.message)
      return json({ error: '账号档案创建失败' }, 500)
    }

    return json({ ok: true, user_id: userId, role })
  } catch (e: any) {
    console.error('[create-staff-user] top-level error:', e?.message, e?.stack)
    return json({ error: String(e?.message ?? e) }, 500)
  }
})

function json(obj: any, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

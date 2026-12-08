// supabase/functions/reset-customer-password/index.ts
// Admin flow: 重置主账号对应的客户密码 → 返回 temp password
//   1. 校验调用者是 admin
//   2. 拉 accounts.user_id + accounts.login_email
//   3. 生成随机临时密码
//   4. 用 service_role 改密码
//   5. 把所有未使用的 invite 标 used（防止旧链接被用）

// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders })

  // 1. 校验 admin
  const ctx = await requireAdmin(req)
  if (!ctx.ok) return ctx.response

  try {
    const { parent_id } = await req.json()
    if (!parent_id) return json({ error: 'missing parent_id' }, 400)

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    )

    // 2. 拉父账号
    const { data: acc, error: aErr } = await supabaseAdmin
      .from('accounts')
      .select('id, user_id, login_email, account_name')
      .eq('id', parent_id)
      .single()
    if (aErr || !acc) return json({ error: 'account not found' }, 404)
    if (!acc.user_id) return json({ error: '该主账号尚未绑登录账号，请先邀请客户登录' }, 400)
    if (!acc.login_email) return json({ error: '该主账号没有 login_email' }, 400)

    const { data: target, error: targetError } = await supabaseAdmin
      .from('users')
      .select('role')
      .eq('id', acc.user_id)
      .maybeSingle()
    if (targetError) return json({ error: '无法验证客户登录账号' }, 500)
    if (target && !['customer', 'fin_customer'].includes(target.role)) {
      return json({ error: '只能重置客户登录账号' }, 403)
    }

    // 3. 生成临时密码
    const tempPassword = generatePassword()

    // 4. 改密码
    const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(acc.user_id, { password: tempPassword })
    if (updErr) return json({ error: updErr.message }, 500)

    // 5. 标记未使用的 invite 为 used.
    //    如果这条失败, 旧 invite 仍可用 → 客户能用邀请链接登录 (用 invite 流程重设密码)
    //    主流程已成功, 这里 best-effort 记录错误日志但仍返回成功.
    const { error: inviteErr } = await supabaseAdmin
      .from('customer_invites')
      .update({ used_at: new Date().toISOString() })
      .eq('account_id', parent_id)
      .is('used_at', null)
    if (inviteErr) {
      console.log('[reset-customer-password] invite mark-used failed (non-fatal):', inviteErr.message)
    }

    return json({ ok: true, temp_password: tempPassword, email: acc.login_email })
  } catch (e) {
    return json({ error: String(e?.message ?? e) }, 500)
  }
})

/** 校验调用者是 admin；返回 { ok: true } 或 { ok: false, response } */
async function requireAdmin(req: Request): Promise<{ ok: true } | { ok: false; response: Response }> {
  const auth = req.headers.get('authorization')
  if (!auth?.startsWith('Bearer ')) {
    return { ok: false, response: json({ error: 'missing bearer token' }, 401) }
  }
  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
  const token = auth.slice(7)
  const { data, error } = await supabaseAdmin.auth.getUser(token)
  if (error || !data?.user) {
    return { ok: false, response: json({ error: 'invalid token' }, 401) }
  }
  const { data: profile } = await supabaseAdmin
    .from('users')
    .select('role,staff_disabled')
    .eq('id', data.user.id)
    .single()
  if (profile?.role !== 'admin' || profile.staff_disabled) {
    return { ok: false, response: json({ error: 'admin only' }, 403) }
  }
  return { ok: true }
}

function generatePassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnpqrstuvwxyz'
  const num = '23456789'
  const all = upper + lower + num
  let s = ''
  s += upper[Math.floor(Math.random() * upper.length)]
  s += lower[Math.floor(Math.random() * lower.length)]
  s += num[Math.floor(Math.random() * num.length)]
  for (let i = 0; i < 9; i++) s += all[Math.floor(Math.random() * all.length)]
  return s
    .split('')
    .sort(() => Math.random() - 0.5)
    .join('')
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

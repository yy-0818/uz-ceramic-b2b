// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders })

  // Verify the caller before reading the target.
  const ctx = await requireOperator(req)
  if (!ctx.ok) return ctx.response

  try {
    const { parent_id, member_id } = await req.json()
    if (!parent_id) return json({ error: 'missing parent_id' }, 400)

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    )

    // Restrict customers to their own active children.
    const { data: acc, error: aErr } = await supabaseAdmin
      .from('accounts')
      .select('id,user_id,login_email,parent_id,status,uzi_erp_archived,legacy_retired_at')
      .eq('id', parent_id)
      .single()
    if (ctx.profile.role === 'customer') {
      if (
        !ctx.profile.account_id ||
        acc?.parent_id !== ctx.profile.account_id ||
        acc.status !== 'active' ||
        acc.uzi_erp_archived ||
        acc.legacy_retired_at ||
        acc.user_id === ctx.uid
      )
        return json({ error: 'forbidden' }, 403)
      const { data: parent } = await supabaseAdmin
        .from('accounts')
        .select('id')
        .eq('id', ctx.profile.account_id)
        .is('parent_id', null)
        .eq('status', 'active')
        .eq('uzi_erp_archived', false)
        .is('legacy_retired_at', null)
        .single()
      if (!parent) return json({ error: 'forbidden' }, 403)
    }
    if (aErr || !acc) return json({ error: 'account not found' }, 404)
    if (member_id) {
      if (
        ctx.profile.role !== 'admin' ||
        acc.parent_id ||
        acc.uzi_erp_archived ||
        acc.legacy_retired_at ||
        acc.status !== 'active'
      )
        return json({ error: 'forbidden' }, 403)
      acc.user_id = member_id
      const { data: login, error } = await supabaseAdmin.auth.admin.getUserById(member_id)
      if (error || !login?.user?.email) return json({ error: 'member unavailable' }, 400)
      acc.login_email = login.user.email
    }
    if (!acc.user_id) return json({ error: '该账户尚未绑登录账号，请先邀请客户登录' }, 400)
    if (!acc.login_email) return json({ error: '该账户没有 login_email' }, 400)

    const { data: target, error: targetError } = await supabaseAdmin
      .from('users')
      .select('role,account_id,staff_disabled')
      .eq('id', acc.user_id)
      .maybeSingle()
    if (targetError) return json({ error: '无法验证客户登录账号' }, 500)
    if (
      !target ||
      !['customer', 'fin_customer'].includes(target.role) ||
      target.account_id !== acc.id ||
      target.staff_disabled
    ) {
      return json({ error: '只能重置客户登录账号' }, 403)
    }

    if (acc.parent_id) {
      const { error: revokeError } = await supabaseAdmin
        .from('customer_invites')
        .update({ status: 'revoked' })
        .eq('account_id', acc.id)
        .eq('status', 'pending')
      if (revokeError) return json({ error: '无法撤销邀请' }, 500)
    }
    // 3. 生成临时密码
    const tempPassword = generatePassword()

    // 4. 改密码
    const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(acc.user_id, { password: tempPassword })
    if (updErr) return json({ error: updErr.message }, 500)

    if (!acc.parent_id) {
      const { error } = await supabaseAdmin.rpc('member_password_changed', {
        operator: ctx.uid,
        member: acc.user_id,
        target: acc.id,
      })
      if (error) return json({ error: 'Password changed, session cleanup failed' }, 500)
    }
    return json({ ok: true, temp_password: tempPassword, email: acc.login_email })
  } catch (e) {
    return json({ error: String(e?.message ?? e) }, 500)
  }
})

async function requireOperator(req: Request) {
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
    .select('role,staff_permissions,staff_disabled,account_id')
    .eq('id', data.user.id)
    .single()
  if (
    !profile ||
    !['admin', 'customer'].includes(profile.role) ||
    profile.staff_disabled ||
    (profile.role === 'admin' && profile.staff_permissions != null && !profile.staff_permissions.includes('accounts'))
  ) {
    return { ok: false, response: json({ error: 'forbidden' }, 403) }
  }
  return { ok: true, profile, uid: data.user.id }
}

function generatePassword() {
  return 'Aa7' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
  })
}

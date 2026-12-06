// supabase/functions/complete-invite/index.ts
// Customer flow: 客户点邀请链接 → 提交密码
//   1. 验证 customer_invites token
//   2. 在 auth.users 创建账号（用 accounts.login_email）
//   3. 写 accounts.user_id
//   4. 写 public.users（role=customer，account_id=父账号.id）
//   5. 标记 invite.used_at
//
// 公开端点：客户点链接不需要登录（token 本身就是凭证）。
// 网关 JWT 校验已关闭（supabase/config.toml: verify_jwt = false），
// 故此函数必须自实现防护：
//   - Origin / Referer 白名单（同站请求，防止跨站滥用）
//   - 失败计数：5 次错误 token → 429 锁定 60s（实例内计数）
//
// 需要 service_role（env.SUPABASE_SERVICE_ROLE_KEY 由 Supabase 自动注入）

// @ts-nocheck  // Deno edge function, no local types
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { resolveInviteAuthUser } from '../_shared/invite-auth.ts'
import { staffOriginAllowed } from '../_shared/staff-origin.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MAX_FAILS = 5
const LOCKOUT_MS = 60_000

// IP-based fail counter (in-memory, best-effort)
// Edge function 多实例间 KV 不一致；只用 in-memory 限频是软限制，
// 真正的硬限靠 Supabase Auth API 自身的速率限制 + token 一次性消费。
const failCount = new Map<string, { count: number; lockUntil: number; windowEndsAt: number }>()
function recordFail(ip: string) {
  const now = Date.now()
  const entry = failCount.get(ip)
  if (!entry || entry.windowEndsAt <= now) {
    failCount.set(ip, { count: 1, lockUntil: 0, windowEndsAt: now + LOCKOUT_MS })
    return false
  }
  entry.count += 1
  if (entry.count >= MAX_FAILS) {
    entry.lockUntil = now + LOCKOUT_MS
    return true // locked
  }
  return false
}
function isLocked(ip: string): boolean {
  const entry = failCount.get(ip)
  return !!entry && entry.lockUntil > Date.now()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  }

  // 1. Origin 校验（公开端点必加）
  //    与其他账号管理函数使用相同的前端来源校验。
  const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? ''
  if (!staffOriginAllowed(origin)) {
    console.log('[complete-invite] origin rejected:', JSON.stringify(origin))
    return json({ error: 'forbidden origin', got: origin }, 403)
  }

  // 2. 简易速率限制
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('cf-connecting-ip') ?? 'unknown'
  if (isLocked(ip)) {
    return json({ error: 'too many failed attempts, retry later' }, 429)
  }

  try {
    const payload = await req.json()
    const { token, password } = payload ?? {}
    const login_email = typeof payload?.login_email === 'string' ? payload.login_email.trim().toLowerCase() : ''
    console.log(
      '[complete-invite] payload:',
      JSON.stringify({ token_len: token?.length, password_len: password?.length, login_email }),
    )
    if (typeof token !== 'string' || !token || typeof password !== 'string' || !password || !login_email) {
      return json({ error: 'missing token/password/email' }, 400)
    }
    if (password.length < 8) {
      return json({ error: 'password too short (>=8)' }, 400)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login_email)) {
      return json({ error: 'invalid email' }, 400)
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    )
    console.log(
      '[complete-invite] env ok:',
      !!Deno.env.get('SUPABASE_URL'),
      !!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    )

    // 3. 验证 invite
    const { data: inv, error: invErr } = await supabaseAdmin
      .from('customer_invites')
      .select('*')
      .eq('token', token)
      .single()
    if (invErr || !inv) {
      console.log('[complete-invite] invite lookup err:', JSON.stringify(invErr))
      const locked = recordFail(ip)
      return json({ error: locked ? 'too many failed attempts, retry later' : 'invite not found' }, locked ? 429 : 404)
    }
    if (inv.status === 'used' && inv.used_by && inv.auth_user_id === inv.used_by) {
      const { data: existingBinding, error: bindingError } = await supabaseAdmin.rpc(
        'complete_customer_invite_binding',
        {
          p_invite_id: inv.id,
          p_user_id: inv.used_by,
          p_login_email: login_email,
        },
      )
      if (
        !bindingError &&
        existingBinding?.status === 'used' &&
        existingBinding?.user_id === inv.used_by &&
        existingBinding?.account_id === inv.account_id
      ) {
        return json({ ok: true, user_id: inv.used_by, mode: 'retry' })
      }
      return json({ error: bindingError?.message ?? 'invite already used' }, 410)
    }
    if (inv.status !== 'pending' || inv.used_at || new Date(inv.expires_at) <= new Date()) {
      return json({ error: 'invite expired or revoked' }, 410)
    }
    const { data: attempt, error: prepareError } = await supabaseAdmin.rpc('prepare_customer_invite', {
      p_invite_id: inv.id,
      p_login_email: login_email,
    })
    if (prepareError || !attempt?.creation_key)
      return json({ error: prepareError?.message ?? 'invite preparation failed' }, 409)

    let userId: string
    let mode: 'create' | 'retry'
    try {
      const resolved = await resolveInviteAuthUser(
        supabaseAdmin,
        inv.id,
        attempt,
        login_email,
        password,
        async (email, originalPassword, expectedId) => {
          // Password verification must use an isolated client: signing in on the
          // service client would replace its Authorization header with a user JWT.
          const verifier = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
            {
              auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
            },
          )
          const { data, error } = await verifier.auth.signInWithPassword({ email, password: originalPassword })
          return !error && data?.user?.id === expectedId
        },
      )
      userId = resolved.userId
      mode = resolved.mode
    } catch (error) {
      return json({ error: error?.message ?? '登录账号创建失败，请稍后重试' }, 409)
    }
    const { data: claim, error: claimError } = await supabaseAdmin.rpc('claim_customer_invite_user', {
      p_invite_id: inv.id,
      p_user_id: userId,
      p_login_email: login_email,
    })
    // Never delete an Auth user after an uncertain RPC result: the database
    // may already have committed. Its private attempt key permits safe retry.
    if (
      claimError ||
      claim?.account_id !== inv.account_id ||
      claim?.user_id !== userId ||
      !['claimed', 'used'].includes(claim?.status)
    ) {
      return json({ error: claimError?.message ?? '邀请登录账号预留未确认，请重试' }, 409)
    }

    // Atomic binding of accounts, public.users and invitation use.
    try {
      await bindAndMark(inv.account_id, userId, login_email, inv.id, supabaseAdmin)
    } catch (bindErr: any) {
      console.log('[complete-invite] bindAndMark err:', JSON.stringify(bindErr?.message ?? bindErr))
      return json({ error: `bind failed: ${bindErr?.message ?? bindErr}` }, 500)
    }

    return json({ ok: true, user_id: userId, mode })
  } catch (e: any) {
    console.log('[complete-invite] top-level err:', String(e?.message ?? e), e?.stack)
    return json({ error: '邀请处理失败，请稍后重试' }, 500)
  }
})

async function bindAndMark(accountId, userId, loginEmail, inviteId, supabaseAdmin) {
  const { data, error } = await supabaseAdmin.rpc('complete_customer_invite_binding', {
    p_invite_id: inviteId,
    p_user_id: userId,
    p_login_email: loginEmail,
  })
  if (error) throw error
  if (data?.account_id !== accountId || data?.user_id !== userId || data?.status !== 'used') {
    throw new Error('邀请账号绑定未完整提交')
  }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

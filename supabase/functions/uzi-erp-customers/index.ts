import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { projectCustomers, scopeCustomers, validateCustomers } from '../_shared/live-customers.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const PAGE_SIZE = 500
const MAX_CUSTOMERS = 50_000

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  let request: {
    action?: string
    includeArchived?: boolean
    accountId?: string
    subAccountId?: string
    items?: unknown[]
    remark?: string
  }
  try {
    request = await req.json()
  } catch {
    return json({ error: 'invalid json body' }, 400)
  }
  if (!request || (request.action && !['list', 'create-order'].includes(request.action))) {
    return json({ error: '客户资料已改为外部读取，请刷新页面使用最新版本' }, 400)
  }
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'missing authorization header' }, 401)
  const b2bUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const b2bKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const erpUrl = Deno.env.get('UZI_ERP_SUPABASE_URL') ?? ''
  const erpKey = Deno.env.get('UZI_ERP_SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!b2bUrl || !b2bKey || !erpUrl || !erpKey) return json({ error: '外部客户服务尚未配置' }, 503)
  let parsed: URL
  try {
    parsed = new URL(erpUrl)
  } catch {
    return json({ error: 'UziERP URL is invalid' }, 503)
  }
  if (parsed.protocol !== 'https:') return json({ error: 'UziERP URL must use HTTPS' }, 503)
  const admin = createClient(b2bUrl, b2bKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data: auth, error: authError } = await admin.auth.getUser(jwt)
  if (authError || !auth?.user) return json({ error: 'invalid authorization token' }, 401)
  const { data: profile, error: profileError } = await admin
    .from('users')
    .select('role,account_id')
    .eq('id', auth.user.id)
    .single()
  if (
    profileError ||
    !profile ||
    !['admin', 'checker', 'finance', 'warehouse', 'customer', 'fin_customer'].includes(profile.role)
  ) {
    return json({ error: '无客户资料访问权限' }, 403)
  }
  try {
    const raw: unknown[] = []
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const query = new URLSearchParams({
        select: 'id,category,tax_number,customer_name,account_level,is_active',
        order: 'id.asc',
        offset: String(offset),
        limit: String(PAGE_SIZE),
      })
      const response = await fetch(`${parsed.origin}/rest/v1/contract_customers?${query}`, {
        signal: AbortSignal.timeout(15_000),
        headers: { apikey: erpKey, Authorization: `Bearer ${erpKey}`, Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`UziERP 查询失败 (${response.status})`)
      const batch = await response.json()
      if (!Array.isArray(batch)) throw new Error('UziERP 客户响应格式错误')
      raw.push(...batch)
      if (raw.length > MAX_CUSTOMERS) throw new Error('UziERP 客户数量超过读取上限')
      if (batch.length < PAGE_SIZE) break
    }
    const customers = validateCustomers(raw)
    // This RPC maintains only stable identity / membership links for auth,
    // stock permissions and order foreign keys. It does not import attributes.
    const { data: identities, error: identityError } = await admin.rpc('resolve_uzi_erp_accounts', {
      p_customers: customers,
    })
    if (identityError) throw new Error(identityError.message)
    const live = projectCustomers(customers, identities ?? [])
    const accounts = scopeCustomers(live, profile.role, profile.account_id, request.includeArchived === true)
    if (request.action === 'create-order') {
      const parent = accounts.find((account) => account.id === request.accountId && !account.parent_id)
      const sub = accounts.find((account) => account.id === request.subAccountId && account.parent_id === parent?.id)
      if (!parent || !sub || parent.status !== 'active' || sub.status !== 'active' || sub.source !== 'uzi_erp') {
        return json({ error: '客户已停用、移除或类别已变更，请重新选择客户' }, 409)
      }
      if (!['admin', 'checker', 'customer', 'fin_customer'].includes(profile.role))
        return json({ error: '无下单权限' }, 403)
      const snapshot = {
        account: { account_name: parent.account_name, company_name: parent.company_name },
        sub_account: {
          id: sub.id,
          account_name: sub.account_name,
          inn: sub.inn,
          account_type: sub.account_type,
          uzi_erp_customer_id: sub.uzi_erp_customer_id,
        },
        captured_at: new Date().toISOString(),
      }
      const { data: order, error } = await admin.rpc('create_live_customer_order', {
        p_caller: auth.user.id,
        p_account: parent.id,
        p_sub: sub.id,
        p_items: request.items,
        p_remark: request.remark ?? null,
        p_snapshot: snapshot,
      })
      if (error) return json({ error: error.message }, 400)
      return json({ order })
    }
    return json({ accounts, source: 'uzi_erp', retrieved_at: new Date().toISOString() })
  } catch (error) {
    console.error('[uzi-erp-customers] live read failed:', error)
    return json({ error: '暂时无法读取 UziERP 客户资料，请稍后重试' }, 502)
  }
})
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

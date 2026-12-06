import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  projectCustomers,
  scopeCustomers,
  validateCustomers,
  validateIdentityTransitions,
  type LocalAccount,
} from '../_shared/live-customers.ts'
import { readCustomerSnapshot } from '../_shared/customer-snapshot.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const PAGE_SIZE = 500
const MAX_IDENTITIES = 100_000

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  let request: {
    action?: 'list' | 'sync' | 'create-order'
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
  if (!request || (request.action && !['list', 'sync', 'create-order'].includes(request.action))) {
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
  let authUserId: string | null = null
  let profile: { role: string; account_id: string }
  // A server-owned service credential may run directory maintenance without
  // impersonating a customer's session. This path never permits order creation.
  let serviceSync = request.action === 'sync' && jwt === b2bKey
  if (request.action === 'sync' && !serviceSync) {
    const maintenance = createClient(b2bUrl, b2bKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: authorized, error: authorizationError } = await maintenance.rpc(
      'authorize_customer_directory_maintenance',
    )
    serviceSync = !authorizationError && authorized === true
  }
  if (serviceSync) {
    profile = { role: 'admin', account_id: '00000000-0000-0000-0000-000000000000' }
  } else {
    const { data: auth, error: authError } = await admin.auth.getUser(jwt)
    if (authError || !auth?.user) return json({ error: 'invalid authorization token' }, 401)
    authUserId = auth.user.id
    const { data, error: profileError } = await admin
      .from('users')
      .select('role,account_id')
      .eq('id', auth.user.id)
      .single()
    if (
      profileError ||
      !data ||
      !['admin', 'checker', 'finance', 'warehouse', 'customer', 'fin_customer'].includes(data.role)
    ) {
      return json({ error: '无客户资料访问权限' }, 403)
    }
    profile = data
  }
  if (request.action === 'sync' && profile.role !== 'admin') return json({ error: '仅管理员可同步客户身份' }, 403)
  const snapshotStartedAt = new Date().toISOString()
  if (request.action === 'create-order') {
    if (!authUserId) return json({ error: '订单需要真实用户登录' }, 401)
    if (!request.accountId || !request.subAccountId || !Array.isArray(request.items)) {
      return json({ error: '订单客户或明细参数无效' }, 400)
    }
    if (!['admin', 'checker', 'customer', 'fin_customer'].includes(profile.role)) {
      return json({ error: '无下单权限' }, 403)
    }
    try {
      if (['customer', 'fin_customer'].includes(profile.role)) {
        const { data: ownAccount, error: ownError } = await admin
          .from('accounts')
          .select('id,parent_id')
          .eq('id', profile.account_id)
          .single()
        if (ownError || !ownAccount || (ownAccount.parent_id ?? ownAccount.id) !== request.accountId) {
          return json({ error: '无权为其他客户下单' }, 403)
        }
      }
      const [parentResult, subResult] = await Promise.all([
        admin.from('accounts').select('*').eq('id', request.accountId).single(),
        admin.from('accounts').select('*').eq('id', request.subAccountId).single(),
      ])
      if (parentResult.error || subResult.error) throw new Error('客户关联不存在')
      const parent = parentResult.data
      const sub = subResult.data
      if (
        parent.parent_id ||
        parent.uzi_erp_archived ||
        parent.status !== 'active' ||
        sub.parent_id !== parent.id ||
        sub.uzi_erp_archived ||
        !sub.uzi_erp_customer_id
      )
        return json({ error: '客户关联已变化，请重新选择客户' }, 409)

      const query = new URLSearchParams({
        select: 'id,category,tax_number,customer_name,account_level,is_active',
        id: `eq.${sub.uzi_erp_customer_id}`,
        limit: '2',
      })
      const sourceResponse = await fetch(`${parsed.origin}/rest/v1/contract_customers?${query}`, {
        signal: AbortSignal.timeout(15_000),
        headers: { apikey: erpKey, Authorization: `Bearer ${erpKey}`, Accept: 'application/json' },
      })
      if (!sourceResponse.ok) throw new Error(`UziERP 客户校验失败 (${sourceResponse.status})`)
      const sourceRows = await sourceResponse.json()
      if (!Array.isArray(sourceRows) || sourceRows.length !== 1) {
        return json({ error: '客户已停用、移除或身份不唯一，请联系管理员同步客户资料' }, 409)
      }
      const [customer] = validateCustomers(sourceRows)
      if (
        !customer.is_active ||
        customer.category !== parent.uzi_erp_category_key ||
        customer.id !== sub.uzi_erp_customer_id
      )
        return json({ error: '客户类别或状态已变化，请管理员先同步客户资料' }, 409)

      const taxNumber = String(customer.tax_number ?? '').trim()
      const snapshot = {
        account: { account_name: customer.category, company_name: customer.category },
        sub_account: {
          id: sub.id,
          account_name: customer.customer_name,
          inn: ['', '-', '0', '无'].includes(taxNumber) ? '-' : taxNumber,
          account_type: ['1_public', '2_cash', '3_export'][customer.account_level - 1],
          uzi_erp_customer_id: customer.id,
        },
        captured_at: new Date().toISOString(),
      }
      const { data: order, error } = await admin.rpc('create_live_customer_order', {
        p_caller: authUserId,
        p_account: parent.id,
        p_sub: sub.id,
        p_items: request.items,
        p_remark: request.remark ?? null,
        p_snapshot: snapshot,
      })
      if (error) return json({ error: error.message }, 400)
      return json({ order })
    } catch (error) {
      console.error('[uzi-erp-customers] live order validation failed:', error)
      return json({ error: '暂时无法验证客户资料，请稍后重试' }, 502)
    }
  }
  try {
    const customers = await readCustomerSnapshot(parsed.origin, erpKey)
    const currentIdentities: LocalAccount[] = []
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error: accountsError } = await admin
        .from('accounts')
        .select('*')
        .is('legacy_retired_at', null)
        .neq('id', '00000000-0000-0000-0000-000000000000')
        .order('id')
        .range(offset, offset + PAGE_SIZE - 1)
      if (accountsError) throw new Error(accountsError.message)
      currentIdentities.push(...((data ?? []) as LocalAccount[]))
      if (currentIdentities.length > MAX_IDENTITIES) throw new Error('B2B 客户身份数量超过同步上限')
      if ((data ?? []).length < PAGE_SIZE) break
    }

    let identities = currentIdentities
    if (request.action === 'sync') {
      validateIdentityTransitions(customers, identities)
      // The explicit admin sync is the only directory operation that mutates
      // identity links. Ordinary reads and order validation stay read-only.
      const { data, error: identityError } = await admin.rpc('sync_uzi_erp_customer_identities', {
        p_customers: customers,
        p_started_at: snapshotStartedAt,
      })
      if (identityError) throw new Error(identityError.message)
      identities = data ?? []
    }
    const live = projectCustomers(customers, identities ?? [])
    const accounts = scopeCustomers(live, profile.role, profile.account_id, request.includeArchived === true)
    return json({ accounts, source: 'uzi_erp', retrieved_at: new Date().toISOString() })
  } catch (error) {
    const message = error instanceof Error ? error.message : '客户目录处理失败'
    console.error('[uzi-erp-customers] live read failed:', message)
    const status = /客户组|客户列表；为避免误归档|请管理员确认|快照已过时/.test(message) ? 409 : 502
    return json({ error: status === 409 ? message : '暂时无法读取 UziERP 客户资料，请稍后重试' }, status)
  }
})
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

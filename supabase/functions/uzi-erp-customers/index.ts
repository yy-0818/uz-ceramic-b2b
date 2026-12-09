import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  projectCustomers,
  scopeCustomers,
  validateCustomers,
  validateIdentityTransitions,
  type LocalAccount,
} from '../_shared/live-customers.ts'
import { readCustomerSnapshot } from '../_shared/customer-snapshot.ts'
import { withLedger, readAll, readLedgerCatalog, quoteOrder } from '../_shared/ledger-price-service.ts'
import { readExchangeRates } from '../_shared/cbu-exchange-rate.ts'
import { findLedgerCustomer } from '../_shared/ledger-pricing.ts'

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
    action?: 'list' | 'sync' | 'create-order' | 'quote' | 'price-config' | 'refresh-cache'
    source?: 'erp' | 'ledger'
    includeArchived?: boolean
    includePricing?: boolean
    accountId?: string
    subAccountId?: string
    items?: unknown[]
    remark?: string
    country?: string
  }
  try {
    request = await req.json()
  } catch {
    return json({ error: 'invalid json body' }, 400)
  }
  if (
    !request ||
    (request.action &&
      !['list', 'sync', 'create-order', 'quote', 'price-config', 'refresh-cache'].includes(request.action))
  ) {
    return json(
      { code: 'UNSUPPORTED_ACTION', error: '后台不支持此操作，请检查前端与 uzi-erp-customers 的部署版本是否一致。' },
      400,
    )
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
  const readLedger = () => withLedger(createClient, (key) => Deno.env.get(key), readLedgerCatalog)
  if (request.action === 'refresh-cache') {
    const source = request.source
    if (source !== undefined && source !== 'erp' && source !== 'ledger') {
      return json({ error: 'Invalid refresh source' }, 400)
    }
    const token = Deno.env.get(
      source === 'erp'
        ? 'ACCOUNT_DIRECTORY_ERP_EVENT_TOKEN'
        : source === 'ledger'
          ? 'ACCOUNT_DIRECTORY_LEDGER_EVENT_TOKEN'
          : 'ACCOUNT_DIRECTORY_REFRESH_TOKEN',
    )
    if (!token || req.headers.get('x-account-directory-token') !== token) return json({ error: 'Forbidden' }, 403)
    const observed = new Date().toISOString()
    const readSources = {
      erp: async () => {
        const rows = await readCustomerSnapshot(parsed.origin, erpKey)
        if (!rows.length) throw new Error('UziERP customer directory is empty')
        return rows
      },
      ledger: async () => {
        const catalog = await readLedger()
        if (!catalog.tables.length || !catalog.prices.length) throw new Error('Ledger price catalog is empty')
        return catalog
      },
      rates: async () => {
        const rows = await readExchangeRates()
        if (!rows.length) throw new Error('CBU rates are empty')
        return rows
      },
    }
    const sources = source ? [source] : (['erp', 'ledger', 'rates'] as const)
    const results = await Promise.allSettled(sources.map((key) => readSources[key]()))
    const snapshots: Record<string, unknown> = {}
    const failures: string[] = []
    results.forEach((result, index) => {
      const source = sources[index]!
      if (result.status === 'fulfilled') snapshots[source] = result.value
      else {
        failures.push(source)
        console.error('[account-directory] refresh failed', source, String(result.reason))
      }
    })
    if (failures.length === sources.length) return json({ failures }, 502)
    const { data, error } = await admin.rpc('store_account_directory_cache', {
      p_snapshots: snapshots,
      p_observed_at: observed,
    })
    if (error) {
      console.error('[account-directory] cache write failed', error.message)
      return json({ error: 'Cache write failed' }, 502)
    }
    return json({ changed: data, failures })
  }
  let authUserId: string | null = null
  let profile: { role: string; account_id: string }
  // Trusted server maintenance may read prices without impersonating
  // a customer. Order creation and customer-scoped quotes still need a user.
  const maintenanceAction =
    ['sync', 'price-config'].includes(request.action ?? '') ||
    (request.action === 'list' && request.includePricing === true)
  let serviceSync = maintenanceAction && jwt === b2bKey
  if (maintenanceAction && !serviceSync) {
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
      .select('role,account_id,staff_disabled')
      .eq('id', auth.user.id)
      .single()
    if (profileError || !data || data.staff_disabled || !['admin', 'customer', 'fin_customer'].includes(data.role)) {
      return json({ error: '无客户资料访问权限' }, 403)
    }
    profile = data
  }
  if (request.action === 'sync' && profile.role !== 'admin') return json({ error: '仅管理员可同步客户身份' }, 403)
  if (request.action === 'price-config') {
    if (profile.role !== 'admin') return json({ error: '仅管理员可读取完整价格表' }, 403)
    try {
      const result = await withLedger(
        createClient,
        (key) => Deno.env.get(key),
        async (source) => {
          const [catalog, customers, accounts] = await Promise.all([
            readLedgerCatalog(source),
            readCustomerSnapshot(parsed.origin, erpKey),
            readAll(() =>
              admin
                .from('accounts')
                .select('id,parent_id,uzi_erp_customer_id', { count: 'exact' })
                .not('parent_id', 'is', null)
                .eq('uzi_erp_archived', false)
                .order('id'),
            ),
          ])
          return {
            ...accountPricing(catalog, customers, accounts),
            ledger_customers: catalog.customers,
            assignments: catalog.assignments,
          }
        },
      )
      return json(result)
    } catch (error) {
      console.error('[pricing] read failed', error instanceof Error ? error.message : 'unknown')
      return json({ error: '暂时无法读取流水账价格表及账户对应关系，请稍后重试' }, 502)
    }
  }
  const snapshotStartedAt = new Date().toISOString()
  if (request.action === 'create-order' || request.action === 'quote') {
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
      if (request.country !== undefined && (typeof request.country !== 'string' || request.country.length > 128))
        return json({ error: '出口地区无效' }, 400)
      const quote = await withLedger(
        createClient,
        (key) => Deno.env.get(key),
        (source) =>
          quoteOrder(
            admin,
            source,
            authUserId!,
            parent.id,
            sub.id,
            request.items!,
            request.country?.trim() ?? '',
            new Date(),
            customer,
          ),
      )
      if (request.action === 'quote') return json({ quote })
      const { data: order, error } = await admin.rpc('create_live_customer_order', {
        p_caller: authUserId,
        p_account: parent.id,
        p_sub: sub.id,
        p_items: request.items,
        p_remark: request.remark ?? null,
        p_snapshot: snapshot,
        p_quote: quote,
      })
      if (error) return json({ error: error.message }, 400)
      return json({ order })
    } catch (error) {
      console.error('[uzi-erp-customers] live order validation failed:', error)
      return json({ error: '暂时无法验证客户或获取价格，请稍后重试' }, 502)
    }
  }
  try {
    const cachedDirectory = profile.role === 'admin' && request.includePricing === true
    const cache = new Map<string, { payload: unknown; changed_at: string; observed_at: string }>()
    if (cachedDirectory) {
      const { data, error } = await admin
        .from('account_directory_cache')
        .select('source,payload,changed_at,observed_at')
      if (error) throw new Error(error.message)
      for (const row of data ?? []) cache.set(row.source, row)
    }
    const cachedErp = cache.get('erp')
    const syncing = request.action === 'sync'
    const customers =
      !syncing && cachedErp
        ? (cachedErp.payload as Awaited<ReturnType<typeof readCustomerSnapshot>>)
        : await readCustomerSnapshot(parsed.origin, erpKey)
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
    if (cachedDirectory && syncing) {
      const { error } = await admin.rpc('store_account_directory_cache', {
        p_snapshots: { erp: customers },
        p_observed_at: snapshotStartedAt,
      })
      if (error) console.error('[account-directory] sync cache write failed', error.message)
    }
    const directory = {
      accounts,
      source: 'uzi_erp',
      retrieved_at: !syncing && cachedErp ? cachedErp.observed_at : new Date().toISOString(),
    }
    if (profile.role !== 'admin' || request.includePricing !== true) return json(directory)
    const ledger = cache.get('ledger')
    const rates = cache.get('rates')
    const [pricing, fx] = await Promise.allSettled([
      ledger ? (ledger.payload as Awaited<ReturnType<typeof readLedgerCatalog>>) : readLedger(),
      rates ? (rates.payload as Awaited<ReturnType<typeof readExchangeRates>>) : readExchangeRates(),
    ])
    if (pricing.status === 'rejected') console.error('[pricing] directory read failed', String(pricing.reason))
    if (fx.status === 'rejected') console.error('[pricing] CBU read failed', String(fx.reason))
    const exchangeRates = fx.status === 'fulfilled' ? fx.value : []
    const usd = exchangeRates.find((rate) => rate.currency === 'USD')
    return json({
      ...directory,
      pricing: pricing.status === 'fulfilled' ? accountPricing(pricing.value, customers, accounts) : null,
      exchangeRates,
      exchangeRate: usd
        ? {
            uzsPerUsd: usd.uzsPerUnit,
            effectiveDate: usd.effectiveDate,
            fetchedAt: rates?.observed_at ?? new Date().toISOString(),
          }
        : null,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '客户目录处理失败'
    console.error('[uzi-erp-customers] live read failed:', message)
    const status = /客户组|客户列表；为避免误归档|请管理员确认|快照已过时/.test(message) ? 409 : 502
    return json({ error: status === 409 ? message : '暂时无法读取 UziERP 客户资料，请稍后重试' }, status)
  }
})
function accountPricing(
  catalog: Awaited<ReturnType<typeof readLedgerCatalog>>,
  customers: Awaited<ReturnType<typeof readCustomerSnapshot>>,
  accounts: Pick<LocalAccount, 'id' | 'parent_id' | 'uzi_erp_customer_id' | 'uzi_erp_archived'>[],
) {
  const customersById = new Map(customers.map((customer) => [customer.id, customer]))
  return {
    codes: catalog.codes,
    tables: catalog.tables,
    prices: catalog.prices,
    customers: accounts.flatMap((account) => {
      if (!account.parent_id || account.uzi_erp_archived || !account.uzi_erp_customer_id) return []
      const live = customersById.get(account.uzi_erp_customer_id)
      if (!live?.is_active) return []
      const customer = findLedgerCustomer(live, catalog.customers)
      return [
        {
          account_id: account.id,
          parent_id: account.parent_id,
          erp_customer_id: live.id,
          name: live.customer_name,
          category: live.category,
          account_level: live.account_level,
          ledger_customer_id: customer?.id ?? null,
          check_mode: customer?.check_mode ?? null,
          assignments: catalog.assignments.filter((assignment) => assignment.customer_id === customer?.id),
        },
      ]
    }),
  }
}
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

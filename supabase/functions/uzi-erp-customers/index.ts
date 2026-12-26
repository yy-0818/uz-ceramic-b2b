import { projectDifferences } from './review.ts'
import { review } from './review.ts'
import { projectFulfillment } from './fulfillment.ts'
import { gridArgs } from './salesGrid.ts'
import { historyParams, type HistoryQuery } from './history.ts'
import { warehouseInventory, inventoryReservations } from '../_shared/inventory-report.ts'
import { MissingShareRules, readShareReport, validDay } from '../_shared/stock-share.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  projectCustomers,
  scopeCustomers,
  type ErpCustomer,
  validateIdentityTransitions,
  type LocalAccount,
} from '../_shared/live-customers.ts'
import {
  ledgerDirectory,
  financialSnapshot,
  attachLedger,
  balanceRows,
  platformPending,
} from '../_shared/ledger-directory.ts'
import { withLedger, readAll, readLedgerCatalog, quoteOrder, readSalesRate } from '../_shared/ledger-price-service.ts'
import { readExchangeRates } from '../_shared/cbu-exchange-rate.ts'
import { accountPricing, scopedPriceList } from './directory-pricing.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Max-Age': '600',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const PAGE_SIZE = 500
const MAX_IDENTITIES = 100_000

let firstRequest = true
Deno.serve(async (req) => {
  const started = Date.now()
  const first = firstRequest
  firstRequest = false
  const timing: string[] = []
  const elapsed = (name: string, from = started) => timing.push(name + ';dur=' + Math.round(Date.now() - from))

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  let request: HistoryQuery & {
    salesGrid?: unknown
    invoiceDocs?: { customer: number; doc: string }[]
    fulfillment?: { order?: string; doc?: string }
    review?: Record<string, unknown>
    day?: string
    action?:
      | 'prices'
      | 'inventory'
      | 'inventory-sync'
      | 'order-review'
      | 'reservations'
      | 'stock-share'
      | 'history'
      | 'statement'
      | 'balances'
      | 'list'
      | 'sync'
      | 'edit-order'
      | 'create-order'
      | 'quote'
      | 'price-config'
      | 'refresh-cache'
    source?: 'erp' | 'ledger'
    loginOnly?: boolean
    includeArchived?: boolean
    includePricing?: boolean
    accountId?: string
    subAccountId?: string
    previewOnly?: boolean
    orderId?: string
    revision?: number
    operationId?: string
    duplicateOf?: string
    expected?: unknown[]
    sitePrice?: boolean
    items?: unknown[]
    truckNo?: string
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
      ![
        'prices',
        'inventory',
        'inventory-sync',
        'order-review',
        'reservations',
        'stock-share',
        'history',
        'statement',
        'balances',
        'list',
        'sync',
        'edit-order',
        'create-order',
        'quote',
        'price-config',
        'refresh-cache',
      ].includes(request.action))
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
  if (!b2bUrl || !b2bKey) return json({ error: '后台未配置' }, 503)
  const directorySource = ledgerDirectory('{}')
  const admin = createClient(b2bUrl, b2bKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const ledgerEnv = (key: string) => Deno.env.get(key.startsWith('LEDGER_') ? 'B2B_' + key : key)
  const fromLedger = <T>(fn: (source: any) => Promise<T>) => withLedger(createClient, ledgerEnv, fn)
  const readLedger = () => fromLedger(readLedgerCatalog)
  const readDirectory = () => fromLedger((source) => directorySource.read(source))

  if (request.action === 'refresh-cache') {
    const source = request.source
    if (source !== undefined && source !== 'erp' && source !== 'ledger') {
      return json({ error: 'Invalid refresh source' }, 400)
    }
    if (source === 'erp') return json({ error: 'Retired source' }, 403)
    const token = Deno.env.get(
      source === 'ledger' ? 'ACCOUNT_DIRECTORY_LEDGER_EVENT_TOKEN' : 'ACCOUNT_DIRECTORY_REFRESH_TOKEN',
    )
    if (!token || req.headers.get('x-account-directory-token') !== token) return json({ error: 'Forbidden' }, 403)
    const observed = new Date().toISOString()
    // Keep the historical cache slot name for database compatibility.
    const readSources = {
      erp: readDirectory,
      ledger: async () =>
        fromLedger(async (client) => {
          const catalog = await readLedgerCatalog(client)
          if (!catalog.tables.length || !catalog.prices.length) throw Error('Ledger price catalog is empty')
          return { ...catalog, origin: 'ledger-v2', finance: await financialSnapshot(client) }
        }),
      rates: async () => {
        const rows = await readExchangeRates()
        if (!rows.length) throw Error('CBU rates are empty')
        return rows
      },
    }
    const sources = source ? (['erp', 'ledger'] as const) : (['erp', 'ledger', 'rates'] as const)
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
    if (failures.includes('erp')) {
      const { error: alertError } = await admin.rpc('record_ledger_issues', {
        problems: { sync: '流水账客户目录读取失败或编号重复，请检查数据源' },
        observed,
      })
      if (alertError) console.error('[account-directory] alert failed', alertError.code)
    }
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
  let permissions: string[] | null = null
  const allowed = (key: string) => permissions === null || permissions.includes(key)
  let authUserId: string | null = null
  const gridRequest = request.salesGrid !== undefined
  if (
    gridRequest &&
    (request.action !== 'history' ||
      request.mode !== 'sales' ||
      request.fulfillment !== undefined ||
      request.invoiceDocs !== undefined)
  )
    return json({ error: 'Forbidden' }, 403)
  const loginRequest = request.action === 'list' && request.loginOnly === true
  const ownFields = 'id,parent_id,status,uzi_erp_archived,legacy_retired_at,can_view_balance,can_view_prices'
  type Own = {
    id: string
    parent_id: string | null
    status: string
    uzi_erp_archived: boolean
    legacy_retired_at: string | null
    can_view_balance: boolean
    can_view_prices: boolean
  }
  let profile: { role: string; account_id: string; own?: Own | null; family?: LocalAccount[] }
  // Trusted server maintenance may read prices without impersonating
  // a customer. Order creation and customer-scoped quotes still need a user.
  const maintenanceAction =
    request.action === 'balances' ||
    ['sync', 'price-config', 'stock-share'].includes(request.action ?? '') ||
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
  } else if (loginRequest) {
    const caller = createClient(b2bUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: 'Bearer ' + jwt } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const [verified, identity] = await Promise.all([admin.auth.getUser(jwt), caller.rpc('catalog_login_identity')])
    if (verified.error || !verified.data?.user) return json({ error: 'invalid authorization token' }, 401)
    if (
      identity.error ||
      identity.data?.id !== verified.data.user.id ||
      !identity.data.own ||
      !['customer', 'fin_customer'].includes(identity.data.role)
    )
      return json({ error: '账户不可用' }, 403)
    authUserId = verified.data.user.id
    profile = identity.data
  } else {
    const { data: auth, error: authError } = await admin.auth.getUser(jwt)
    if (authError || !auth?.user) return json({ error: 'invalid authorization token' }, 401)
    authUserId = auth.user.id
    if (request.salesGrid !== undefined) elapsed('verify_user')
    const profileAt = Date.now()
    const fields = 'role,account_id,staff_disabled,staff_permissions'
    const { data, error: profileError } = await admin
      .from('users')
      .select(gridRequest ? fields + ',own:accounts!users_account_id_fkey(' + ownFields + ')' : fields)
      .eq('id', auth.user.id)
      .single<typeof profile & { staff_disabled: boolean; staff_permissions: string[] | null }>()
    if (gridRequest) elapsed('profile', profileAt)
    if (
      !profileError &&
      data &&
      !data.staff_disabled &&
      data.role === 'guest' &&
      request.action === 'inventory' &&
      (data.staff_permissions === null || data.staff_permissions?.includes('inventory'))
    ) {
      try {
        return json({ rows: await fromLedger(warehouseInventory) })
      } catch {
        return json({ error: 'Inventory unavailable' }, 502)
      }
    }
    if (!profileError && data?.role === 'admin' && data.staff_permissions != null) {
      permissions = data.staff_permissions
      const required: Record<string, string[]> = {
        inventory: ['inventory'],
        reservations: ['inventory'],
        'stock-share': ['receipts'],
        prices: ['prices'],
        'price-config': ['prices'],
        history: ['orders'],
        statement: ['finance'],
        balances: ['finance'],
        sync: ['accounts'],
        'create-order': ['checkout'],
        'edit-order': ['orders'],
        quote: ['checkout', 'orders'],
        list: ['accounts', 'checkout', 'orders', 'finance', 'prices', 'assign', 'warehouse', 'chat'],
      }
      if (!required[request.action ?? 'list']?.some(allowed)) return json({ error: 'Forbidden' }, 403)
    }
    if (profileError || !data || data.staff_disabled || !['admin', 'customer', 'fin_customer'].includes(data.role)) {
      return json({ error: '无客户资料访问权限' }, 403)
    }
    profile = data
  }
  let familyId: string | undefined
  let child: { id: string; can_view_balance: boolean; can_view_prices: boolean } | null = null
  if (profile.role !== 'admin') {
    const own =
      loginRequest || gridRequest
        ? profile.own
        : (await admin.from('accounts').select(ownFields).eq('id', profile.account_id).single<Own>()).data
    if (
      !own ||
      own.id !== profile.account_id ||
      own.status !== 'active' ||
      own.uzi_erp_archived ||
      own.legacy_retired_at
    )
      return json({ error: '账户不可用' }, 403)
    if (authUserId && request.action === 'order-review' && own.parent_id) {
      const { data, error } = await admin
        .from('direct_child_orders')
        .select('child_id')
        .eq('child_id', own.id)
        .eq('owner_id', own.parent_id)
        .maybeSingle()
      return json({ review: error ? null : !data })
    }
    if (authUserId && request.action === 'inventory-sync') {
      if (own.parent_id) {
        const { data: grant, error } = await admin.rpc('child_inventory_access', { p_user: authUserId })
        if (error || grant?.child !== own.id || grant.parent !== own.parent_id || grant.inventory !== true)
          return json({ error: 'Forbidden' }, 403)
      }
      const { data } = await admin.from('ledger_inventory_sync_state').select('fetched_at').maybeSingle()
      return json({ syncedAt: data?.fetched_at ?? null })
    }
    // Keep all siblings for parent status aggregation. scopeCustomers still
    // restricts the final response to the authenticated user's permissions.
    if (request.action === 'list' || request.action === 'history' || request.action === 'statement')
      familyId = own.parent_id ?? own.id
    if (own.parent_id) {
      child = own
      if (
        (request.subAccountId && request.subAccountId !== own.id) ||
        (request.action === 'balances' && !own.can_view_balance) ||
        (request.action === 'prices' && !own.can_view_prices)
      )
        return json({ error: '未获主账户授权' }, 403)
    }
  }
  if (request.action === 'inventory-sync' || request.action === 'order-review') return json({ error: 'Forbidden' }, 403)
  if (loginRequest && !familyId) return json({ error: 'Customer login required' }, 403)
  elapsed('identity')
  const hidePrices = !!child && !child.can_view_prices
  if (request.action === 'inventory' || request.action === 'reservations') {
    if (!authUserId || (profile.role !== 'admin' && request.action === 'inventory'))
      return json({ error: 'Forbidden' }, 403)
    const caller = profile.role === 'admin' ? null : authUserId
    if (child) {
      const { data: grant, error } = await admin.rpc('child_inventory_access', { p_user: authUserId })
      if (error || grant?.child !== child.id || grant.reservations !== true) return json({ error: 'Forbidden' }, 403)
    }
    try {
      const rows =
        request.action === 'inventory'
          ? await fromLedger(warehouseInventory)
          : await fromLedger((source) => inventoryReservations(source, admin, caller))
      return json({ rows })
    } catch (e) {
      console.error('[inventory]', String(e))
      return json({ error: 'Inventory unavailable' }, 502)
    }
  }
  if (request.action === 'stock-share') {
    const day = request.day
    if ((!serviceSync && !authUserId) || !day || typeof day !== 'string' || !validDay(day))
      return json({ error: '无效日期或账户' }, 400)
    const caller = profile.role === 'admin' ? null : authUserId
    try {
      return json(await fromLedger((source) => readShareReport(source, admin, day, caller)))
    } catch (e) {
      console.error('[stock-share]', String(e))
      if (!caller && e instanceof MissingShareRules) return json({ error: e.message }, 503)
      return json({ error: '流水账分配或入库数据读取失败，请检查同步与读取权限' }, 502)
    }
  }
  if (request.action === 'sync' && profile.role !== 'admin') return json({ error: '仅管理员可同步客户身份' }, 403)
  if (request.action === 'price-config') {
    if (profile.role !== 'admin') return json({ error: '仅管理员可读取完整价格表' }, 403)
    try {
      const result = await withLedger(createClient, ledgerEnv, async (source) => {
        const [catalog, customers, accounts] = await Promise.all([
          readLedgerCatalog(source),
          directorySource.read(source),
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
      })
      return json(result)
    } catch (error) {
      console.error('[pricing] read failed', error instanceof Error ? error.message : 'unknown')
      return json({ error: '暂时无法读取流水账价格表及账户对应关系，请稍后重试' }, 502)
    }
  }
  const snapshotStartedAt = new Date().toISOString()
  if (request.action === 'create-order' || request.action === 'edit-order' || request.action === 'quote') {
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

      if (request.action === 'edit-order') {
        if (profile.role !== 'customer' || !request.orderId || !Number.isInteger(request.revision))
          return json({ error: 'INVALID_EDIT' }, 400)
        const { data: original, error } = await admin
          .from('orders')
          .select('created_by,customer_snapshot,order_items(price_snapshot)')
          .eq('id', request.orderId)
          .eq('account_id', parent.id)
          .eq('sub_account_id', sub.id)
          .single()
        if (error || !original || (child && original.created_by !== authUserId))
          return json({ error: 'FORBIDDEN' }, 403)
        request.country = original.order_items[0]?.price_snapshot?.country ?? ''
        request.sitePrice = original.customer_snapshot?.site_price === true
      }
      const validated = await fromLedger(async (source) => {
        const customer = (await directorySource.read(source, sub.uzi_erp_customer_id))[0]
        if (!customer) return json({ error: '客户已停用、移除或身份不唯一，请联系管理员同步客户资料' }, 409)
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
            company_name: customer.account_level === 2 ? null : customer.contract_company?.trim() || null,
            inn: ['', '-', '0', '无'].includes(taxNumber) ? '-' : taxNumber,
            account_type: ['1_public', '2_cash', '3_export'][customer.account_level - 1],
            uzi_erp_customer_id: customer.id,
          },
          site_price: request.sitePrice === true,
          captured_at: new Date().toISOString(),
        }
        if (request.country !== undefined && (typeof request.country !== 'string' || request.country.length > 128))
          return json({ error: '出口地区无效' }, 400)
        const resolveQuote = (pending: boolean) =>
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
            pending,
            request.sitePrice === true,
          )
        const creating = request.action === 'create-order'
        const quote =
          request.action === 'edit-order'
            ? await resolveQuote(false)
            : hidePrices && creating
              ? await resolveQuote(false).catch(() => resolveQuote(true))
              : await resolveQuote(
                  hidePrices || (creating && Array.isArray(request.expected) && request.expected.length === 0),
                )
        if (request.action === 'quote') return json({ quote })
        // Credit is informational. Its availability must not gate orders.
        Object.assign(snapshot, { ledger_customer_id: customer.ledger_customer_id })
        return { snapshot, quote }
      })
      if (validated instanceof Response) return validated
      const { snapshot, quote } = validated
      if (request.action === 'edit-order') {
        if (request.previewOnly === true) {
          const lines = quote.items as Array<{ unit_price: number | null; line_total: number | null }>
          return json({
            amount:
              hidePrices || lines.some((l) => l.unit_price == null || l.line_total == null)
                ? null
                : lines.reduce((n, l) => n + Number(l.line_total), 0),
          })
        }
        const { error } = await admin.rpc('submit_order_edit', {
          p_id: request.orderId,
          p_actor: authUserId,
          p_revision: request.revision,
          p_sub: sub.id,
          p_quote: quote,
          p_remark: request.remark ?? '',
        })
        return error ? json({ error: error.message }, 409) : json({ accepted: true })
      }
      const plate = typeof request.truckNo === 'string' ? request.truckNo.trim().toUpperCase() : ''
      if (!/[\p{L}\p{N}]/u.test(plate) || plate.length > 32 || /[\p{Cc}<>]/u.test(plate))
        return json({ error: '请填写有效车牌号' }, 400)
      Object.assign(snapshot, { truck_no: plate })
      const confirmed = request.operationId !== undefined || request.expected !== undefined
      if (!confirmed && profile.role === 'customer' && profile.account_id === parent.id)
        return json({ error: 'INVALID_CONFIRMATION' }, 400)
      if (confirmed && (!request.operationId || !Array.isArray(request.expected)))
        return json({ error: 'INVALID_CONFIRMATION' }, 400)
      const { data: order, error } = await admin.rpc(
        confirmed ? 'submit_customer_order' : 'create_live_customer_order',
        {
          ...(confirmed
            ? {
                p_operation: request.operationId,
                p_country: request.country?.trim() ?? '',
                p_expected:
                  hidePrices || request.expected?.length === 0
                    ? quote.items.map((item: any) => {
                        const copy = { ...item }
                        if (item.price_snapshot?.sales_rate != null) copy.sales_rate = item.price_snapshot.sales_rate
                        delete copy.price_snapshot
                        return copy
                      })
                    : request.expected,
              }
            : {}),
          p_caller: authUserId,
          p_account: parent.id,
          p_sub: sub.id,
          p_items: request.items,
          p_remark: request.remark ?? null,
          p_snapshot: confirmed && request.duplicateOf ? { ...snapshot, duplicateOf: request.duplicateOf } : snapshot,
          p_quote: quote,
        },
      )
      if (error) return json({ error: error.message }, 400)
      return json({ order: hidePrices ? { id: order.id, order_no: order.order_no, status: order.status } : order })
    } catch (error) {
      if (error instanceof Error && error.message === '商品未分配给当前客户')
        return json({ error: 'STOCK_SCOPE_DENIED' }, 409)
      if (error instanceof Error && error.message === 'SALES_RATE_UNAVAILABLE')
        return json({ error: error.message }, 503)
      console.error('[uzi-erp-customers] live order validation failed:', error)
      return json({ error: '暂时无法验证客户或获取价格，请稍后重试' }, 502)
    }
  }
  try {
    const liveLogin = loginRequest && !!familyId
    const cache = new Map<string, { payload: unknown; changed_at: string; observed_at: string }>()
    if (gridRequest && !authUserId) return json({ error: 'Forbidden' }, 403)
    // Sales access is always checked against the live directory, never a cached identity.
    if (!liveLogin && !gridRequest) {
      const { data, error } = await admin
        .from('account_directory_cache')
        .select('source,payload,changed_at,observed_at')
      if (error) throw new Error(error.message)
      for (const row of data ?? []) cache.set(row.source, row)
    }
    if (
      (cache.get('ledger')?.payload as { origin?: string })?.origin !== 'ledger-v2' ||
      Date.now() - Date.parse(cache.get('ledger')!.observed_at) > 600000
    )
      cache.delete('ledger')
    const saved = cache.get('erp')
    const cachedErp =
      saved &&
      Array.isArray(saved.payload) &&
      saved.payload.length &&
      saved.payload.every((row) => Number.isSafeInteger(row.ledger_customer_id)) &&
      Date.now() - Date.parse(saved.observed_at) < 600000
        ? saved
        : undefined
    const syncing = request.action === 'sync'
    const loadIdentities = async () => {
      if (liveLogin && Array.isArray(profile.family)) return profile.family
      if (gridRequest) {
        return readAll(() => {
          const links = admin
            .from('accounts')
            .select(
              'id,parent_id,status,legacy_retired_at,uzi_erp_archived,uzi_erp_category_key,uzi_erp_customer_id,can_view_prices',
              { count: 'exact' },
            )
            .is('legacy_retired_at', null)
            .eq('status', 'active')
            .not('uzi_erp_archived', 'is', true)
            .neq('id', '00000000-0000-0000-0000-000000000000')
          if (familyId) links.or(`id.eq.${familyId},parent_id.eq.${familyId}`)
          return links.order('id')
        }, 1000)
      }
      const rows: LocalAccount[] = []
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const identitiesQuery = admin
          .from('accounts')
          .select('*')
          .is('legacy_retired_at', null)
          .neq('id', '00000000-0000-0000-0000-000000000000')
        if (familyId) identitiesQuery.or(`id.eq.${familyId},parent_id.eq.${familyId}`)
        const { data, error: accountsError } = await identitiesQuery.order('id').range(offset, offset + PAGE_SIZE - 1)
        if (accountsError) throw new Error(accountsError.message)
        rows.push(...((data ?? []) as LocalAccount[]))
        if (rows.length > MAX_IDENTITIES) throw new Error('B2B 客户身份数量超过同步上限')
        if ((data ?? []).length < PAGE_SIZE) break
      }
      return rows
    }
    if (gridRequest) {
      // One request-local Ledger session. Fetch links in parallel but never query sales until both checks pass.
      const at = Date.now()
      const runtime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(task: Promise<void>): void } })
        .EdgeRuntime
      // Start local authorization links alongside Ledger sign-in, after user/role/own checks.
      // Observe failures even when sign-in fails before entering the callback.
      const linksReady = loadIdentities()
        .catch(() => null)
        .finally(() => elapsed('account_links', at))
      let finished = at
      const response = await withLedger(
        createClient,
        ledgerEnv,
        async (source) => {
          elapsed('ledger_auth', at)
          const directoryAt = Date.now()
          const [customers, links] = await Promise.all([
            directorySource.read(source, undefined, true).finally(() => elapsed('ledger_directory', directoryAt)),
            linksReady,
          ])
          if (!links) throw Error('Account links unavailable')
          const scope = historyParams(request, customers, links, profile, false)
          const grid = scope && gridArgs(request.salesGrid, scope.args.p_prices)
          if (!scope || !grid) return json({ error: 'Forbidden' }, 403)
          const queryAt = Date.now()
          const { data, error } = await source.rpc('b2b_sales_grid_v1', { ...scope.args, ...grid })
          elapsed('ledger_grid', queryAt)
          // Optional Ledger-side elapsed time; never infer SQL time from the RPC round trip.
          if (Number.isFinite(data?.query_ms) && data.query_ms >= 0 && data.query_ms <= 60000)
            timing.push('ledger_sql;dur=' + Math.round(data.query_ms))
          finished = Date.now()
          if (error?.code === 'PGRST202') return json({ grid: false })
          const allowedIds = new Set(scope.args.p_ids)
          if (
            error ||
            !Array.isArray(data?.rows) ||
            data.rows.length > 25 ||
            typeof data.more !== 'boolean' ||
            (!data.rows.length && data.more) ||
            data.rows.some((row: { customer: number }) => !row || !allowedIds.has(row.customer))
          )
            return json({ error: '历史单据服务暂不可用，请联系管理员核对接口与授权' }, 503)
          const noDidox = new Set(
            customers.filter((c) => [2, 3].includes(c.account_level)).map((c) => c.ledger_customer_id),
          )
          for (const row of data.rows) {
            if (row.kind === 'return' || noDidox.has(row.customer) || row.didoxApplicable === false) {
              row.didoxApplicable = false
              delete row.didox
            }
          }
          // Inline table has no account picker. Do not transmit the whole directory on every page.
          return json({ grid: true, rows: data.rows, more: data.more, accounts: [] })
        },
        runtime?.waitUntil ? (task) => runtime.waitUntil(task) : undefined,
      )
      elapsed('finish', finished)
      elapsed('handler')
      if (response.ok && (request.page ?? 1) === 1 && !request.search && !request.customer)
        console.log('[sales-grid] page1', first ? 'first' : 'reused', timing.join(', '))
      response.headers.set('Access-Control-Expose-Headers', 'Server-Timing, sb-request-id')
      response.headers.set('Server-Timing', timing.join(', ') + ', first;dur=' + Number(first))
      return response
    }
    const loadCustomers = async () => {
      if (liveLogin) {
        const t = Date.now()
        const rows = await fromLedger(async (source) => {
          elapsed('ledger_auth', t)
          const queryAt = Date.now()
          const data = await directorySource.read(source)
          elapsed('ledger_query', queryAt)
          return data
        })
        elapsed('ledger_total', t)
        return rows
      }
      return !['history', 'statement', 'prices'].includes(request.action ?? '') && !syncing && cachedErp
        ? (cachedErp.payload as ErpCustomer[])
        : readDirectory()
    }
    // Overlap a Ledger cache miss with the bounded family query only.
    const [customers, currentIdentities]: [ErpCustomer[], LocalAccount[]] = familyId
      ? await Promise.all([loadCustomers(), loadIdentities()])
      : [await loadCustomers(), await loadIdentities()]

    if (request.action === 'history' || request.action === 'statement') {
      const finance = request.action === 'statement'
      if (finance && request.review?.op === 'differences') {
        if (
          profile.role !== 'admin' ||
          !authUserId ||
          (await admin.from('users').select('is_super_admin').eq('id', authUserId).single()).data?.is_super_admin !==
            true
        )
          return json({ error: 'Forbidden' }, 403)
        if (Deno.env.get('LEDGER_BOOK_DIFFERENCES') !== 'true') return json({ rows: [], status: 'disabled' })
        const allowed = historyParams({ mode: 'sales' }, customers, currentIdentities, profile, false)?.args.p_ids ?? []
        const ids = [
          ...new Set(
            customers.flatMap((c) =>
              c.is_active && c.account_level === 1 && c.ledger_customer_id && allowed.includes(c.ledger_customer_id)
                ? [c.ledger_customer_id]
                : [],
            ),
          ),
        ]
        if (!ids.length) return json({ rows: [] })
        const res = (await fromLedger(
          async (source) => await source.rpc('b2b_book_differences_v1', { p_ids: ids }),
        ).catch(() => null)) as { data: unknown; error: unknown } | null
        if ((res?.error as { code?: string } | null)?.code === 'PGRST202')
          return json({ rows: [], status: 'missing_rpc' })
        if (!res || res.error || !Array.isArray(res.data)) return json({ error: 'Unavailable' }, 503)
        return json({ rows: projectDifferences(res.data, ids) })
      }
      if (finance && request.review?.op === 'inbox') {
        const staff = profile.role === 'admin'
        if (!authUserId || (!staff && !familyId)) return json({ error: 'Scope' }, 403)
        let inbox = admin
          .from('finance_review_pending')
          .select('family,child,customer')
          .eq('staff', !staff)
          .order('created_at', { ascending: false })
          .limit(100)
        if (!staff) inbox = inbox.eq('family', familyId!)
        const { data, error } = await inbox
        if (error) return json({ error: 'Inbox' }, 503)
        const pending = new Set<number>()
        for (const e of data) {
          const link = currentIdentities.find((a) => a.id === e.child && a.parent_id === e.family)
          if (!link || !customers.some((c) => c.id === link.uzi_erp_customer_id && c.ledger_customer_id === e.customer))
            continue
          if (historyParams({ customer: e.customer }, customers, currentIdentities, profile, true))
            pending.add(e.customer)
        }
        return json({ pending: [...pending] })
      }
      const scope = historyParams(request, customers, currentIdentities, profile, finance)
      if (!scope) return json({ error: '没有对应账户的查询权限或查询条件无效' }, 403)
      if (finance && request.review) {
        const customer = scope.args.p_ids[0]!
        const matches = customers.filter((c) => c.is_active && c.ledger_customer_id === customer)
        const erp = matches[0]
        const links = currentIdentities.filter(
          (a) => a.parent_id && a.status === 'active' && !a.uzi_erp_archived && a.uzi_erp_customer_id === erp?.id,
        )
        const link = links[0]
        if (!authUserId || !erp || matches.length !== 1 || links.length !== 1 || !link?.parent_id)
          return json({ error: 'Scope' }, 403)
        const staff = profile.role === 'admin'
        const dual =
          staff &&
          (await admin.from('users').select('is_super_admin').eq('id', authUserId).single()).data?.is_super_admin ===
            true
        try {
          return json(
            await review(
              admin,
              () =>
                Deno.env.get('LEDGER_RECONCILIATION_V2') !== 'true'
                  ? Promise.resolve(null)
                  : fromLedger(
                      async (source) =>
                        await source.rpc('b2b_reconciliation_v2', { p_customer: customer, p_dual: dual }),
                    ),
              request.review,
              { customer, family: link.parent_id, child: link.id },
              authUserId,
              staff,
              !staff && profile.account_id === link.parent_id,
              dual,
              erp.account_level === 1 ? 'UZS' : 'USD',
            ),
          )
        } catch {
          return json({ error: 'Review unavailable or stale' }, 409)
        }
      }
      // Ledger only tracks Didox for public invoice accounts. Unknown levels remain unverified.
      const noDidox = new Set(
        customers.filter((c) => c.is_active && [2, 3].includes(c.account_level)).map((c) => c.ledger_customer_id),
      )
      if (request.invoiceDocs !== undefined) {
        const docs = request.invoiceDocs
        if (
          !authUserId ||
          finance ||
          request.mode !== 'sales' ||
          request.fulfillment ||
          !Array.isArray(docs) ||
          !docs.length ||
          docs.length > 25 ||
          docs.some(
            (d) =>
              !d ||
              !scope.args.p_ids.includes(d.customer) ||
              d.customer <= 0 ||
              typeof d.doc !== 'string' ||
              !d.doc.trim() ||
              d.doc.length > 80,
          )
        )
          return json({ error: 'Forbidden' }, 403)
        if (!['sales', 'true'].includes(Deno.env.get('LEDGER_FULFILLMENT') ?? ''))
          return json({ availability: 'legacy' })
        // One authenticated Ledger session per page. Keep price and invoice identifiers out of this response.
        const statuses = await fromLedger(async (source) => {
          let cursor = 0
          const output: Array<{ status: string; active: number; signed: number; unavailable?: boolean }> = docs.map(
            () => ({ status: 'unknown', active: 0, signed: 0 }),
          )
          async function worker() {
            while (cursor < docs.length) {
              const i = cursor++,
                key = docs[i]!
              if (noDidox.has(key.customer) || key.doc.trim().endsWith('-差价')) continue
              try {
                const { data, error } = await source.rpc('b2b_fulfillment_v2', {
                  p_ids: [key.customer],
                  p_doc: key.doc,
                  p_order: null,
                  p_prices: false,
                })
                if (error) throw Error('lookup failed')
                if (!data) continue
                const { invoices } = projectFulfillment(data, [key.customer], key, false)
                const active = invoices.filter((x) => x.current)
                const signed = active.filter((x) => x.state === 'signed').length
                let status = 'unknown'
                if (active.length && signed === active.length) status = 'signed'
                else if (active.some((x) => x.state === 'rejected')) status = 'rejected'
                else if (active.some((x) => x.state === 'signing')) status = 'signing'
                else if (active.length && active.every((x) => x.state === active[0]!.state)) status = active[0]!.state
                else if (!active.length && invoices.length && invoices.every((x) => x.state === 'rejected'))
                  status = 'rejected'
                else if (!active.length && invoices.length && invoices.every((x) => x.state === 'void')) status = 'void'
                output[i] = { status, active: active.length, signed }
              } catch {
                output[i]!.unavailable = true
              }
            }
          }
          await Promise.all(Array.from({ length: Math.min(4, docs.length) }, worker))
          return output
        })
        return json({ statuses })
      }
      if (request.fulfillment) {
        const { order, doc } = request.fulfillment
        if (
          !authUserId ||
          (order != null
            ? finance ||
              doc != null ||
              typeof order !== 'string' ||
              !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(order)
            : !request.customer || typeof doc !== 'string' || !doc.trim() || Array.from(doc).length > 80)
        )
          return json({ error: 'Forbidden' }, 403)
        if (
          scope.args.p_ids.length > 2000 ||
          scope.args.p_ids.some((id) => id <= 0) ||
          (doc != null && scope.args.p_ids.length !== 1)
        )
          return json({ availability: 'pending' })
        const fulfillmentMode = Deno.env.get('LEDGER_FULFILLMENT')
        const saleRead = fulfillmentMode === 'sales' && doc != null && !finance && request.mode === 'sales'
        if (fulfillmentMode !== 'true' && !saleRead) return json({ availability: 'legacy' })
        if (order) {
          const client = createClient(b2bUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
            global: { headers: { Authorization: 'Bearer ' + jwt } },
            auth: { persistSession: false, autoRefreshToken: false },
          })
          const { data, error } = await client.rpc('ledger_order_status', { p_id: order, p_push: false })
          if (error || !data?.tracking) return json({ error: 'Forbidden' }, 403)
          scope.args.p_prices = scope.args.p_prices && data.visible === true
        }
        try {
          const { data, error } = await fromLedger(
            async (source) =>
              await source.rpc('b2b_fulfillment_v2', {
                p_ids: scope.args.p_ids,
                p_order: order ?? null,
                p_doc: doc ?? null,
                p_prices: scope.args.p_prices,
              }),
          )
          if (error || !data) return json({ availability: 'pending' })
          return json({
            availability: 'current',
            snapshot: projectFulfillment(
              data,
              scope.args.p_ids,
              { order, doc, customer: request.customer },
              scope.args.p_prices,
            ),
          })
        } catch {
          return json({ availability: 'pending' })
        }
      }
      const { data, error } = (await fromLedger((source) => source.rpc('b2b_history_v1', scope.args))) as {
        data: any
        error: any
      }
      if (error || !Array.isArray(data?.rows) || data.rows.some((r: any) => !scope.args.p_ids.includes(r.customer)))
        return json({ error: '历史单据服务暂不可用，请联系管理员核对接口与授权' }, 503)
      return json({
        rows: data.rows.map((row: { kind: string; customer: number }) =>
          row.kind === 'sale' && noDidox.has(row.customer) ? { ...row, didoxApplicable: false } : row,
        ),
        more: data.more === true,
        summary: finance ? data.summary : null,
        accounts: finance ? [] : scope.accounts,
      })
    }
    if (request.action === 'prices') {
      // Never accept an account/category from the request as the authority for this page.
      const [catalog, changes] = await fromLedger((source) =>
        Promise.all([
          readLedgerCatalog(source),
          readAll(() =>
            source
              .from('pt_orders')
              .select('id,no,valid_from,overwrites', { count: 'exact' })
              .is('deleted_at', null)
              .order('valid_from')
              .order('id'),
          ).catch(() => null),
        ]),
      )
      const result = scopedPriceList(catalog, customers, currentIdentities, profile, new Date(), changes ?? [])
      if (!result) return json({ error: '无价格表访问权限' }, 403)
      const salesRate =
        result.accounts.length > 0
          ? await fromLedger((source) => readSalesRate(source, result.date)).catch(() => null)
          : null
      return json({ ...result, salesRate, historyUnavailable: changes === null })
    }
    if (request.action === 'balances') {
      const savedLedger = cache.get('ledger')
      const cached = (savedLedger?.payload as { finance?: { balances?: unknown[] } })?.finance?.balances
      const useCache =
        !request.subAccountId &&
        Array.isArray(cached) &&
        cached.length > 0 &&
        savedLedger &&
        savedLedger.observed_at === cachedErp?.observed_at
      const balances = useCache
        ? cached
        : await fromLedger(async (source) => {
            const { data, error } = await source.rpc('b2b_balances')
            if (error || !Array.isArray(data) || !data.length) throw Error('余额读取失败')
            return data
          })
      const rows = balanceRows(customers, balances, currentIdentities, profile)
      const sub = currentIdentities.find(
        (a) => a.id === request.subAccountId && a.parent_id && a.status === 'active' && !a.uzi_erp_archived,
      )
      const selected = sub && customers.find((c) => c.id === sub.uzi_erp_customer_id && c.is_active)
      return json({
        rows: request.subAccountId ? rows.filter((r) => r.id === selected?.ledger_customer_id) : rows,
        retrieved_at: useCache ? savedLedger.observed_at : new Date().toISOString(),
      })
    }
    let identities = currentIdentities
    if (request.action === 'sync') {
      validateIdentityTransitions(customers, identities)
      // The legacy resolver may silently rename or reparent an unbound customer.
      const groups = new Map(identities.map((a) => [a.id, a.uzi_erp_category_key]))
      const current = new Map(customers.map((c) => [c.id, c.category]))
      for (const a of identities) {
        if (!a.parent_id || !a.uzi_erp_customer_id) continue
        const incoming = current.get(a.uzi_erp_customer_id)
        if (incoming && (a.uzi_erp_archived || incoming !== groups.get(a.parent_id))) {
          return json(
            { error: '存在客户分类变更或已归档关联，请在订单推送中核对异常。其他新增客户仍将自动同步。' },
            409,
          )
        }
      }
      const { data, error: identityError } = await admin.rpc('sync_uzi_erp_customer_identities', {
        p_customers: customers,
        p_started_at: snapshotStartedAt,
      })
      if (identityError) throw new Error(identityError.message)
      identities = data ?? []
    }
    // A category change cannot implicitly grant access to the new group's finances.
    const parentsById = new Map<string, string | null | undefined>(
      (identities ?? [])
        .filter((a: LocalAccount) => !a.parent_id)
        .map((a: LocalAccount) => [a.id, a.uzi_erp_category_key]),
    )
    const links = new Map<string, string | null>(
      (identities ?? []).flatMap((a: LocalAccount) =>
        a.uzi_erp_customer_id ? [[a.uzi_erp_customer_id, a.parent_id] as const] : [],
      ),
    )
    const live = projectCustomers(
      customers.filter((c) => parentsById.get(links.get(c.id) ?? '') === c.category),
      identities ?? [],
    )
    const accounts = scopeCustomers(live, profile.role, profile.account_id, request.includeArchived === true)
    if (liveLogin) {
      const response = json({
        accounts: accounts
          .filter((a) => a.id === profile.account_id)
          .map(({ id, parent_id, status, is_main, account_name, company_name, account_type }) => ({
            id,
            parent_id,
            status,
            is_main,
            account_name,
            company_name,
            account_type,
            can_view_prices: child?.can_view_prices ?? true,
            can_view_balance: child?.can_view_balance ?? true,
          })),
      })
      elapsed('handler')
      response.headers.set('Access-Control-Expose-Headers', 'Server-Timing, sb-request-id')
      response.headers.set('Server-Timing', timing.join(', ') + ', first;dur=' + Number(first))
      return response
    }
    if (syncing) {
      const { error } = await admin.rpc('store_account_directory_cache', {
        p_snapshots: { erp: customers },
        p_observed_at: snapshotStartedAt,
      })
      if (error) console.error('[account-directory] sync cache write failed', error.message)
    }
    {
      const ledgerCache = cache.get('ledger')
      const finance =
        ledgerCache && Date.now() - Date.parse(ledgerCache.observed_at) < 600000
          ? (ledgerCache.payload as { finance?: Awaited<ReturnType<typeof financialSnapshot>> }).finance
          : null
      const parents = [...new Set(accounts.flatMap((a) => (a.parent_id && !a.uzi_erp_archived ? [a.parent_id] : [])))]
      const pending = finance ? await platformPending(admin, parents) : new Map()
      attachLedger(accounts, customers, finance ?? null, pending)
      if (profile.role === 'admin' && request.includePricing && finance?.activity?.length) {
        const stats = new Map(finance.activity.map((r) => [r.category, r]))
        if (customers.every((c) => stats.has(c.category))) {
          for (const a of accounts)
            if (!a.parent_id && !a.uzi_erp_archived) Object.assign(a, { activity: stats.get(a.account_name) })
        }
      }
    }
    if (child)
      for (const a of accounts) {
        Object.assign(a, {
          can_view_balance: child.can_view_balance,
          can_view_prices: child.can_view_prices,
          category_credit: null,
        })
        if (!child.can_view_balance) Object.assign(a, { balance: null, balance_currency: null, balance_as_of: null })
        if (!child.can_view_prices) Object.assign(a, { price_code: null })
      }
    if (permissions !== null)
      for (const a of accounts) {
        if (!allowed('finance'))
          Object.assign(a, {
            balance: null,
            balance_currency: null,
            balance_as_of: null,
            category_credit: null,
            activity: null,
          })
        if (!allowed('prices')) Object.assign(a, { price_code: null })
      }
    const directory = {
      accounts,
      source: 'ledger',
      retrieved_at: !syncing && cachedErp ? cachedErp.observed_at : new Date().toISOString(),
    }
    if (!allowed('prices') || profile.role !== 'admin' || request.includePricing !== true) return json(directory)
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
    return json({ error: status === 409 ? message : '暂时无法读取客户资料，请稍后重试' }, status)
  }
})

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

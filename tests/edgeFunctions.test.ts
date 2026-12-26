import * as reviewApi from '../supabase/functions/uzi-erp-customers/review'
// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transpileModule, ModuleKind } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { validDay } from '../supabase/functions/_shared/stock-share'
import * as ledgerDirectory from '../supabase/functions/_shared/ledger-directory'
import * as liveCustomers from '../supabase/functions/_shared/live-customers'
import * as fulfillmentApi from '../supabase/functions/uzi-erp-customers/fulfillment'
import * as gridApi from '../supabase/functions/uzi-erp-customers/salesGrid'
import * as historyApi from '../supabase/functions/uzi-erp-customers/history'
import * as directoryPricing from '../supabase/functions/uzi-erp-customers/directory-pricing'
import { staffOriginAllowed } from '../supabase/functions/_shared/staff-origin'

const root = '10000000-0000-4000-8000-000000000001'
const sub = '10000000-0000-4000-8000-000000000002'
const erp = '20000000-0000-4000-8000-000000000001'
const profile = { role: 'admin', account_id: root }
const identities = [
  { id: root, parent_id: null, account_name: 'placeholder', uzi_erp_category_key: 'Group', status: 'active' },
  { id: sub, parent_id: root, account_name: 'placeholder', uzi_erp_customer_id: erp, status: 'active' },
]
const source = {
  id: erp,
  ledger_customer_id: 1,
  category: 'Group',
  customer_name: 'Buyer',
  tax_number: null,
  account_level: 1,
  is_active: true,
}
const invite = { id: 'invite', account_id: root, status: 'pending', expires_at: '2099-01-01T00:00:00Z', used_at: null }

async function endpoint(name: string) {
  const state = {
    profile: { ...profile },
    familyFilters: [] as string[],
    gridCustomer: 1,
    ledgerSessions: 0,
    fulfillment: false as boolean | 'sales',
    nullFulfillment: false,
    fulfillmentResponse: undefined as unknown,
    fulfillmentArgs: [] as Record<string, unknown>[],
    pricingUnavailable: false,
    reservations: false,
    cache: [] as { source: string; payload: unknown; observed_at: string }[],
    invite: { ...invite } as any,
    tables: {
      products: [{ id: 'product', model: 'A1201' }],
      ledger_customer_price_links: [],
      ledger_product_price_links: [],
    } as Record<string, any[]>,
  }
  const inventoryReservations = vi.fn(async () => [])
  const warehouseInventory = vi.fn(async () => [])
  const readShareReport = vi.fn(async () => ({ sheets: [] }))
  const quoteOrder = vi.fn(async () => ({ currency: 'USD', price_basis: 'm2', items: [] }))
  const rpc = vi.fn(async (name: string) => {
    if (name === 'child_inventory_access')
      return { data: { child: sub, reservations: state.reservations }, error: null }
    if (name === 'prepare_customer_invite')
      return { data: { creation_key: 'private-key', auth_user_id: null }, error: null }
    if (name === 'claim_customer_invite_user')
      return { data: { account_id: root, user_id: 'buyer-user', status: 'claimed' }, error: null }
    if (name === 'complete_customer_invite_binding')
      return { data: { account_id: root, user_id: 'buyer-user', status: 'used' }, error: null }
    if (name === 'create_live_customer_order') return { data: { id: 'order', uzi_erp_customer_id: erp }, error: null }
    return { data: identities, error: null }
  })
  const admin = {
    rpc,
    from: vi.fn((table: string) => {
      let id: string | null = null
      const chain: any = {
        select: () =>
          table === 'account_directory_cache' ? Promise.resolve({ data: state.cache, error: null }) : chain,
        in: () => chain,
        or: (filter: string) => {
          if (table === 'accounts') state.familyFilters.push(filter)
          return chain
        },
        is: () => chain,
        order: () => chain,
        neq: () => chain,
        not: () => chain,
        eq: (key: string, value: string) => {
          if (key === 'id') id = value
          return chain
        },
        single: async () => ({
          data:
            table === 'users'
              ? { ...state.profile, own: identities.find((row) => row.id === state.profile.account_id) }
              : table === 'customer_invites'
                ? state.invite
                : identities.find((row) => row.id === id),
          error: null,
        }),
        range: async () =>
          table === 'orders'
            ? { data: [], count: 0, error: null }
            : { data: state.tables[table] ?? identities, error: null },
      }
      return chain
    }),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'actor' } }, error: null })),
      signInWithPassword: vi.fn(),
    },
  }
  const verifier = {
    auth: { signInWithPassword: vi.fn(async () => ({ data: { user: { id: 'buyer-user' } }, error: null })) },
  }
  const maintenance = { rpc: vi.fn().mockResolvedValue({ data: false, error: { message: 'not a service role' } }) }
  const createClient = vi
    .fn()
    .mockImplementation((_url, _key, options) => (options?.global?.headers?.Authorization ? maintenance : admin))
  const request = vi.fn(
    async (_id?: string) => new Response(JSON.stringify([source]), { headers: { 'content-range': '0-0/1' } }),
  )
  const resolveInviteAuthUser = vi.fn(async () => ({ userId: 'buyer-user', mode: 'create' }))
  let handler!: (request: Request) => Promise<Response>
  const original = await readFile(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), 'utf8')
  const code = transpileModule(original, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
  runInNewContext(code, {
    exports: {},
    Request,
    Response,
    URL,
    URLSearchParams,
    AbortSignal,
    Date,
    Error,
    console: { log: vi.fn(), error: vi.fn() },
    fetch: request,
    Deno: {
      serve: (fn: typeof handler) => {
        handler = fn
      },
      env: {
        get: (key: string) => {
          if (key === 'LEDGER_FULFILLMENT') return String(state.fulfillment)
          if (key === 'ACCOUNT_DIRECTORY_ERP_EVENT_TOKEN') return 'erp-event'
          if (key === 'ACCOUNT_DIRECTORY_LEDGER_EVENT_TOKEN') return 'ledger-event'
          return key.endsWith('URL') ? `https://${key.startsWith('UZI') ? 'erp' : 'b2b'}.example` : 'server-key'
        },
      },
    },
    require: (specifier: string) => {
      if (specifier.startsWith('https:')) return { createClient }
      if (specifier.endsWith('cbu-exchange-rate.ts'))
        return { readExchangeRates: async () => [{ currency: 'USD', uzsPerUnit: 12000, effectiveDate: '2026-01-01' }] }
      if (specifier.endsWith('inventory-report.ts')) return { inventoryReservations, warehouseInventory }
      if (specifier.endsWith('stock-share.ts')) return { validDay, readShareReport }
      if (specifier.endsWith('/review.ts')) return reviewApi
      if (specifier.endsWith('/fulfillment.ts')) return fulfillmentApi
      if (specifier.endsWith('/salesGrid.ts')) return gridApi
      if (specifier.endsWith('/history.ts')) return historyApi
      if (specifier.endsWith('directory-pricing.ts')) return directoryPricing
      if (specifier.endsWith('ledger-price-service.ts'))
        return {
          withLedger: async (_factory: unknown, _env: unknown, work: (source: unknown) => unknown) => {
            state.ledgerSessions++
            return work({
              rpc: async (method: string, args: Record<string, unknown>) => {
                if (method === 'b2b_sales_grid_v1') {
                  state.fulfillmentArgs.push(args)
                  return { data: { rows: [{ customer: state.gridCustomer, kind: 'sale', doc: 'S' }], more: true } }
                }
                if (method === 'b2b_history_v1') return { data: { rows: [{ customer: 1, kind: 'sale', doc: 'S' }] } }
                if (method === 'b2b_fulfillment_v2') {
                  state.fulfillmentArgs.push(args)
                  if (state.nullFulfillment) return { data: null }
                  if (state.fulfillmentResponse) return { data: state.fulfillmentResponse }
                }
                return {
                  data:
                    method === 'b2b_fulfillment_v2'
                      ? {
                          customer: 1,
                          doc: 'S',
                          name: 'Buyer',
                          revision: 1,
                          updated: '2026-12-20',
                          lines: [],
                          returns: [],
                          invoices: [],
                          verified: true,
                        }
                      : [],
                }
              },
            })
          },
          quoteOrder,
          readAll: async (query: () => any) => (await query().range()).data,
          readLedgerCatalog: async () => {
            if (state.pricingUnavailable) throw new Error('ledger unavailable')
            return {
              customers: [{ id: 1, name: 'Buyer', category: 'Group', account: '开票公账', check_mode: '核价' }],
              assignments: [
                { id: 20, customer_id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' },
              ],
              tables: [{ id: 1, no: 'N01' }],
              prices: [{ table_id: 1, product: '12J', kind: '标准', value: 6.25 }],
              codes: [{ code: '12F' }],
            }
          },
        }
      if (specifier.endsWith('ledger-directory.ts'))
        return {
          ...ledgerDirectory,
          ledgerDirectory: () => ({ read: async (_source: unknown, id?: string) => (await request(id)).json() }),
          financialSnapshot: async () => ({ balances: [], credits: [] }),
        }
      if (specifier.endsWith('live-customers.ts')) return liveCustomers
      if (specifier.endsWith('invite-auth.ts')) return { resolveInviteAuthUser }
      if (specifier.endsWith('staff-origin.ts')) return { staffOriginAllowed }
      throw new Error(`Unexpected import: ${specifier}`)
    },
  })
  const call = (body: Record<string, unknown>, bearer = 'actor', refreshToken = '') =>
    handler(
      new Request('https://b2b.example/functions/v1/' + name, {
        method: 'POST',
        headers: {
          origin: 'http://localhost:5174',
          authorization: `Bearer ${bearer}`,
          'content-type': 'application/json',
          'x-account-directory-token': refreshToken,
        },
        body: JSON.stringify(body),
      }),
    )
  return {
    inventoryReservations,
    warehouseInventory,
    readShareReport,
    call,
    state,
    rpc,
    admin,
    verifier,
    createClient,
    request,
    resolveInviteAuthUser,
    maintenance,
    quoteOrder,
  }
}

describe('live directory and order endpoints', () => {
  it('allows only full stock for guests and enforces per-user exclusions for employees', async () => {
    const e = await endpoint('uzi-erp-customers')
    Object.assign(e.state.profile, { role: 'guest', staff_permissions: null })
    expect((await e.call({ action: 'inventory' })).status).toBe(200)
    for (const role of ['guest', 'admin']) {
      Object.assign(e.state.profile, { role, staff_permissions: ['products', 'catalog'] })
      for (const action of [
        'inventory',
        'reservations',
        'prices',
        'balances',
        'quote',
        'create-order',
        'list',
        'price-config',
      ]) {
        expect((await e.call({ action, role: 'admin' })).status).toBe(403)
      }
    }
    expect(e.warehouseInventory).toHaveBeenCalledTimes(1)
  })
  it('scopes physical inventory and reservations by verified identity', async () => {
    const e = await endpoint('uzi-erp-customers')
    const body = { action: 'reservations', accountId: 'other', role: 'admin' }
    expect((await e.call({ action: 'inventory' })).status).toBe(200)
    expect((await e.call(body)).status).toBe(200)
    expect(e.inventoryReservations).toHaveBeenLastCalledWith(expect.anything(), e.admin, null)
    e.state.profile.role = 'customer'
    expect((await e.call({ action: 'inventory' })).status).toBe(403)
    expect((await e.call(body)).status).toBe(200)
    expect(e.inventoryReservations).toHaveBeenLastCalledWith(expect.anything(), e.admin, 'actor')
    e.state.profile.account_id = sub
    expect((await e.call(body)).status).toBe(403)
    e.state.reservations = true
    expect((await e.call(body)).status).toBe(200)
    expect(e.inventoryReservations).toHaveBeenLastCalledWith(expect.anything(), e.admin, 'actor')
    expect((await e.call({ action: 'inventory' })).status).toBe(403)
    e.state.profile.role = 'guest'
    expect((await e.call(body)).status).toBe(403)
    expect(e.inventoryReservations).toHaveBeenCalledTimes(3)
    expect(e.warehouseInventory).toHaveBeenCalledTimes(1)
  })
  it('binds daily receipts to the verified user and ignores requested account IDs', async () => {
    const e = await endpoint('uzi-erp-customers')
    const body = { action: 'stock-share', day: '2026-12-14', accountId: 'other' }
    e.state.profile.role = 'customer'
    expect((await e.call(body)).status).toBe(200)
    expect(e.readShareReport).toHaveBeenLastCalledWith(expect.anything(), e.admin, body.day, 'actor')
    e.state.profile.role = 'admin'
    expect((await e.call(body)).status).toBe(200)
    expect(e.readShareReport).toHaveBeenLastCalledWith(expect.anything(), e.admin, body.day, null)
    expect((await e.call({ ...body, day: '2026-02-30' })).status).toBe(400)
    e.state.profile.role = 'guest'
    expect((await e.call(body)).status).toBe(403)
    expect(e.readShareReport).toHaveBeenCalledTimes(2)
    expect((await e.call(body, 'server-key')).status).toBe(200)
    expect(e.readShareReport).toHaveBeenLastCalledWith(expect.anything(), e.admin, body.day, null)
  })
  it('matches the verified subject before reading a live login directory', async () => {
    const e = await endpoint('uzi-erp-customers')
    const body = { action: 'list', loginOnly: true }
    const identity = { account_id: root, role: 'customer', own: identities[0] }
    e.maintenance.rpc.mockResolvedValueOnce({ data: { ...identity, id: 'other' } })
    expect((await e.call(body)).status).toBe(403)
    expect(e.request).not.toHaveBeenCalled()
    e.maintenance.rpc.mockResolvedValueOnce({ data: { ...identity, id: 'actor' } })
    const result = await e.call(body)
    expect(result.status).toBe(200)
    expect(result.headers.get('server-timing')).toContain('ledger_query')
    expect((await result.json()).accounts.map((a: { id: string }) => a.id)).toEqual([root])
  })
  it('reads current attributes without writing identities', async () => {
    const e = await endpoint('uzi-erp-customers')
    const response = await e.call({ action: 'list' })
    expect(response.status).toBe(200)
    expect((await response.json()).accounts[1].account_name).toBe('Buyer')
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('rejects a nonadmin sync before fetching the source or invoking any mutation', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.profile.role = 'customer'
    expect((await e.call({ action: 'sync' })).status).toBe(403)
    expect(e.request).not.toHaveBeenCalled()
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('sends explicit admin sync through the timestamp gate and never applies an empty snapshot', async () => {
    const e = await endpoint('uzi-erp-customers')
    expect((await e.call({ action: 'sync' })).status).toBe(200)
    expect(e.rpc).toHaveBeenCalledWith(
      'sync_uzi_erp_customer_identities',
      expect.objectContaining({ p_customers: [source], p_started_at: expect.any(String) }),
    )
    e.rpc.mockClear()
    e.request.mockResolvedValue(new Response('[]', { headers: { 'content-range': '*/0' } }))
    expect((await e.call({ action: 'sync' })).status).toBe(409)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('blocks manual reassignment of an unbound Ledger identity', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.request.mockResolvedValue(new Response(JSON.stringify([{ ...source, category: 'Other' }])))
    expect((await e.call({ action: 'sync' })).status).toBe(409)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('allows server maintenance sync without impersonating a logged-in user', async () => {
    const e = await endpoint('uzi-erp-customers')
    expect((await e.call({ action: 'sync' }, 'server-key')).status).toBe(200)
    expect(e.admin.auth.getUser).not.toHaveBeenCalled()
    expect(e.rpc).toHaveBeenCalledWith('sync_uzi_erp_customer_identities', expect.any(Object))
  })
  it('accepts another valid service credential only after database authorization', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.maintenance.rpc.mockResolvedValue({ data: true, error: null })
    expect((await e.call({ action: 'sync' }, 'rotated-service-jwt')).status).toBe(200)
    expect(e.maintenance.rpc).toHaveBeenCalledWith('authorize_customer_directory_maintenance')
    expect(e.admin.auth.getUser).not.toHaveBeenCalled()
  })
  it('rejects an unverified maintenance token and does not mutate identities', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.admin.auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid token' } } as any)
    expect((await e.call({ action: 'sync' }, 'forged-maintenance-token')).status).toBe(401)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('never uses the server maintenance credential to create an order', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.admin.auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'no user session' } } as any)
    expect(
      (await e.call({ action: 'create-order', accountId: root, subAccountId: sub, items: [] }, 'server-key')).status,
    ).toBe(401)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('validates only the selected ERP customer on checkout without reconciling the directory', async () => {
    const e = await endpoint('uzi-erp-customers')
    const response = await e.call({
      action: 'create-order',
      truckNo: ' 10f002aw ',
      accountId: root,
      subAccountId: sub,
      items: [{ product_id: 'product', boxes: 1 }],
    })
    expect(response.status).toBe(200)
    expect(e.request).toHaveBeenCalledWith(erp)
    expect(e.rpc).toHaveBeenCalledTimes(1)
    expect(e.rpc).toHaveBeenCalledWith(
      'create_live_customer_order',
      expect.objectContaining({
        p_sub: sub,
        p_snapshot: expect.objectContaining({
          truck_no: '10F002AW',
          sub_account: expect.objectContaining({ inn: '-', uzi_erp_customer_id: erp }),
        }),
      }),
    )
  })
  it('requires a valid plate before persisting an order', async () => {
    const e = await endpoint('uzi-erp-customers')
    for (const truckNo of [undefined, '  ', '---', 'ABC<>', 'X'.repeat(33)]) {
      const result = await e.call({
        action: 'create-order',
        accountId: root,
        subAccountId: sub,
        truckNo,
        items: [{ product_id: 'product', boxes: 1 }],
      })
      expect(result.status).toBe(400)
      expect(await result.json()).toMatchObject({ error: '请填写有效车牌号' })
    }
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('rejects checkout for another login scope before querying ERP', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.profile.role = 'customer'
    expect((await e.call({ action: 'create-order', accountId: 'other', subAccountId: sub, items: [] })).status).toBe(
      403,
    )
    expect(e.request).not.toHaveBeenCalled()
    expect(e.rpc).not.toHaveBeenCalled()
  })
})

describe('price quote endpoint', () => {
  it('prices for the selected customer even if that child login cannot see prices', async () => {
    const e = await endpoint('uzi-erp-customers')
    const input = {
      action: 'quote',
      accountId: root,
      subAccountId: sub,
      items: [{ product_id: 'product', stock_level: 1, boxes: 1 }],
    }
    const child = identities[1]!
    const hidden = { ...child, can_view_prices: false }
    identities[1] = hidden
    try {
      expect((await e.call(input)).status).toBe(200)
      expect(e.quoteOrder).toHaveBeenCalledWith(
        e.admin,
        expect.anything(),
        'actor',
        root,
        sub,
        input.items,
        '',
        expect.anything(),
        expect.objectContaining({ id: erp, ledger_customer_id: 1 }),
        false,
        false,
      )
      e.state.profile = { role: 'customer', account_id: sub }
      expect((await e.call({ ...input, isOnBehalf: true })).status).toBe(200)
      expect(e.quoteOrder).toHaveBeenLastCalledWith(
        e.admin,
        expect.anything(),
        'actor',
        root,
        sub,
        input.items,
        '',
        expect.anything(),
        expect.objectContaining({ id: erp }),
        true,
        false,
      )
    } finally {
      identities[1] = child
    }
  })
  it('distinguishes inventory authorization failures from price outages', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.profile.role = 'customer'
    e.quoteOrder.mockRejectedValue(new Error('商品未分配给当前客户'))
    for (const action of ['quote', 'create-order']) {
      const response = await e.call({
        action,
        accountId: root,
        subAccountId: sub,
        items: [{ product_id: 'product', boxes: 210, stock_level: 1 }],
      })
      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: 'STOCK_SCOPE_DENIED' })
    }
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('uses server pricing for preview and re-quotes on submission; ignores client price payloads', async () => {
    const e = await endpoint('uzi-erp-customers')
    const input = {
      accountId: root,
      subAccountId: sub,
      items: [{ product_id: 'product', boxes: 100, unit_price: 0.01 }],
      quote: { unit_price: 0.01 },
    }
    expect((await e.call({ ...input, action: 'quote' })).status).toBe(200)
    expect(e.rpc).not.toHaveBeenCalled()
    expect(e.quoteOrder).toHaveBeenCalledTimes(1)
    expect((await e.call({ ...input, action: 'create-order', truckNo: '85864DBA' })).status).toBe(200)
    expect(e.quoteOrder).toHaveBeenCalledTimes(2)
    expect(e.rpc).toHaveBeenCalledWith(
      'create_live_customer_order',
      expect.objectContaining({ p_quote: { currency: 'USD', price_basis: 'm2', items: [] } }),
    )
  })
  it('administrator reads existing accounts and their whole price tables with category columns; no mapping writes', async () => {
    const e = await endpoint('uzi-erp-customers')
    const response = await e.call({ action: 'price-config' })
    expect(response.status).toBe(200)
    const config = await response.json()
    expect(config.customers[0]).toMatchObject({
      account_id: sub,
      name: 'Buyer',
      category: 'Group',
      ledger_customer_id: 1,
    })
    expect(config.customers[0].assignments[0].table_id).toBe(1)
    expect(config.tables).toEqual([{ id: 1, no: 'N01' }])
    expect(config.products).toBeUndefined()
    expect(e.rpc).not.toHaveBeenCalled()
    expect(e.admin.from.mock.calls.some(([table]) => /price_links|^products$/.test(table))).toBe(false)
    expect((await e.call({ action: 'save-price-links', customers: [], products: [] })).status).toBe(400)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('returns price tables alongside the administrator directory and omits them for customers', async () => {
    const e = await endpoint('uzi-erp-customers')
    const response = await e.call({ action: 'list', includePricing: true })
    expect(response.status).toBe(200)
    const directory = await response.json()
    expect(directory.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ id: sub })]))
    expect(directory.pricing.customers[0]).toMatchObject({ account_id: sub, ledger_customer_id: 1 })
    expect(directory.exchangeRate.uzsPerUsd).toBe(12000)
    expect(directory.exchangeRates[0].currency).toBe('USD')
    expect(directory.pricing.tables).toEqual([{ id: 1, no: 'N01' }])
    expect(e.request).toHaveBeenCalledTimes(1)
    expect(e.rpc).not.toHaveBeenCalled()

    e.state.profile.role = 'customer'
    const scoped = await e.call({ action: 'list', includePricing: true })
    expect(scoped.status).toBe(200)
    expect((await scoped.json()).pricing).toBeUndefined()
    expect(e.state.familyFilters).toEqual([`id.eq.${root},parent_id.eq.${root}`])
    e.state.profile.account_id = sub
    const branch = await e.call({ action: 'list' })
    expect(branch.status).toBe(200)
    expect(e.state.familyFilters[1]).toBe(`id.eq.${root},parent_id.eq.${root}`)
  })
  it('serves cached sources without calling ERP or Ledger', async () => {
    const e = await endpoint('uzi-erp-customers')
    const observed_at = new Date().toISOString()
    e.state.pricingUnavailable = true
    e.state.cache = [
      { source: 'erp', payload: [source], observed_at },
      {
        source: 'ledger',
        payload: { origin: 'ledger-v2', tables: [], prices: [], codes: [], customers: [], assignments: [] },
        observed_at,
      },
      { source: 'rates', payload: [{ currency: 'USD', uzsPerUnit: 12000, change: -10 }], observed_at },
    ]
    const response = await e.call({ action: 'list', includePricing: true })
    expect(await response.json()).toMatchObject({
      retrieved_at: observed_at,
      pricing: { tables: [] },
      exchangeRates: [{ currency: 'USD', uzsPerUnit: 12000, change: -10 }],
    })
    expect(e.request).not.toHaveBeenCalled()
  })
  it('protects cache refresh and retains the previously cached source when its check fails', async () => {
    const e = await endpoint('uzi-erp-customers')
    expect((await e.call({ action: 'refresh-cache' })).status).toBe(403)
    e.state.pricingUnavailable = true
    const response = await e.call({ action: 'refresh-cache' }, 'actor', 'server-key')
    expect(response.status).toBe(200)
    expect((await response.json()).failures).toEqual(['ledger'])
    const write = e.rpc.mock.calls.find(([rpc]) => rpc === 'store_account_directory_cache') as unknown as [
      string,
      { p_snapshots: Record<string, unknown> },
    ]
    expect(Object.keys(write[1].p_snapshots).sort()).toEqual(['erp', 'rates'])
  })
  it('limits an event token to its source and refreshes just that source', async () => {
    const e = await endpoint('uzi-erp-customers')
    const action = 'refresh-cache'
    expect((await e.call({ action, source: 'erp' }, 'actor', 'ledger-event')).status).toBe(403)
    expect((await e.call({ action }, 'actor', 'erp-event')).status).toBe(403)
    expect((await e.call({ action, source: 'rates' }, 'actor', 'server-key')).status).toBe(400)
    expect((await e.call({ action, source: 'ledger' }, 'actor', 'ledger-event')).status).toBe(200)
    expect(e.request).toHaveBeenCalledTimes(1)
    expect(e.rpc).toHaveBeenLastCalledWith(
      'store_account_directory_cache',
      expect.objectContaining({
        p_snapshots: { erp: [source], ledger: expect.objectContaining({ origin: 'ledger-v2' }) },
      }),
    )
    expect((await e.call({ action, source: 'erp' }, 'actor', 'erp-event')).status).toBe(403)
    expect(e.request).toHaveBeenCalledTimes(1)
  })
  it('keeps the administrator directory available when Ledger pricing fails', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.pricingUnavailable = true
    const response = await e.call({ action: 'list', includePricing: true })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      accounts: expect.arrayContaining([expect.objectContaining({ id: sub })]),
      pricing: null,
    })
  })
  it('trusted server reads prices without impersonation but cannot submit an order', async () => {
    const e = await endpoint('uzi-erp-customers')
    expect((await e.call({ action: 'price-config' }, 'server-key')).status).toBe(200)
    expect(e.admin.auth.getUser).not.toHaveBeenCalled()
    e.admin.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'not a user JWT' } } as any)
    expect(
      (await e.call({ action: 'create-order', accountId: root, subAccountId: sub, items: [] }, 'server-key')).status,
    ).toBe(401)
  })
  it('source failure never creates a zero-price order', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.quoteOrder.mockRejectedValue(new Error('timeout'))
    expect((await e.call({ action: 'create-order', accountId: root, subAccountId: sub, items: [] })).status).toBe(502)
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('only serves the authenticated category regardless of price list parameters', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.profile.role = 'customer'
    const result = await e.call({ action: 'prices', accountId: 'other', includePricing: true, includeArchived: true })
    expect(result.status).toBe(200)
    const payload = await result.json()
    expect(payload.accounts.map((a: { category: string }) => a.category)).toEqual(['Group'])
    expect(payload.prices).toEqual([{ table: 1, code: '12J', kind: '标准', value: 6.25 }])
    e.state.profile.account_id = 'other'
    expect((await e.call({ action: 'prices', accountId: root })).status).toBe(403)
  })
  it('blocks cross-account preview and nonadmin mapping management', async () => {
    const e = await endpoint('uzi-erp-customers')
    e.state.profile.role = 'customer'
    expect((await e.call({ action: 'quote', accountId: 'other', subAccountId: sub, items: [] })).status).toBe(403)
    expect((await e.call({ action: 'price-config' })).status).toBe(403)
    expect((await e.call({ action: 'save-price-links', customers: [], products: [] })).status).toBe(400)
    expect(e.quoteOrder).not.toHaveBeenCalled()
    expect(e.request).not.toHaveBeenCalled()
  })
})

describe('invitation completion endpoint', () => {
  const input = { token: 'valid-token', password: 'original-password', login_email: 'buyer@example.com' }
  it('requires the final atomic RPC result before reporting success', async () => {
    const e = await endpoint('complete-invite')
    e.rpc.mockImplementation(async (name) =>
      name === 'complete_customer_invite_binding'
        ? ({ data: null, error: { message: 'profile failed' } } as any)
        : ({
            data: { creation_key: 'private-key', account_id: root, user_id: 'buyer-user', status: 'claimed' },
            error: null,
          } as any),
    )
    const response = await e.call(input)
    expect(response.status).toBe(500)
    expect((await response.json()).error).toContain('profile failed')
  })
  it('verifies a retry password on a separate client and keeps RPCs on the service client', async () => {
    const e = await endpoint('complete-invite')
    e.createClient.mockReturnValueOnce(e.admin).mockReturnValueOnce(e.verifier)
    e.resolveInviteAuthUser.mockImplementation(async (...args: any[]) => {
      expect(await args[5](input.login_email, input.password, 'buyer-user')).toBe(true)
      return { userId: 'buyer-user', mode: 'retry' }
    })
    expect((await e.call(input)).status).toBe(200)
    expect(e.admin.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(e.verifier.auth.signInWithPassword).toHaveBeenCalledWith({
      email: input.login_email,
      password: input.password,
    })
    expect(e.rpc).toHaveBeenLastCalledWith('complete_customer_invite_binding', expect.any(Object))
  })
  it('rejects revoked invitations before creating Auth users', async () => {
    const e = await endpoint('complete-invite')
    e.state.invite.status = 'revoked'
    expect((await e.call(input)).status).toBe(410)
    expect(e.resolveInviteAuthUser).not.toHaveBeenCalled()
    expect(e.rpc).not.toHaveBeenCalled()
  })
  it('locks repeated invalid tokens in the same failure window', async () => {
    const e = await endpoint('complete-invite')
    e.state.invite = null
    for (let n = 0; n < 4; n++) expect((await e.call(input)).status).toBe(404)
    expect((await e.call(input)).status).toBe(429)
    expect((await e.call(input)).status).toBe(429)
    expect(e.resolveInviteAuthUser).not.toHaveBeenCalled()
  })
})

it('scopes fulfillment before fallback and only returns verified matching sales', async () => {
  const { call, state } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: root }
  const q = { action: 'history', customer: 1, fulfillment: { doc: 'S' } }
  expect((await call({ ...q, customer: 2 })).status).toBe(403)
  expect(await (await call(q)).json()).toEqual({ availability: 'legacy' })
  state.fulfillment = 'sales'
  expect(await (await call(q)).json()).toEqual({ availability: 'legacy' })
  expect(await (await call({ ...q, mode: 'sales' })).json()).toMatchObject({ availability: 'current' })
  expect((await call({ ...q, mode: 'sales', customer: 2 })).status).toBe(403)
  state.fulfillment = true
  expect(await (await call(q)).json()).toMatchObject({ availability: 'current', snapshot: { customer: 1, doc: 'S' } })
  expect(await (await call({ ...q, fulfillment: { doc: 'other' } })).json()).toEqual({ availability: 'pending' })
  state.profile = { role: 'customer', account_id: sub }
  expect((await call({ ...q, action: 'statement' })).status).toBe(403)
})

it('never falls back to cached sales on null, and derives scope and USD access from identity', async () => {
  const { call, state } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: sub }
  const request = { action: 'history', customer: 1, fulfillment: { doc: 'S' }, p_prices: true, p_ids: [1, 2] }
  expect(await (await call(request)).json()).toEqual({ availability: 'legacy' })
  expect(state.fulfillmentArgs).toHaveLength(0)
  state.fulfillment = true
  state.nullFulfillment = true
  expect(await (await call(request)).json()).toEqual({ availability: 'pending' })
  expect(state.fulfillmentArgs).toEqual([{ p_ids: [1], p_prices: false, p_order: null, p_doc: 'S' }])
  expect((await call({ ...request, customer: 2 })).status).toBe(403)
  expect(state.fulfillmentArgs).toHaveLength(1)
})
it('checks the original order without pushing, rejects foreign lines and clears a revoked sale', async () => {
  const { state, call, maintenance, request } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: root }
  state.fulfillment = true
  const order = '00000000-0000-0000-0000-000000000001'
  const query = { action: 'history', fulfillment: { order } }
  maintenance.rpc.mockResolvedValue({ data: { tracking: { doc: 'OLD' }, visible: false } })
  const line = { customer: 1, id: 'sale-3', boxes: 4, price: 10, model: 'A' }
  const sale = {
    order,
    customer: 1,
    doc: 'NEW',
    verified: true,
    updated: '2026-12-20T10:00:00Z',
    revision: 1700000000123,
    name: 'Buyer',
    lines: [line],
    returns: [],
    invoices: [],
    currency: 'USD',
  }
  state.fulfillmentResponse = sale
  const result = await (await call(query)).json()
  expect(result).toMatchObject({ availability: 'current', snapshot: { doc: 'NEW' } })
  expect(JSON.stringify(result)).not.toMatch(/price|currency|USD/)
  expect(maintenance.rpc).toHaveBeenCalledWith('ledger_order_status', { p_id: order, p_push: false })
  expect(state.fulfillmentArgs).toEqual([{ p_ids: [1], p_prices: false, p_order: order, p_doc: null }])
  for (const patch of [{ order: 'wrong' }, { customer: 2 }, { lines: [{ ...line, customer: 2 }] }]) {
    state.fulfillmentResponse = { ...sale, ...patch }
    expect(await (await call(query)).json()).toEqual({ availability: 'pending' })
  }
  state.nullFulfillment = true
  expect(await (await call(query)).json()).toEqual({ availability: 'pending' })
  const count = state.fulfillmentArgs.length
  for (const fulfillment of [{ order, doc: 'S' }, { order: '-'.repeat(36) }, { doc: 'A'.repeat(81) }])
    expect((await call({ action: 'history', customer: 1, fulfillment })).status).toBe(403)
  request.mockImplementation(async () => new Response(JSON.stringify([{ ...source, is_active: false }])))
  expect((await call(query)).status).toBe(403)
  expect(state.fulfillmentArgs).toHaveLength(count)
})

it('scopes Didox batches and counts only effective signatures without returning invoice details', async () => {
  const { call, state } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: root }
  state.fulfillment = 'sales'
  const key = { doc: 'S', customer: 1 }
  const body = { action: 'history', mode: 'sales', invoiceDocs: [key] }
  expect((await call({ ...body, invoiceDocs: [key, { doc: 'S', customer: 2 }] })).status).toBe(403)
  expect((await call({ ...body, invoiceDocs: Array(26).fill(key) })).status).toBe(403)
  expect(state.fulfillmentArgs).toHaveLength(0)
  const invoice = { customer: 1, number: 'private', state: 'signed', current: true }
  state.fulfillmentResponse = {
    ...key,
    name: 'X',
    verified: true,
    revision: 1,
    updated: '2026-12-20',
    lines: [],
    returns: [],
    invoices: [
      { ...invoice, id: '1' },
      { ...invoice, id: '2', state: 'signing' },
      { ...invoice, id: '3', current: false, state: 'rejected' },
    ],
  }
  expect(await (await call(body)).json()).toEqual({ statuses: [{ status: 'signing', active: 2, signed: 1 }] })
  expect(state.fulfillmentArgs[0]).toMatchObject({ p_ids: [1], p_prices: false, p_doc: 'S' })
  expect(await (await call({ ...body, invoiceDocs: [{ ...key, doc: 'other' }] })).json()).toEqual({
    statuses: [{ status: 'unknown', active: 0, signed: 0, unavailable: true }],
  })
})
it.each([1, 2, 3])('uses the authorized account level %i for Didox availability', async (level) => {
  const { state, call, request } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: root }
  state.fulfillment = 'sales'
  request.mockImplementation(async () => new Response(JSON.stringify([{ ...source, account_level: level }])))
  const body = { action: 'history', mode: 'sales' }
  const result = await (await call(body)).json()
  expect(result.rows[0].didoxApplicable).toBe(level === 1 ? undefined : false)
  await call({
    ...body,
    invoiceDocs: [
      { customer: 1, doc: 'S-差价' },
      { customer: 1, doc: 'S' },
    ],
  })
  expect(state.fulfillmentArgs.map((x) => x.p_doc)).toEqual(level === 1 ? ['S'] : [])
})

it('requests only the authorized Ledger grid page and ignores client supplied scope', async () => {
  const { state, call, request } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: root }
  request.mockImplementation(async () => new Response(JSON.stringify([{ ...source, account_level: 1 }])))
  const salesGrid = { filters: { invoice: '—' }, sort: 'boxes', desc: true, p_ids: [2], p_prices: false }
  const body = { action: 'history', mode: 'sales', page: 2, salesGrid }
  expect(await (await call(body)).json()).toMatchObject({ grid: true, more: true })
  expect(state.fulfillmentArgs).toHaveLength(1)
  expect(state.fulfillmentArgs[0]).toMatchObject({
    p_ids: [1],
    p_prices: true,
    p_mode: 'both',
    p_page: 2,
    p_filters: { invoice: 'not_applicable' },
    p_sort: 'boxes',
    p_desc: true,
  })
  expect((await call({ ...body, customer: 2 })).status).toBe(403)
})

it('uses one live Ledger session per page and rejects revoked or out-of-scope grid results', async () => {
  const { state, call, admin, request } = await endpoint('uzi-erp-customers')
  state.profile = { role: 'customer', account_id: sub }
  const body = { action: 'history', mode: 'sales', salesGrid: { filters: {}, desc: false } }
  const first = await call(body)
  expect(first.status).toBe(200)
  for (const stage of [
    'verify_user',
    'profile',
    'ledger_auth',
    'account_links',
    'ledger_directory',
    'ledger_grid',
    'handler',
  ]) {
    expect(first.headers.get('server-timing')).toContain(stage + ';dur=')
  }
  expect(admin.from.mock.calls.filter(([table]) => table === 'accounts')).toHaveLength(1)
  expect(state.ledgerSessions).toBe(1)
  expect(admin.from).not.toHaveBeenCalledWith('account_directory_cache')
  expect(state.fulfillmentArgs[0]).toMatchObject({ p_prices: false, p_ids: [1] })
  state.gridCustomer = 2
  expect((await call(body)).status).toBe(503)
  for (const change of [{ is_active: false }, { category: 'Other' }]) {
    request.mockImplementationOnce(async () => new Response(JSON.stringify([{ ...source, ...change }])))
    expect((await call(body)).status).toBe(403)
  }
  expect(state.fulfillmentArgs).toHaveLength(2)
})

it('never starts a sales session for disabled staff, denied permissions or an unlinked customer', async () => {
  const { state, call } = await endpoint('uzi-erp-customers')
  for (const user of [
    { ...profile, staff_disabled: true },
    { ...profile, staff_permissions: ['finance'] },
    { ...profile, role: 'customer', account_id: 'missing' },
  ]) {
    state.profile = user
    expect((await call({ action: 'history', mode: 'sales', salesGrid: { filters: {}, desc: false } })).status).toBe(403)
  }
  expect(state.ledgerSessions).toBe(0)
})

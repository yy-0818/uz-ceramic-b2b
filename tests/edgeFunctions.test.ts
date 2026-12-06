// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transpileModule, ModuleKind } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import * as liveCustomers from '../supabase/functions/_shared/live-customers'
import { readCustomerSnapshot } from '../supabase/functions/_shared/customer-snapshot'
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
  category: 'Group',
  customer_name: 'Buyer',
  tax_number: null,
  account_level: 1,
  is_active: true,
}
const invite = { id: 'invite', account_id: root, status: 'pending', expires_at: '2099-01-01T00:00:00Z', used_at: null }

async function endpoint(name: string) {
  const state = { profile: { ...profile }, invite: { ...invite } as any }
  const rpc = vi.fn(async (name: string) => {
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
        select: () => chain,
        is: () => chain,
        order: () => chain,
        neq: () => chain,
        eq: (key: string, value: string) => {
          if (key === 'id') id = value
          return chain
        },
        single: async () => ({
          data:
            table === 'users'
              ? state.profile
              : table === 'customer_invites'
                ? state.invite
                : identities.find((row) => row.id === id),
          error: null,
        }),
        range: async () => ({ data: identities, error: null }),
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
  const request = vi.fn(async () => new Response(JSON.stringify([source]), { headers: { 'content-range': '0-0/1' } }))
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
        get: (key: string) =>
          key.endsWith('URL') ? `https://${key.startsWith('UZI') ? 'erp' : 'b2b'}.example` : 'server-key',
      },
    },
    require: (specifier: string) => {
      if (specifier.startsWith('https:')) return { createClient }
      if (specifier.endsWith('live-customers.ts')) return liveCustomers
      if (specifier.endsWith('customer-snapshot.ts'))
        return { readCustomerSnapshot: (origin: string, key: string) => readCustomerSnapshot(origin, key, request) }
      if (specifier.endsWith('invite-auth.ts')) return { resolveInviteAuthUser }
      if (specifier.endsWith('staff-origin.ts')) return { staffOriginAllowed }
      throw new Error(`Unexpected import: ${specifier}`)
    },
  })
  const call = (body: Record<string, unknown>, bearer = 'actor') =>
    handler(
      new Request('https://b2b.example/functions/v1/' + name, {
        method: 'POST',
        headers: {
          origin: 'http://localhost:5174',
          authorization: `Bearer ${bearer}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    )
  return { call, state, rpc, admin, verifier, createClient, request, resolveInviteAuthUser, maintenance }
}

describe('live directory and order endpoints', () => {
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
      accountId: root,
      subAccountId: sub,
      items: [{ product_id: 'product', boxes: 1 }],
    })
    expect(response.status).toBe(200)
    expect(new URL(e.request.mock.calls[0]![0] as string).searchParams.get('id')).toBe(`eq.${erp}`)
    expect(e.rpc).toHaveBeenCalledTimes(1)
    expect(e.rpc).toHaveBeenCalledWith(
      'create_live_customer_order',
      expect.objectContaining({
        p_sub: sub,
        p_snapshot: expect.objectContaining({
          sub_account: expect.objectContaining({ inn: '-', uzi_erp_customer_id: erp }),
        }),
      }),
    )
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

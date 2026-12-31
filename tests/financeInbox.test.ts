// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { expect, it, vi } from 'vitest'
import { historyParams } from '../supabase/functions/uzi-erp-customers/history'

// Run the actual Edge route and authorization checks with only its I/O replaced.
const code = transpileModule(readFileSync('supabase/functions/uzi-erp-customers/index.ts', 'utf8'), {
  compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
}).outputText

const event = (customer: number, staff = false) => ({
  customer,
  family: customer < 20 ? 'a' : 'b',
  child: 'child-' + customer,
  staff,
})
type Options = {
  invalidToken?: boolean
  role?: string
  account?: string
  permissions?: readonly string[]
  disabled?: boolean
  own?: Record<string, unknown>
  failure?: 'inbox' | 'malformed' | 'directory' | 'links'
}

async function inbox(rows: ReturnType<typeof event>[], options: Options = {}) {
  const calls: string[] = []
  const account = options.account ?? 'a'
  const profile = {
    role: options.role ?? 'admin',
    account_id: account,
    staff_disabled: options.disabled ?? false,
    staff_permissions: options.permissions ?? ['finance'],
  }
  const customers = [11, 12, 13, 14, 21].map((id) => ({
    id: 'erp-' + id,
    ledger_customer_id: id,
    category: id < 14 ? 'a' : 'b',
    is_active: id !== 13,
  }))
  const links = [
    ...['a', 'b'].map((id) => ({ id, parent_id: null, status: 'active', uzi_erp_category_key: id })),
    ...customers.map(({ id, ledger_customer_id }) => ({
      id: event(ledger_customer_id).child,
      parent_id: event(ledger_customer_id).family,
      uzi_erp_customer_id: id,
      status: 'active',
      can_view_prices: true,
      can_view_balance: true,
      ...(account === event(ledger_customer_id).child && options.own),
    })),
  ]
  const filters: Record<string, unknown> = {}
  const order = vi.fn()
  const limit = vi.fn()
  const admin = {
    auth: {
      getUser: async () => {
        calls.push('auth')
        return { data: { user: options.invalidToken ? null : { id: 'actor' } } }
      },
    },
    from(table: string) {
      calls.push(table)
      const query = {
        select: () => query,
        eq(key: string, value: unknown) {
          if (table === 'finance_review_pending') filters[key] = value
          return query
        },
        single: async () => ({
          data: table === 'users' ? profile : { ...links.find((a) => a.id === account), ...options.own },
        }),
        is: () => query,
        neq: () => query,
        or: () => query,
        order,
        limit,
        range: async () => ({ data: links, error: options.failure === 'links' ? Error('links') : null }),
        then(resolve: (response: unknown) => void) {
          if (table === 'account_directory_cache') return resolve({ data: [] })
          if (table !== 'finance_review_pending') throw Error('unexpected table')
          if (options.failure === 'inbox') return resolve({ data: [], error: Error('offline') })
          if (options.failure === 'malformed') return resolve({ data: null })
          // Fixture rows are in newest-first order. Keep family and staff filters ahead of the limit.
          const data = rows.filter((row) => Object.entries(filters).every(([k, v]) => Reflect.get(row, k) === v))
          resolve({ data: data.slice(0, limit.mock.calls[0]?.[0]) })
        },
      }
      order.mockReturnValue(query)
      limit.mockReturnValue(query)
      return query
    },
  }
  let handler!: (req: Request) => Promise<Response>
  runInNewContext(code, {
    exports: {},
    Request,
    Response,
    console: { error: vi.fn() },
    Deno: { env: { get: () => 'local' }, serve: (fn: typeof handler) => (handler = fn) },
    require(path: string) {
      if (path.startsWith('https:')) return { createClient: () => admin }
      if (path.endsWith('/history.ts')) return { historyParams }
      if (path.endsWith('/ledger-directory.ts')) return { ledgerDirectory: () => ({ read: () => customers }) }
      if (path.endsWith('/ledger-price-service.ts'))
        return {
          withLedger: async (_factory: unknown, _env: unknown, run: () => unknown) => {
            calls.push('ledger')
            if (options.failure === 'directory') throw Error('offline')
            return run()
          },
        }
      return {}
    },
  })
  const response = await handler(
    new Request('https://local.invalid', {
      method: 'POST',
      headers: { authorization: 'Bearer mock' },
      body: JSON.stringify({ action: 'statement', review: { op: 'inbox' } }),
    }),
  )
  return { status: response.status, body: await response.json(), calls, filters, order, limit }
}

it.each([
  [{ invalidToken: true }, 401],
  [{ disabled: true }, 403],
  [{ role: 'guest' }, 403],
  [{ permissions: ['orders'] }, 403],
  [{ role: 'customer', own: { status: 'disabled' } }, 403],
  [{ role: 'customer', own: { uzi_erp_archived: true } }, 403],
] as const)('rejects unauthorized inbox reads before the pending query (%j)', async (options, status) => {
  const r = await inbox([], options)
  expect(r.status).toBe(status)
  expect(r.calls).not.toContain('finance_review_pending')
  expect(r.body).not.toHaveProperty('pending')
})

it('skips the cache, Ledger and account listing on an empty staff inbox', async () => {
  const r = await inbox([event(11, true)], { failure: 'directory' })
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ pending: [] })
  expect(r.filters).toEqual({ staff: false })
  expect(r.calls).toEqual(['auth', 'users', 'finance_review_pending'])
})

it('checks the caller account and family before taking the empty customer shortcut', async () => {
  const r = await inbox([event(21, true), event(11)], { role: 'fin_customer', account: 'child-11' })
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ pending: [] })
  expect(r.filters).toEqual({ staff: true, family: 'a' })
  expect(r.calls).toEqual(['auth', 'users', 'accounts', 'finance_review_pending'])
})

it('reuses one ordered batch, filtering stale links, inactive Ledger entries and category mismatches', async () => {
  const r = await inbox([
    event(12),
    event(12),
    event(13),
    event(14),
    { ...event(21), family: 'a' },
    { ...event(21), child: 'child-11', family: 'a' },
    event(11),
  ])
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ pending: [12, 11] })
  expect(r.calls.filter((table) => table === 'finance_review_pending')).toHaveLength(1)
  expect(r.calls.indexOf('finance_review_pending')).toBeLessThan(r.calls.indexOf('ledger'))
  expect(r.order).toHaveBeenCalledWith('created_at', { ascending: false })
  expect(r.limit).toHaveBeenCalledWith(100)
})

it('limits to the latest 100 records before deduplication', async () => {
  const r = await inbox([...Array.from({ length: 100 }, () => event(11)), event(12)])
  expect(r.body).toEqual({ pending: [11] })
})

it('excludes unrelated families, siblings and children lacking either financial permission', async () => {
  const rows = [event(21, true), event(12, true), event(11, true)]
  const parent = { role: 'customer' }
  const child = { ...parent, account: 'child-11' }
  expect((await inbox(rows, parent)).body).toEqual({ pending: [12, 11] })
  expect((await inbox(rows, child)).body).toEqual({ pending: [11] })
  for (const own of [{ can_view_balance: false }, { can_view_prices: false }])
    expect((await inbox(rows, { ...child, own })).body).toEqual({ pending: [] })
})

it.each(['inbox', 'malformed', 'directory', 'links'] as const)(
  'does not return pending IDs when a dependency fails (%s)',
  async (failure) => {
    const r = await inbox([event(11)], { failure })
    const local = failure === 'inbox' || failure === 'malformed'
    expect(r.status).toBe(local ? 503 : 502)
    expect(r.body).not.toHaveProperty('pending')
    if (local) expect(r.calls).toEqual(['auth', 'users', 'finance_review_pending'])
  },
)

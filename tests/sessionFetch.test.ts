import { describe, it, expect, vi } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createSessionFetch, shouldDeferUpdate } from '@/lib/sessionFetch'

const token = (session_id: string, seq = 1) => 'header.' + btoa(JSON.stringify({ session_id, seq })) + '.signature'
const old = token('a')
const fresh = token('a', 2)
const endpoint = 'https://app.example/functions/v1/uzi-erp-customers'
const refresh = 'https://app.example/auth/v1/token?grant_type=refresh_token'
const denied = (error = 'invalid authorization token', status = 401) => Response.json({ error }, { status })
function setup() {
  let current = old
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: { access_token: current } }, error: null })),
    refreshSession: vi.fn(async () => ({ data: { session: { access_token: (current = fresh) } }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
  }
  const send = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
    new Headers(init?.headers).get('authorization') === 'Bearer ' + fresh ? Response.json({ ok: true }) : denied(),
  )
  const request = createSessionFetch(() => auth as unknown as SupabaseClient['auth'], 'anon', send)
  const invoke = (action = 'list', url = endpoint) =>
    request(url, { method: 'POST', body: JSON.stringify({ action }), headers: { authorization: 'Bearer ' + old } })
  return {
    auth,
    send,
    invoke,
    change: (value: string) => {
      current = value
    },
  }
}

describe('session recovery', () => {
  it('honors Retry-After without blocking login, dropping sessions or recursively refreshing', async () => {
    vi.useFakeTimers()
    const auth = vi.fn()
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '8' } }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
    const request = createSessionFetch(auth, 'anon', send)
    try {
      await expect(request(refresh, { method: 'POST' })).rejects.toThrow(TypeError)
      expect(shouldDeferUpdate()).toBe(true)
      await vi.advanceTimersByTimeAsync(7999)
      await expect(request(refresh, { method: 'POST' })).rejects.toThrow(TypeError)
      expect(send).toHaveBeenCalledOnce()
      expect((await request(refresh.replace('refresh_token', 'password'), { method: 'POST' })).status).toBe(429)
      await vi.advanceTimersByTimeAsync(1)
      expect((await request(refresh, { method: 'POST' })).ok).toBe(true)
      expect(send).toHaveBeenCalledTimes(3)
      expect(auth).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(45000)
      expect(shouldDeferUpdate()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('bounds refresh requests and preserves cancellation without masking a definitive denial', async () => {
    const controller = new AbortController()
    const send = vi.fn().mockResolvedValueOnce(denied()).mockResolvedValueOnce(denied('gateway', 507))
    const request = createSessionFetch(vi.fn(), 'anon', send)
    expect((await request(refresh, { method: 'POST' })).status).toBe(401)
    expect(send.mock.calls[0][1].signal).toBeTruthy()
    await expect(request(new Request(refresh, { method: 'POST', signal: controller.signal }))).rejects.toThrow(
      TypeError,
    )
    controller.abort()
    expect(send.mock.calls[1][1].signal.aborted).toBe(true)
  })

  it('shares refresh across rejected reads and reuses the result for late responses', async () => {
    const { auth, invoke } = setup()
    const result = await Promise.all([invoke(), invoke('quote'), invoke('stock-share')])
    expect(result.every((r) => r.ok)).toBe(true)
    expect((await invoke()).ok).toBe(true)
    expect(auth.refreshSession).toHaveBeenCalledTimes(1)
  })
  it('retries only once even if the second request also fails', async () => {
    const { send, invoke } = setup()
    send.mockImplementation(async () => denied())
    expect((await invoke()).status).toBe(401)
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('clears only the invalid local session', async () => {
    const { auth, invoke } = setup()
    auth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: { code: 'refresh_token_not_found' },
    } as never)
    await invoke()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it('does not log out on temporary failure', async () => {
    const { auth, invoke } = setup()
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: { status: 503 } } as never)
    await invoke()
    expect(auth.signOut).not.toHaveBeenCalled()
  })
  it('ignores a previous login’s token', async () => {
    const { auth, invoke, change } = setup()
    change(token('b'))
    await invoke()
    expect(auth.refreshSession).not.toHaveBeenCalled()
    expect(auth.signOut).not.toHaveBeenCalled()
  })
  it('never replays a write', async () => {
    const { send, invoke, auth } = setup()
    await invoke('create-order')
    expect(auth.refreshSession).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledOnce()
  })
  it('ignores wrong passwords, permissions and auth endpoints', async () => {
    const { send, invoke, auth } = setup()
    send.mockResolvedValueOnce(denied('当前密码不正确')).mockResolvedValueOnce(denied('invalid token', 403))
    await invoke()
    await invoke()
    await invoke('list', 'https://app.example/auth/v1/token')
    expect(auth.refreshSession).not.toHaveBeenCalled()
  })
})

it.each(['refresh_token_not_found', 'session_not_found'])(
  'removes a revoked session via the SDK before JWT expiry (%s)',
  async (code) => {
    const calls: string[] = []
    const server: typeof fetch = async (input) => {
      const url = new URL(String(input))
      calls.push(url.pathname + url.search)
      if (url.searchParams.get('grant_type') === 'password') {
        return Response.json({
          access_token: old,
          refresh_token: 'test-only',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: 'first' },
        })
      }
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        return Response.json(
          { code, message: 'Invalid Refresh Token: Refresh Token Not Found' },
          { status: 400, headers: { 'X-Supabase-Api-Version': '2024-01-01' } },
        )
      }
      if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 })
      return denied()
    }
    const client: SupabaseClient = createClient('https://app.example', 'anon', {
      global: { fetch: createSessionFetch(() => client.auth, 'anon', server) },
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const events: string[] = []
    const listener = client.auth.onAuthStateChange((event) => {
      events.push(event)
    })
    await client.auth.signInWithPassword({ email: 'test@example.com', password: 'test' })
    await client.functions.invoke('uzi-erp-customers', { body: { action: 'list' } })
    expect(calls).toContain('/auth/v1/token?grant_type=refresh_token')
    expect(calls).not.toContain('/auth/v1/logout?scope=global')
    expect(events).toContain('SIGNED_OUT')
    expect((await client.auth.getSession()).data.session).toBeNull()
    listener.data.subscription.unsubscribe()
  },
)

it('recovers a dropped quote request without replaying a dropped order', async () => {
  const { send, invoke } = setup()
  send.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(Response.json({ ok: true }))
  expect((await invoke('quote')).ok).toBe(true)
  expect(send).toHaveBeenCalledTimes(2)
  send.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(invoke('create-order')).rejects.toThrow('Failed to fetch')
  expect(send).toHaveBeenCalledTimes(3)
})

it('retries a transient customer directory gateway failure only once', async () => {
  const { send, invoke } = setup()
  send.mockResolvedValue(new Response(null, { status: 502 }))
  expect((await invoke('list')).status).toBe(502)
  expect(send).toHaveBeenCalledTimes(2)
})

it('records live lookup attempts and handler duration separately from preflight and other reads', async () => {
  const { beginLoginTrace } = await import('@/lib/loginMetrics')
  const trace = beginLoginTrace()
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      new Response(null, { headers: { 'server-timing': 'ledger_total;dur=239, handler;dur=622, first;dur=0' } }),
    )
  const read = createSessionFetch(
    () => {
      throw new Error()
    },
    'anon',
    send,
  )
  await read(endpoint, { method: 'POST', body: JSON.stringify({ action: 'list', loginOnly: true }) })
  expect(trace).toMatchObject({ handler: 622, ledger: 239, network_retry_count: 1, attempts: 2, first_request: false })
})

it('bounds slow screen reads without adding retries or touching writes', async () => {
  const { invoke, send } = setup()
  const signals: (AbortSignal | null | undefined)[] = []
  send.mockImplementation(async (_input, init) => {
    signals.push(init?.signal)
    return Response.json({})
  })
  await invoke('inventory')
  await invoke('history')
  await invoke('list', 'https://app.example/rest/v1/rpc/workspace_queue')
  await invoke('create-order')
  await invoke('write', 'https://app.example/rest/v1/rpc/assign_order_exception')
  const request = createSessionFetch(
    () => {
      throw Error('unexpected auth')
    },
    'anon',
    send,
  )
  const trade = 'https://app.example/rest/v1/rpc/trade_book'
  await request(trade, { method: 'POST', body: '{"op":"read"}' })
  await request(trade, { method: 'POST', body: '{"op":"save"}' })
  expect(signals.map(Boolean)).toEqual([true, true, true, false, false, true, false])
  const controller = new AbortController()
  await request('https://app.example/rest/v1/products', { signal: controller.signal })
  controller.abort()
  expect(signals.at(-1)?.aborted).toBe(true)
  expect(send).toHaveBeenCalledTimes(8)
})

it.each(['im_send', 'im_ack', 'im_change', 'trade_book'])(
  'does not time out or replay dropped %s writes',
  async (name) => {
    const send = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
      throw new TypeError('offline')
    })
    const request = createSessionFetch(
      () => {
        throw Error('unexpected auth')
      },
      'anon',
      send,
    )
    await expect(
      request('https://app.example/rest/v1/rpc/' + name, {
        method: 'POST',
        body: JSON.stringify(name === 'trade_book' ? { k: 'buy', op: 'save' } : { target: 'A' }),
      }),
    ).rejects.toThrow('offline')
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][1]?.signal).toBeUndefined()
  },
)

it.each(['im_inbox', 'trade_book'])('bounds %s reads through the SDK without replay on timeout', async (name) => {
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  try {
    const send = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      controller.abort(new DOMException('timeout', 'TimeoutError'))
      init?.signal?.throwIfAborted()
      return Response.json([])
    })
    const client: SupabaseClient = createClient('https://app.example', 'anon', {
      auth: { storageKey: 'read-' + name, autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: createSessionFetch(() => client.auth, 'anon', send) },
    })
    const result = await client.rpc(
      name,
      name === 'im_inbox' ? { target: 'room' } : { k: 'buy', op: 'summary', arg: {} },
    )
    expect(result.error).toBeTruthy()
    expect(timeout).toHaveBeenCalledWith(25000)
    expect(send).toHaveBeenCalledOnce()
  } finally {
    timeout.mockRestore()
  }
})

it('does not let the SDK replay a timed-out page request', async () => {
  const { invoke, send } = setup()
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  try {
    send.mockImplementation(async (_input, init) => {
      controller.abort(new DOMException('timeout', 'TimeoutError'))
      init?.signal?.throwIfAborted()
      return Response.json({})
    })
    await expect(invoke('inventory')).rejects.toMatchObject({ name: 'AbortError' })
    expect(send).toHaveBeenCalledOnce()
  } finally {
    timeout.mockRestore()
  }
})

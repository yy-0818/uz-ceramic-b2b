import { finderMark, finderTiming } from './finderTiming'
import { observeLoginRead } from './loginMetrics'
import type { SupabaseClient } from '@supabase/supabase-js'

type Auth = Pick<SupabaseClient['auth'], 'getSession' | 'refreshSession' | 'signOut'>

// Compare lineage only. JWT verification remains on the server.
function sessionId(token: string) {
  try {
    const payload = token.split('.')[1]!
    const id = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).session_id
    return typeof id === 'string' && id ? id : undefined
  } catch {
    return undefined
  }
}

async function tokenRejected(response: Response) {
  const body = await response
    .clone()
    .json()
    .catch(() => null)
  return (
    ['PGRST301', 'PGRST303', 'session_not_found', 'bad_jwt'].includes(body?.code) ||
    /^(invalid (authorization token|token|jwt)|jwt expired|expired jwt|session not found)$/i.test(
      body?.error ?? body?.message ?? '',
    )
  )
}

function isRead(url: string, init?: RequestInit) {
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return true
  if (!url.endsWith('/functions/v1/uzi-erp-customers') || method !== 'POST' || typeof init?.body !== 'string')
    return false
  try {
    return ['list', 'prices', 'balances', 'quote', 'price-config', 'stock-share', 'inventory', 'reservations'].includes(
      JSON.parse(init.body)?.action,
    )
  } catch {
    return false
  }
}

// Only known screen reads get a network deadline. This list does not change
// retry eligibility: even a timed out RPC is never automatically replayed.
const pageQueries = new Set([
  'catalog_startup_preview',
  'catalog_startup',
  'catalog_compact',
  'catalog_summary',
  'catalog_surface_groups',
  'test_stock_catalog',
  'managed_accounts',
  'workspace_queue',
  'workspace_exceptions',
  'im_inbox',
  'list_chat_team',
  'reservation_ordering_enabled',
  'child_inventory_access',
  'rpc_chat_admin_list_conversations',
  'rpc_chat_unread_counts',
  'rpc_chat_peer_names',
  'rpc_notifications_list',
  'rpc_notifications_unread_count',
])

function pageReadRequest(url: string, init?: RequestInit) {
  if (url.endsWith('/functions/v1/uzi-erp-customers')) {
    if (isRead(url, init)) return true
    try {
      return (
        init?.method === 'POST' &&
        typeof init.body === 'string' &&
        ['history', 'statement'].includes(JSON.parse(init.body).action)
      )
    } catch {
      return false
    }
  }
  if (!url.includes('/rest/v1/')) return false
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return true
  const rpc = url.split('/rest/v1/rpc/')[1]
  if (!rpc || method !== 'POST') return false
  if (rpc !== 'trade_book') return pageQueries.has(rpc)
  try {
    return typeof init?.body === 'string' && ['read', 'access', 'summary'].includes(JSON.parse(init.body).op)
  } catch {
    return false
  }
}

export function createSessionFetch(
  getAuth: () => Auth,
  anonKey: string,
  send: typeof fetch = (...args) => fetch(...args),
): typeof fetch {
  const pending = new Map<string, Promise<string | null>>()

  async function recover(token: string, id: string) {
    const auth = getAuth()
    const current = (await auth.getSession()).data.session
    if (!current || sessionId(current.access_token) !== id) return null
    if (current.access_token !== token) return current.access_token
    const { data, error } = await auth.refreshSession()
    if (error) {
      // Revocation can leave a still-unexpired JWT in SDK storage.
      if (
        error.name === 'AuthSessionMissingError' ||
        [
          'session_not_found',
          'session_expired',
          'refresh_token_not_found',
          'refresh_token_already_used',
          'user_not_found',
          'user_banned',
        ].includes(error.code ?? '')
      ) {
        if ((await auth.getSession()).data.session?.access_token === token) {
          await auth.signOut({ scope: 'local' })
        }
      }
      return null
    }
    const next = data.session?.access_token
    return next && sessionId(next) === id ? next : null
  }

  return async (input, init) => {
    const url = (input instanceof Request ? input.url : String(input)).split('?')[0]!
    // Auth calls run inside the SDK lock. Never recursively refresh them.
    if (!/\/(functions|rest|storage)\/v1\//.test(url)) return send(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const token = headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const retryRead =
      !(input instanceof Request) && url.endsWith('/functions/v1/uzi-erp-customers') && isRead(url, init)
    // Share one budget across attempts, including body download. Keep caller cancellation.
    if (!(input instanceof Request) && pageReadRequest(url, init) && typeof AbortSignal.timeout === 'function') {
      const timeout = AbortSignal.timeout(25000)
      if (!init?.signal) init = { ...init, signal: timeout }
      else if (typeof AbortSignal.any === 'function')
        init = { ...init, signal: AbortSignal.any([init.signal, timeout]) }
    }
    const attempt = async (opts?: RequestInit, retry = false) => {
      const observe = retryRead ? observeLoginRead(opts?.body, retry) : undefined
      const stage =
        finderTiming &&
        url.match(
          /\/rest\/v1\/(?:rpc\/)?(catalog_compact|catalog_startup_preview|accounts|v_products_with_colors)$/,
        )?.[1]
      if (stage) finderMark(stage + '.start')
      const result = await send(input, opts).catch((error) => {
        // The REST SDK would treat a TimeoutError as a new retryable network error.
        if (opts?.signal?.aborted && error?.name === 'TimeoutError')
          throw new DOMException('Read timed out', 'AbortError')
        throw error
      })
      if (stage) finderMark(stage + '.headers')
      observe?.(result)
      return result
    }
    let response: Response | undefined
    try {
      response = await attempt(init)
    } catch (error) {
      if (!retryRead || !(error instanceof TypeError) || init?.signal?.aborted) throw error
    }
    // Retry one transient failure with the original credentials. Never replay
    // an order or other write after an ambiguous network failure.
    if (!response || (retryRead && [502, 503, 504].includes(response.status))) {
      await new Promise((resolve) => setTimeout(resolve, 350))
      init?.signal?.throwIfAborted()
      response = await attempt(init, true)
    }
    if (!token || token === anonKey || response.status !== 401) return response
    const id = sessionId(token)
    if (!id || !(await tokenRejected(response))) return response
    let task = pending.get(token)
    if (!task) {
      task = recover(token, id).finally(() => pending.delete(token))
      pending.set(token, task)
    }
    const next = await task
    // Never replay orders, password changes or consumed streams.
    if (!next || init?.signal?.aborted || input instanceof Request || !isRead(url, init)) return response
    headers.set('Authorization', 'Bearer ' + next)
    return attempt({ ...init, headers })
  }
}

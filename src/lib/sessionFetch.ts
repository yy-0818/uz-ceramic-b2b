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
    const attempt = async (opts?: RequestInit, retry = false) => {
      const observe = retryRead ? observeLoginRead(opts?.body, retry) : undefined
      const result = await send(input, opts)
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

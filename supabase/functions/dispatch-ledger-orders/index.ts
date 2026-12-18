import { dispatchOrders, reconcileOrderPrices, trackOrders } from '../_shared/dispatch-orders.mjs'
import { timingSafeEqual } from 'node:crypto'
import { createClient } from 'npm:@supabase/supabase-js@2.110.8'

const options = { auth: { persistSession: false, autoRefreshToken: false } }
Deno.serve(async (req) => {
  const encode = new TextEncoder()
  const token = encode.encode(Deno.env.get('LEDGER_ORDER_TOKEN') ?? '')
  const given = encode.encode(req.headers.get('x-order-token') ?? '')
  if (req.method !== 'POST' || token.length < 32 || given.length !== token.length || !timingSafeEqual(token, given))
    return new Response(null, { status: 401 })
  const start = Date.now()
  const env = (k: string) => {
    const v = Deno.env.get(k)
    if (!v) throw Error(k)
    return v
  }
  const local = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), options)
  const ledger = createClient(env('B2B_LEDGER_SUPABASE_URL'), env('B2B_LEDGER_SUPABASE_ANON_KEY'), {
    ...options,
    db: { schema: 'ledger' },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
  })
  const login = await ledger.auth.signInWithPassword({
    email: env('LEDGER_ORDER_EMAIL'),
    password: env('LEDGER_ORDER_PASSWORD'),
  })
  if (login.error) return new Response('接单服务认证失败', { status: 502 })
  try {
    const tracking = trackOrders(local, ledger).catch((error) => {
      console.error('履约回传失败', error instanceof Error ? error.message : 'RPC')
      return false
    })
    const response = await dispatchOrders(local, ledger, start)
    const tracked = await tracking
    if (Date.now() - start < 30000) {
      try {
        await reconcileOrderPrices(local, ledger)
      } catch (error) {
        console.error('订单成交价回传失败，稍后重试', error instanceof Error ? error.message : 'RPC')
        return new Response('PRICE_RECEIPT_RETRY', { status: 502 })
      }
    }
    return tracked === false ? new Response('TRACKING_RETRY', { status: 502 }) : response
  } finally {
    await ledger.auth.signOut({ scope: 'local' })
  }
})

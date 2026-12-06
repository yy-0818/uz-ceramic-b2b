import { timingSafeEqual } from 'node:crypto'
import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { normalizeInventory } from '../_shared/ledger-inventory.mjs'

const encoder = new TextEncoder()
const options = { auth: { persistSession: false, autoRefreshToken: false } }

function required(key: string): string {
  const value = Deno.env.get(key)
  if (!value) throw new Error(`Missing server setting: ${key}`)
  return value
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 })

  const secret = Deno.env.get('LEDGER_INVENTORY_CRON_TOKEN')
  const supplied = request.headers.get('x-ledger-inventory-token') ?? ''
  if (!secret || supplied.length !== secret.length) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const expectedBytes = encoder.encode(secret)
  const suppliedBytes = encoder.encode(supplied)
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const sourceUrl = required('LEDGER_SUPABASE_URL')
    const targetUrl = required('SUPABASE_URL')
    if (new URL(sourceUrl).origin === new URL(targetUrl).origin) throw new Error('Source and target must be different')
    const source = createClient(sourceUrl, required('LEDGER_SUPABASE_ANON_KEY'), { ...options, db: { schema: 'ledger' } })
    const target = createClient(targetUrl, required('SUPABASE_SERVICE_ROLE_KEY'), options)
    const { error: loginError } = await source.auth.signInWithPassword({
      email: required('LEDGER_INVENTORY_EMAIL'),
      password: required('LEDGER_INVENTORY_PASSWORD'),
    })
    if (loginError) throw new Error(`Ledger login failed: ${loginError.code ?? loginError.status}`)
    try {
      const fetchedAt = new Date().toISOString()
      const { data: snapshot, error: readError } = await source.rpc('stock_summary')
      if (readError) throw new Error(`Ledger stock read failed: ${readError.message}`)
      const products = normalizeInventory(snapshot)
      const { data, error: writeError } = await target.rpc('sync_ledger_inventory', {
        p_fetched_at: fetchedAt,
        p_products: products,
      })
      if (writeError) throw new Error(`B2B stock write failed: ${writeError.message}`)
      return Response.json({ fetched_at: fetchedAt, cutoff: snapshot.cutoff, ...data })
    } finally {
      const { error } = await source.auth.signOut({ scope: 'local' })
      if (error) console.warn('Ledger sync session cleanup failed', error.code ?? error.status)
    }
  } catch (error) {
    console.error('Ledger inventory sync failed', error instanceof Error ? error.message : String(error))
    return Response.json({ error: 'Inventory sync failed' }, { status: 502 })
  }
})

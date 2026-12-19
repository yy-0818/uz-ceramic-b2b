import { MissingShareRules, notifyReceipts, readShare, reservedColors, shareGrants } from '../_shared/stock-share.ts'
import { timingSafeEqual } from 'node:crypto'
import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { applyPalletSizes, normalizeInventory, readPacking, readStock } from '../_shared/ledger-inventory.mjs'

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
    const sourceUrl = required('B2B_LEDGER_SUPABASE_URL')
    const targetUrl = required('SUPABASE_URL')
    if (new URL(sourceUrl).origin === new URL(targetUrl).origin) throw new Error('Source and target must be different')
    const source = createClient(sourceUrl, required('B2B_LEDGER_SUPABASE_ANON_KEY'), {
      ...options,
      db: { schema: 'ledger' },
    })
    const target = createClient(targetUrl, required('SUPABASE_SERVICE_ROLE_KEY'), options)
    try {
      const fetchedAt = new Date().toISOString()
      const snapshot = await readStock(source, {
        email: required('B2B_LEDGER_INVENTORY_EMAIL'),
        password: required('B2B_LEDGER_INVENTORY_PASSWORD'),
      })
      const share = await readShare(source, snapshot.rows).catch((error) => {
        if (!(error instanceof MissingShareRules)) throw error
        console.error(error.message)
        return null
      })
      const products = normalizeInventory(snapshot, share?.fold)
      const reservations =
        share && Array.isArray(snapshot.reservations) ? reservedColors(share, snapshot.reservations) : new Map()
      // Packing is optional. A missing source RPC must not interrupt stock updates.
      const packing = await readPacking(source).catch(() => null)
      if (!packing) console.warn('Pallet sizes unavailable')
      applyPalletSizes(products, packing)
      applyPalletSizes(
        Array.from(reservations, ([model, colors]) => ({ model, colors })),
        packing,
      )
      const { data, error: writeError } = await target.rpc('sync_order_inventory', {
        p_sheets: share ? shareGrants(share) : null,
        p_receipts: snapshot.receipts,
        p_fetched_at: fetchedAt,
        p_products: products.map((p: { model: string }) => ({ ...p, reservations: reservations.get(p.model) ?? [] })),
      })
      if (writeError) throw new Error(`B2B stock write failed: ${writeError.message}`)
      // Inventory is already committed. Retry failed deliveries on the next sync.
      const notifications = share
        ? await notifyReceipts(source, target, share, fetchedAt).catch((error) => {
            console.error('Receipt notification failed', error.message)
            return null
          })
        : null
      return Response.json({
        notifications,
        fetched_at: fetchedAt,
        cutoff: snapshot.cutoff,
        shares_updated: !!share,
        // Distinguish a missing Ledger contract from a valid empty reservation list.
        reservation_rows: Array.isArray(snapshot.reservations) ? snapshot.reservations.length : null,
        ...data,
      })
    } finally {
      const { error } = await source.auth.signOut({ scope: 'local' })
      if (error) console.warn('Ledger sync session cleanup failed', error.code ?? error.status)
    }
  } catch (error) {
    console.error('Ledger inventory sync failed', error instanceof Error ? error.message : String(error))
    return Response.json({ error: 'Inventory sync failed' }, { status: 502 })
  }
})

import { readShare, reservedColors, shareGrants } from '../supabase/functions/_shared/stock-share.ts'
import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'

import {
  applyPalletSizes,
  normalizeInventory,
  readPacking,
  readStock,
} from '../supabase/functions/_shared/ledger-inventory.mjs'

export { normalizeInventory }

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`缺少环境变量 ${name}`)
  return value
}

async function main() {
  const flags = process.argv.slice(2)
  if (flags.some((flag) => flag !== '--write')) throw new Error('仅支持 --write 参数')
  const options = { auth: { persistSession: false, autoRefreshToken: false } }
  const sourceUrl = required('B2B_LEDGER_SUPABASE_URL')
  const ledger = createClient(sourceUrl, required('B2B_LEDGER_SUPABASE_ANON_KEY'), {
    ...options,
    db: { schema: 'ledger' },
  })
  const fetchedAt = new Date().toISOString()
  let data, share, packing
  try {
    data = await readStock(ledger, {
      email: required('B2B_LEDGER_INVENTORY_EMAIL'),
      password: required('B2B_LEDGER_INVENTORY_PASSWORD'),
    })
    share = await readShare(ledger, data.rows)
    packing = await readPacking(ledger).catch(() => null)
  } finally {
    await ledger.auth.signOut({ scope: 'local' })
  }
  const products = normalizeInventory(data, share.fold)
  const reservations = reservedColors(share, data.reservations)
  applyPalletSizes(
    Array.from(reservations, ([model, colors]) => ({ model, colors })),
    packing,
  )
  applyPalletSizes(products, packing)
  if (!packing) console.warn('Pallet sizes unavailable')
  console.log(
    JSON.stringify({
      cutoff: data.cutoff,
      products: products.length,
      stockRows: products.reduce((n, p) => n + p.colors.length, 0),
    }),
  )

  if (flags.includes('--write')) {
    const destinationUrl = required('B2B_SUPABASE_URL')
    if (new URL(sourceUrl).origin === new URL(destinationUrl).origin) throw new Error('流水账和 B2B 数据源地址相同')
    const destination = createClient(destinationUrl, required('B2B_SUPABASE_SERVICE_ROLE_KEY'), options)
    const { data: result, error: syncError } = await destination.rpc('sync_order_inventory', {
      p_receipts: data.receipts,
      p_sheets: shareGrants(share),
      p_fetched_at: fetchedAt,
      p_products: products.map((p) => ({ ...p, reservations: reservations.get(p.model) ?? [] })),
    })
    if (syncError) throw new Error(`写入 B2B 库存失败：${syncError.message}`)
    console.log(JSON.stringify(result))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

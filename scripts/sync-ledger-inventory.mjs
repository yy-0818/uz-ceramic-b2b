import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'

import { normalizeInventory } from '../supabase/functions/_shared/ledger-inventory.mjs'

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
  const sourceUrl = required('LEDGER_SUPABASE_URL')
  const ledger = createClient(sourceUrl, required('LEDGER_SUPABASE_ANON_KEY'), {
    ...options,
    db: { schema: 'ledger' },
  })
  const { error: loginError } = await ledger.auth.signInWithPassword({
    email: required('LEDGER_INVENTORY_EMAIL'),
    password: required('LEDGER_INVENTORY_PASSWORD'),
  })
  if (loginError) throw new Error('流水账库存读取账号登录失败')

  const fetchedAt = new Date().toISOString()
  const { data, error } = await ledger.rpc('stock_summary')
  if (error) throw new Error(`读取流水账库存失败：${error.message}`)
  const products = normalizeInventory(data)
  console.log(JSON.stringify({ cutoff: data.cutoff, products: products.length, stockRows: products.reduce((n, p) => n + p.colors.length, 0) }))

  if (flags.includes('--write')) {
    const destinationUrl = required('B2B_SUPABASE_URL')
    if (new URL(sourceUrl).origin === new URL(destinationUrl).origin) throw new Error('流水账和 B2B 数据源地址相同')
    const destination = createClient(destinationUrl, required('B2B_SUPABASE_SERVICE_ROLE_KEY'), options)
    const { data: result, error: syncError } = await destination.rpc('sync_ledger_inventory', {
      p_fetched_at: fetchedAt,
      p_products: products,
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

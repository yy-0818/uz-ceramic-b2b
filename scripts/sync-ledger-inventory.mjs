import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const gradeLevels = new Map([['1级', 1], ['优等品', 1], ['2级', 2]])
const uncolored = '无色号'

function wholeBoxes(value) {
  if (value == null || !Number.isFinite(Number(value))) throw new Error('流水账返回了无效箱数')
  return Math.max(0, Math.floor(Number(value)))
}

function conversion(spec) {
  if (!/^\d+\*\d+\*\d+$/.test(spec ?? '')) return null
  const rate = spec.split('*').reduce((area, part) => area * Number(part), 1) / 1e6
  return Number.isFinite(rate) && rate > 0 ? rate : null
}

export function normalizeInventory(snapshot) {
  if (!snapshot?.cutoff || !Array.isArray(snapshot.rows) || !snapshot.rows.length || !Array.isArray(snapshot.colors)) {
    throw new Error('流水账库存响应为空或不完整。同步已停止')
  }

  const products = new Map()
  const sourceKeys = new Set()
  for (const row of snapshot.rows) {
    const level = gradeLevels.get(row.grade)
    if (!level) continue
    const model = row.model?.trim()
    if (!model) throw new Error('流水账库存缺少型号')
    const key = JSON.stringify([model, row.grade])
    if (sourceKeys.has(key)) throw new Error(`流水账库存型号和等级重复：${model} ${row.grade}`)
    sourceKeys.add(key)

    const groups = Array.isArray(row.grps) ? row.grps.filter(Boolean) : []
    const product = products.get(model) ?? {
      model,
      category: row.series?.trim() || '未分类',
      stock_group: groups.length === 1 ? groups[0] : null,
      rates: [null, null],
      available: [0, 0],
      colors: [],
    }
    product.rates[level - 1] ??= conversion(row.spec)
    product.available[level - 1] += Number(row.now_boxes) - Number(row.resv_boxes) - Number(row.pend_boxes)
    products.set(model, product)
  }

  if (!products.size) throw new Error('流水账库存没有可识别的一级或二级商品')
  for (const product of products.values()) product.available = product.available.map(wholeBoxes)

  const seenColors = new Set()
  for (const { model, color, b } of snapshot.colors) {
    const product = products.get(model?.trim())
    if (!product) continue
    const code = color?.trim().toUpperCase()
    const key = JSON.stringify([product.model, code])
    if (!code || code === uncolored || seenColors.has(key)) throw new Error(`流水账色号无效或重复：${product.model}`)
    seenColors.add(key)
    const boxes = Math.min(wholeBoxes(b), product.available[0])
    if (boxes > 0) product.colors.push({ color_code: code, stock_level: 1, boxes })
    product.available[0] -= boxes
  }

  return [...products.values()].map(({ rates, available, colors, ...product }) => {
    available.forEach((boxes, index) => {
      if (boxes > 0) colors.push({ color_code: uncolored, stock_level: index + 1, boxes })
    })
    return { ...product, conversion_rate: rates[0] ?? rates[1], conversion_rate_level2: rates[1], colors }
  })
}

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

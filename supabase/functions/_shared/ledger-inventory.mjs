const gradeLevels = new Map([
  ['1级', 1],
  ['优等品', 1],
  ['2级', 2],
])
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

export function normalizeInventory(snapshot, fold = new Map()) {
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
    const counts = [row.now_boxes, row.resv_boxes, row.pend_boxes]
    if (
      counts.some(
        (value) =>
          !['string', 'number'].includes(typeof value) || !String(value).trim() || !Number.isFinite(Number(value)),
      )
    ) {
      throw new Error('库存快照缺少实物、预留或订单占用箱数')
    }
    product.available[level - 1] += Number(row.now_boxes) - Number(row.resv_boxes) - Number(row.pend_boxes)
    products.set(model, product)
  }

  if (!products.size) throw new Error('流水账库存没有可识别的一级或二级商品')
  // Ledger StockShare rolls downgraded codes into the original model before rounding.
  for (const [model, original] of fold) {
    const child = products.get(model)
    const parent = products.get(original)
    if (!child || !parent) continue
    parent.available[1] += child.available[0] + child.available[1]
    parent.rates[1] ??= child.rates[1] ?? child.rates[0]
    products.delete(model)
  }
  for (const { model, b } of snapshot.colors) {
    const product = products.get(model?.trim())
    if (product && Number(b) < 0) product.available[0] -= Number(b)
  }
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

// Reauthenticate only the read, never retry a target database write.
export async function readStock(source, credentials) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error: loginError } = await source.auth.signInWithPassword(credentials)
    if (loginError) throw new Error('流水账库存读取账号登录失败')
    const { data, error, status } = await source.rpc('b2b_stock_snapshot', {})
    if (!error) return data
    if (status !== 401 || error.code === '42501') throw new Error('库存读取失败 ' + (error.code ?? status))
  }
  throw new Error('流水账库存登录已过期')
}

export function applyPalletSizes(products, packing) {
  for (const { model, colors } of products) {
    const original = model.replace(/-?(开票)?(二级|降级|处理|特价|清仓)+$/, '')
    const base = packing?.[model] ?? packing?.[original]
    const suffix = Number(original.match(/-(33|34)$/)?.[1])
    for (const color of colors) {
      const rule = color.stock_level === 2 ? (packing?.[model + '二级'] ?? base) : base
      const size = rule?.colors?.[color.color_code] ?? rule?.size ?? suffix
      color.boxes_per_pallet = Number.isInteger(size) && size > 0 && size <= 999 ? size : null
    }
  }
}

// Newest first. Keep the grade-specific pack and the exact color when present.
// A manual override on the same product applies to all of its colors.
export function receiptPacking(receipts, overrides) {
  const packing = Object.create(null)
  for (const row of receipts) {
    const model = row.model?.trim()
    const size = Number(row.per_pallet)
    if (!model || !Number.isInteger(size) || size < 1 || size > 999) continue
    const key = row.grade === '2级' ? model + '二级' : model
    const rule = (packing[key] ??= { size, colors: Object.create(null) })
    const code = row.color?.trim().toUpperCase()
    if (code && row.grade !== '2级') rule.colors[code] ??= size
  }
  for (const { model, pp_hand } of overrides) {
    if (pp_hand) packing[model] = { size: pp_hand }
  }
  return packing
}

export async function readPacking(source) {
  // Read only the fields available to the existing inventory reader.
  const timeout = AbortSignal.timeout(16000)
  async function pages(query) {
    const rows = []
    for (;;) {
      const { data, error } = await query()
        .range(rows.length, rows.length + 999)
        .abortSignal(timeout)
      if (error || !data) throw new Error('Incomplete packing records')
      rows.push(...data)
      if (data.length < 1000) return rows
    }
  }
  const [overrides, receipts] = await Promise.all([
    pages(() => source.from('products').select('model,pp_hand').not('pp_hand', 'is', null).order('model')),
    pages(() =>
      source
        .from('production_entries')
        .select('model,grade,color,per_pallet')
        .is('deleted_at', null)
        .gt('per_pallet', 0)
        .in('grade', ['优等品', '1级', '2级'])
        .order('date', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false }),
    ),
  ])
  console.info('Packing input counts', receipts.length, overrides.length)
  return receiptPacking(receipts, overrides)
}

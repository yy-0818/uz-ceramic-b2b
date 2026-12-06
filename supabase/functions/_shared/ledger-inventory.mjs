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

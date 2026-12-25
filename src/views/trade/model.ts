import type { ProductWithColors as Product } from '@/composables/useProducts'
import { demand, sizeOf } from '@/components/finder/tools'
import type { CartItem } from '@/composables/useCart'
export type Unit = 'box' | 'm2' | 'pallet'
export type Line = {
  id: string
  model: string
  level: 1 | 2
  shade: string
  amount: number
  unit: Unit
  kg: number
  price: number | null
  cost: number | null
  alias: string
  raw?: string
  done?: number
}
export const line = (model: string, amount = 1, level: 1 | 2 = 1, shade = ''): Line => ({
  id: crypto.randomUUID(),
  model,
  amount,
  level,
  shade,
  unit: 'box',
  kg: 0,
  alias: '',
  price: null,
  cost: null,
})
export const documentOf = (title: string) => ({
  id: crypto.randomUUID(),
  title,
  number:
    'QT-' +
    new Date().toISOString().slice(0, 10).replaceAll('-', '') +
    '-' +
    crypto.randomUUID().slice(0, 6).toUpperCase(),
  lines: [] as Line[],
  loss: 5,
  note: '',
  customer: '',
  discount: 0,
  delivery: 0,
  currency: 'UZS',
  days: 7,
  type: 'quote',
  hidden: false,
  template: false,
  archived: false,
  truck: '',
  scene: '',
  source: '',
  language: 'zh',
  updated: Date.now(),
})
export type Doc = ReturnType<typeof documentOf>
export const emptyBook = () => ({
  docs: [] as Doc[],
  trucks: [] as { name: string; capacity: number; packing: number; reserve: number }[],
  weights: {} as Record<string, number>,
  shop: '',
  contact: '',
  logo: '',
  theme: '#155e52',
  contacts: [] as string[],
  lists: [] as { name: string; currency: string; prices: Record<string, number> }[],
})
export type Book = ReturnType<typeof emptyBook>
export type Link = {
  token: string
  doc: string
  expires: string
  version: number
  stopped: boolean
  views: number
  pin?: string
  response?: string
}
export function parse(text: string, level: 1 | 2 = 1, unit: Unit = 'box') {
  const rows = text
    .normalize('NFKC')
    .trim()
    .split(/\r?\n/)
    .filter((x) => x.trim())
  if (rows.length > 500 || text.length > 100000) throw Error('LIMIT')
  return rows
    .filter((x) => !/^\s*(型号|model|модель|Артикул)\s*[,;\t]/i.test(x))
    .map((raw) => {
      const pieces = raw
        .trim()
        .replace(/(\d),(\d+)(?=\s*(?:m2|м2|平方米)$)/i, '$1.$2')
        .split(/[\s,;|]+/)
        .filter(Boolean)
      const row = line(pieces.shift()!.toUpperCase(), 0, level)
      row.unit = unit
      let s = pieces.join(' ').toLowerCase()
      if (/^[12] [^ ]+ \d/.test(s) && /[\t,;]/.test(raw)) s = 'l' + s
      const g = s.match(/(?:^|\s)(一级品?|二级品?|[12]\s*(?:сорт|nav)|l[12])(?=\s|$)/)
      if (g) {
        row.level = /2|二/.test(g[1]!) ? 2 : 1
        s = s.replace(g[0], ' ').trim()
      }
      const qty = s.match(
        /(?:^|\s)(\d+(?:\.\d+)?)\s*(箱|коробок|коробки|кор\.?|quti|boxes?|box|m2|м2|平方米|托盘?|palet|pallets?|поддон[аы]?)?$/,
      )
      if (qty) {
        row.amount = Number(qty[1])
        const u = qty[2] || ''
        if (u) row.unit = /m2|м2|平方米/.test(u) ? 'm2' : /托|pal|под/.test(u) ? 'pallet' : 'box'
        const code = s.slice(0, qty.index).trim()
        if (code && !/^[a-zа-я][\w-]{0,15}$/i.test(code)) {
          row.amount = 0
          row.raw = raw
        } else row.shade = code.toUpperCase()
      } else row.raw = raw
      return row
    })
}
export const rateOf = (p: Product | undefined, l: Line) =>
  Number(l.level === 2 ? (p?.conversion_rate_level2 ?? p?.conversion_rate) : p?.conversion_rate)
export function resolve(
  lines: Line[],
  catalog: Map<string, Product>,
  cart: CartItem[],
  loss: number,
  weights: Record<string, number> = {},
) {
  const held = new Map(cart.map((c) => [JSON.stringify([c.product_id, c.stock_level, c.color_code]), c.boxes]))
  return lines.map((l) => {
    const p = catalog.get(l.model.trim().toUpperCase()),
      rate = rateOf(p, l)
    const options = (p?.colors || [])
      .filter((c) => c.stock_level === l.level)
      .map((c) => {
        const key = JSON.stringify([p?.product_id, l.level, c.color_code])
        return { ...c, key, left: Math.max(0, c.boxes - (held.get(key) || 0)) }
      })
      .sort((a, b) => b.left - a.left)
    const best = l.shade ? options.find((c) => c.color_code === l.shade) : options[0]
    const pack = Number(best?.boxes_per_pallet) || 0
    const n =
      l.unit === 'm2' && p ? demand(p, l.level, l.amount, loss) : l.unit === 'pallet' ? pack * l.amount : l.amount
    const boxes =
      Number.isSafeInteger(n) && n > 0 && n <= 10000000 && (l.unit !== 'pallet' || Number.isInteger(l.amount)) ? n : 0
    const area = rate > 0 && Number.isFinite(rate) ? Math.round(rate * boxes * 1000) / 1000 : 0
    const available = best?.left || 0
    const ok = !!p && !!best && area > 0 && available >= boxes && boxes > 0
    if (ok && best) held.set(best.key, (held.get(best.key) || 0) + boxes)
    const mass = l.kg || weights[l.model] || weights[p?.category || ''] || weights[p ? sizeOf(p) : ''] || 0
    return { l, p, boxes, area, rate, pack, available, ok, best, options, kg: mass > 0 && boxes ? mass * boxes : 0 }
  })
}
export function splitLoad(rows: ReturnType<typeof resolve>, capacity: number) {
  if (
    !Number.isFinite(capacity) ||
    capacity <= 0 ||
    rows.some((r) => !(r.kg > 0) || !r.boxes || r.kg / r.boxes > capacity)
  )
    throw Error('WEIGHT')
  const loads: Line[][] = [[]]
  let space = capacity
  for (const { l, boxes, kg } of rows) {
    let remaining = boxes
    while (remaining > 0) {
      const take = Math.min(remaining, Math.floor(space / (kg / boxes)))
      if (!take) {
        if (loads.length >= 100) throw Error('LIMIT')
        loads.push([])
        space = capacity
        continue
      }
      loads.at(-1)!.push({ ...l, id: crypto.randomUUID(), unit: 'box', amount: take })
      remaining -= take
      space -= take * (kg / boxes)
    }
  }
  return loads
}
export function safeImage(src?: string | null) {
  if (!src) return ''
  const root =
    (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '') + '/storage/v1/object/public/product-images/'
  return /^\/showroom\/[\w-]+\.webp$/.test(src) ||
    (root.startsWith('https://') &&
      src.startsWith(root) &&
      /^[\w/-]+\.(webp|png|avif|jpe?g)$/i.test(src.slice(root.length)))
    ? src
    : ''
}
export const money = (n: number) => Math.round(n * 100) / 100
export const total = (lines: { price: unknown; area: unknown }[], discount: unknown, delivery: unknown) =>
  money(lines.reduce((a, x) => a + money(Number(x.area) * Number(x.price)), 0) + Number(delivery) - Number(discount))
export function project(d: Doc, book: Book, rows: ReturnType<typeof resolve>) {
  const quote = d.type === 'quote'
  return {
    scene: d.scene || '',
    shop: book.shop,
    contact: book.contact,
    theme: book.theme,
    logo: book.logo,
    title: d.title,
    language: d.language,
    note: d.note,
    type: d.type,
    number: d.number,
    currency: d.currency,
    date: new Date().toISOString(),
    until: new Date(Date.now() + 86400000 * d.days).toISOString(),
    discount: quote ? d.discount : 0,
    delivery: quote ? d.delivery : 0,
    lines: rows.map(({ l, p, boxes, area }) => ({
      name: l.alias || l.model,
      image: safeImage(p?.image_url),
      size: p ? sizeOf(p) : '',
      grade: 'L' + l.level,
      shade: l.shade,
      qty: quote ? boxes : 0,
      area: quote ? area : 0,
      price: d.hidden ? null : l.price,
    })),
  }
}
export type Snapshot = ReturnType<typeof project> & { version?: number }

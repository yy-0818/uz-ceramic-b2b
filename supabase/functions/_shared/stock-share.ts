import { readAll } from './ledger-price-service.ts'

type Group = { g: string; lv?: string }
type Rule = { no: number; name: string; grps: Group[]; resv_cats: string[] | null }
type Customer = { category: string; recon_category: string | null; use_status: string }
type Stock = {
  model: string
  grps?: string[]
  grade: string
  now_boxes: number
  resv_boxes: number
  pend_boxes: number
}
type Movement = { model: string; grade: string; color: string | null; in_boxes: number; out_boxes: number }
type Reservation = Pick<Movement, 'model' | 'grade' | 'color'> & {
  customer: string
  boxes: number
  parent_id: number | null
  created_at: string
}
type Part = { model: string; level: number; color: string; boxes: number }
type Scope = { category: string; levels: Record<string, number>; manual: Record<string, number> }
const key = (s: string | null) =>
  String(s ?? '')
    .replace(/\s/g, '')
    .toUpperCase()
const grade = (g: string) => (g === '2级' ? 2 : !g || g === '1级' || g === '优等品' ? 1 : 0)
const mask = (g: Group) => (g.lv ? grade(g.lv) : 3)
export function validDay(day: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  )
}

export class MissingShareRules extends Error {
  constructor() {
    super('流水账未返回库存表规则，请检查同步账号的库存查看权限和客户库存表配置')
  }
}

export function buildShare(rows: Stock[], rules: Rule[], customers: Customer[]) {
  if (!rules.length) throw new MissingShareRules()
  if (!customers.length || !rows.length) throw Error('流水账库存分配数据不完整')
  const groups = new Map<string, string[]>()
  for (const row of rows) if (row.grps?.length && !groups.has(row.model)) groups.set(row.model, row.grps)
  const fold = new Map<string, string>()
  for (const { model } of rows) {
    if (!model.endsWith('降级')) continue
    const base = model
      .slice(0, -2)
      .replace(/开票$/, '')
      .replace(/[\s-]+$/, '')
    const found = [base, base.replace(/二级$/, ''), base.replace(/-(3|叶卡)$/, '')].find(
      (x) => groups.has(x) && !/(降级|处理)$/.test(x),
    )
    if (found) fold.set(model, found)
  }
  // A B2B parent represents a category. Mixed reconciliation groups need manual review.
  const categories = new Map<string, Set<string>>()
  for (const c of customers) {
    if (!c.category || c.use_status === '停用') continue
    const set = categories.get(c.category) ?? new Set<string>()
    set.add(key(c.recon_category?.trim() || c.category))
    categories.set(c.category, set)
  }
  const sheets = rules.map((rule) => {
    if (!Array.isArray(rule.grps) || rule.grps.some((g) => !g.g || !mask(g))) throw Error('无效库存表规则')
    const cats = new Set((rule.resv_cats ?? []).map(key).filter(Boolean))
    const parents = [...categories]
      .filter(([, set]) => set.size === 1 && [...set].every((x) => cats.has(x)))
      .map(([name]) => name)
    const models = new Map<string, number>()
    for (const [model, names] of groups) {
      if (fold.has(model)) continue
      const first = rule.grps.find((g) => names.includes(g.g))
      if (first) models.set(model, mask(first))
    }
    return { rule, parents, models, cats }
  })
  const owners = new Map<string, string>()
  // Ledger records the reconciliation name on each reservation. A shared name
  // belongs only to the matching primary category, never to its export/site aliases.
  const byOwner = new Map<string, string[]>()
  for (const [category, names] of categories) {
    for (const name of names) {
      const parents = byOwner.get(name) ?? []
      parents.push(category)
      byOwner.set(name, parents)
    }
  }
  for (const [owner, parents] of byOwner) {
    const candidates = parents.length === 1 ? parents : parents.filter((category) => key(category) === owner)
    const [category] = candidates
    if (owner && candidates.length === 1 && categories.get(category)?.size === 1) owners.set(category, owner)
  }
  return { sheets, fold, groups, owners }
}
export async function readShare(source: any, rows: Stock[]) {
  const [rules, customers] = await Promise.all([
    readAll(() => source.from('stock_share_rules').select('no,name,grps,resv_cats', { count: 'exact' }).order('no')),
    readAll(() =>
      source
        .from('customers')
        .select('category,recon_category,use_status', { count: 'exact' })
        .is('deleted_at', null)
        .order('id'),
    ),
  ])
  return buildShare(rows, rules, customers)
}

export function shareGrants(share: ReturnType<typeof buildShare>) {
  return share.sheets.map(({ rule, models, parents }) => ({ ...rule, parents, models: Object.fromEntries(models) }))
}

function receiptPart(share: ReturnType<typeof buildShare>, row: Pick<Movement, 'model' | 'grade' | 'color'>) {
  const level = key(row.grade) === '3级' ? 0 : share.fold.has(row.model) ? 2 : grade(row.grade)
  return {
    model: share.fold.get(row.model) ?? row.model,
    level,
    color: level === 2 ? '' : (row.color ?? '').trim().toUpperCase(),
  }
}

export function report(
  share: ReturnType<typeof buildShare>,
  rows: Stock[],
  moves: Movement[],
  reservations: Reservation[],
  day: string,
  scope?: Scope,
  colors: { model: string; color: string; b: number }[] = [],
) {
  const start = Date.parse(day + 'T00:00:00+05:00')
  const part = (row: Movement | Reservation) => receiptPart(share, row)
  // Grade 3 is a physical receipt only. It must never enter the 1|2 access mask.
  const third = new Map<string, Part>()
  const inbound = new Map<string, Part>()
  for (const move of moves) {
    const item = part(move)
    const boxes = Number(move.in_boxes) - Number(move.out_boxes)
    if (!scope && key(move.grade) === '3级' && Math.abs(boxes) >= 0.5) {
      const color = (move.color ?? '').trim().toUpperCase()
      const id = JSON.stringify([move.model, color])
      third.set(id, { model: move.model, color, level: 3, boxes: (third.get(id)?.boxes ?? 0) + boxes })
      continue
    }
    if (!item.level || Math.abs(boxes) < 0.5) continue
    const id = JSON.stringify(item)
    inbound.set(id, { ...item, boxes: (inbound.get(id)?.boxes ?? 0) + boxes })
  }
  const reserved = reservations.map((r) => ({
    ...part(r),
    owner: key(r.customer),
    boxes: Number(r.boxes),
    fresh: !r.parent_id && Date.parse(r.created_at) >= start && Date.parse(r.created_at) < start + 86400000,
  }))
  function receipts(allowed: Map<string, number>, isOwn: (p: Part, owner: string) => boolean) {
    const totals = new Map(inbound)
    for (const r of reserved) {
      if (!r.fresh || isOwn(r, r.owner)) continue
      const id = JSON.stringify({ model: r.model, level: r.level, color: r.color })
      const item = totals.get(id)
      if (item) totals.set(id, { ...item, boxes: Math.max(0, item.boxes - r.boxes) })
    }
    return [...totals.values()]
      .filter((p) => (allowed.get(p.model) ?? 0) & p.level && p.boxes > 0)
      .sort(
        (a, b) =>
          a.model.localeCompare(b.model, 'en', { numeric: true }) ||
          a.level - b.level ||
          a.color.localeCompare(b.color, 'en', { numeric: true }),
      )
  }
  if (scope) {
    const allowed = new Map<string, number>()
    const ownSheets = share.sheets.filter((sheet) => sheet.parents.includes(scope.category))
    for (const [model, bits] of Object.entries(scope.levels)) {
      const live = ownSheets.reduce((levels, sheet) => levels | (sheet.models.get(model) ?? 0), 0)
      allowed.set(model, (live || scope.manual[model] || 0) & bits)
    }
    // Count a model once across sheets. A reservation exemption applies only
    // to grades included on the same sheet as the reconciliation category.
    return [
      {
        items: receipts(allowed, (item, owner) =>
          ownSheets.some((sheet) => sheet.cats.has(owner) && ((sheet.models.get(item.model) ?? 0) & item.level) !== 0),
        ),
      },
    ]
  }
  // StockShare 2026-12-14. A negative shade cannot consume another shade.
  const stock = new Map<string, [number, number]>()
  const shades = new Map<string, Map<string, number>>()
  for (const row of rows) {
    const model = share.fold.get(row.model) ?? row.model
    const level = key(row.grade) === '3级' ? 0 : share.fold.has(row.model) ? 2 : grade(row.grade)
    const pair = stock.get(model) ?? [0, 0]
    if (level) pair[level - 1] += Number(row.now_boxes) - Number(row.resv_boxes) - Number(row.pend_boxes)
    stock.set(model, pair)
  }
  for (const { model, color, b } of colors) {
    if (!stock.has(model) || share.fold.has(model)) continue
    const byColor = shades.get(model) ?? new Map<string, number>()
    const code = color.trim().toUpperCase()
    byColor.set(code, (byColor.get(code) ?? 0) + Number(b))
    shades.set(model, byColor)
  }
  const capped = (own: number, left: number) => Math.max(0, Math.min(own, own + left))
  const sheets = share.sheets.map(({ rule, parents, models, cats }) => {
    const byModel = new Map<string, Map<string, number>>()
    for (const r of reserved) {
      if (!cats.has(r.owner) || !r.level) continue
      const own = byModel.get(r.model) ?? new Map<string, number>()
      const code = r.level === 2 ? '2' : shades.get(r.model)?.has(r.color) ? '1:' + r.color : '1'
      own.set(code, (own.get(code) ?? 0) + r.boxes)
      byModel.set(r.model, own)
    }
    let first = 0,
      second = 0,
      held = 0,
      count = 0
    for (const [model, values] of stock) {
      const groups = rule.grps.filter((g) => share.groups.get(model)?.includes(g.g))
      if (!groups.length) continue
      const own = byModel.get(model)
      let left = values[0],
        reservedFirst = own?.get('1') ?? 0
      for (const [code, qty] of shades.get(model) ?? []) {
        left -= Math.min(0, qty)
        reservedFirst += capped(own?.get('1:' + code) ?? 0, qty)
      }
      const amounts = [
        Math.max(0, left),
        Math.max(0, values[1]),
        capped(reservedFirst, left),
        capped(own?.get('2') ?? 0, values[1]),
      ]
      const group = groups.find((g) => amounts.some((n, i) => n >= 0.5 && mask(g) & ((i % 2) + 1)))
      if (!group) continue
      const bits = mask(group)
      count++
      if (bits & 1) {
        first += amounts[0]
        held += amounts[2]
      }
      if (bits & 2) {
        second += amounts[1]
        held += amounts[3]
      }
    }
    return {
      ...rule,
      parents,
      count,
      first,
      second,
      held,
      items: receipts(models, (_, owner) => cats.has(owner)),
    }
  })
  const items = [...third.values()].filter((item) => item.boxes > 0)
  return items.length ? [...sheets, { receiptOnly: true, name: '3级', items }] : sheets
}

async function readReceipts(source: any, day: string) {
  return Promise.all([
    readAll(() =>
      source
        .from('v_stock_moves')
        .select('src,id,model,grade,color,in_boxes,out_boxes', { count: 'exact' })
        .eq('doc_date', day)
        .in('doc_type', ['产品入库', '采购入库'])
        .order('src')
        .order('id'),
    ),
    readAll(() =>
      source
        .from('stock_reservations')
        .select('model,grade,color,boxes,customer,parent_id,created_at', { count: 'exact' })
        .is('deleted_at', null)
        .is('closed_at', null)
        .order('id'),
    ),
  ])
}

export async function notifyReceipts(
  source: any,
  target: any,
  share: ReturnType<typeof buildShare>,
  fetchedAt: string,
) {
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' })
  // Include the final pre-midnight movements that arrived after the last poll.
  const days = new Set([localDate.format(Date.parse(fetchedAt)), localDate.format(Date.parse(fetchedAt) - 30 * 60_000)])
  let sent = 0
  for (const day of days) sent += await notifyDay(source, target, share, fetchedAt, day)
  return sent
}

async function notifyDay(
  source: any,
  target: any,
  share: ReturnType<typeof buildShare>,
  fetchedAt: string,
  day: string,
) {
  const [moves, reservations] = await readReceipts(source, day)
  const incoming = moves
    .filter((m) => Number(m.in_boxes) - Number(m.out_boxes) >= 0.5)
    .map((m) => {
      if (m.src == null || m.id == null) throw Error('Missing receipt identity')
      return { ...receiptPart(share, m), movement: JSON.stringify([m.src, m.id]) }
    })
  console.info(
    'Receipt stages',
    JSON.stringify({
      day,
      moves: moves.length,
      incoming: incoming.length,
      unsupportedGrade: incoming.filter((m) => !m.level).length,
    }),
  )
  if (!incoming.length) return 0
  const { data, error } = await target.rpc('receipt_scopes', { p_models: [...new Set(incoming.map((m) => m.model))] })
  if (error) throw Error(error.message)
  const batches = []
  const keyOf = (p: Omit<Part, 'boxes'>) => JSON.stringify([p.model, p.level, p.color])
  for (const [parent, scope] of Object.entries(data as Record<string, Scope | null>)) {
    if (!scope) continue
    const visible = report(share, [], moves, reservations, day, scope)[0].items
    const keys = new Set(visible.map(keyOf))
    const items = incoming.filter((m) => keys.has(keyOf(m)))
    if (items.length) batches.push({ parent, category: scope.category, items })
  }
  const result = await target.rpc('notify_receipts', { p_day: day, p_fetched_at: fetchedAt, p_batches: batches })
  if (result.error) throw Error(result.error.message)
  console.info('Receipt delivery', JSON.stringify({ day, eligibleGroups: batches.length, sent: result.data }))
  return result.data
}

export async function readShareReport(source: any, admin: any, day: string, caller: string | null) {
  const [{ data: snapshot, error }, [moves, reservations]] = await Promise.all([
    source.rpc('stock_summary', {}),
    readReceipts(source, day),
  ])
  if (error) throw Error(error.message)
  const share = await readShare(source, snapshot.rows)
  let scope: Scope | undefined
  if (caller) {
    const { data, error } = await admin.rpc('stock_share_scope', {
      p_caller: caller,
      p_models: [...new Set(moves.map((m) => share.fold.get(m.model) ?? m.model))],
    })
    if (error || !data) throw Error('客户分配不可用')
    scope = data
  }
  return { day, sheets: report(share, snapshot.rows, moves, reservations, day, scope, snapshot.colors) }
}

// Map a reservation to exactly one authorized parent even with overlapping sheets.
export function reservedColors(
  share: ReturnType<typeof buildShare>,
  rows: Pick<Reservation, 'model' | 'grade' | 'customer' | 'color' | 'boxes'>[],
) {
  if (!Array.isArray(rows)) throw Error('Missing Ledger reservations array')
  const owners = new Map([...share.owners].map(([category, owner]) => [owner, category]))
  const byModel = new Map<
    string,
    { category: string; owner: string; stock_level: number; color_code: string; boxes: number }[]
  >()
  for (const r of rows) {
    const owner = key(r.customer)
    const category = owners.get(owner)
    const level = grade(r.grade)
    if (
      !category ||
      !level ||
      !share.sheets.some(
        (s) => s.parents.includes(category) && s.cats.has(owner) && (s.models.get(r.model) ?? 0) & level,
      )
    )
      continue
    const boxes = Number(r.boxes)
    if (!Number.isSafeInteger(boxes) || boxes <= 0) throw Error('Invalid reservation boxes')
    const colors = byModel.get(r.model) ?? []
    colors.push({
      category,
      owner,
      stock_level: level,
      color_code: level === 1 && key(r.color) !== '0' ? r.color?.trim().toUpperCase() || '无色号' : '无色号',
      boxes,
    })
    byModel.set(r.model, colors)
  }
  return byModel
}

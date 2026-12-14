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
  return { sheets, fold }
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
  const level = share.fold.has(row.model) ? 2 : grade(row.grade)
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
) {
  const start = Date.parse(day + 'T00:00:00+05:00')
  const part = (row: Movement | Reservation) => receiptPart(share, row)
  const inbound = new Map<string, Part>()
  for (const move of moves) {
    const item = part(move)
    const boxes = Number(move.in_boxes) - Number(move.out_boxes)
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
  return share.sheets.map(({ rule, parents, models, cats }) => {
    const stock = new Map<string, number[]>()
    function add(model: string, level: number, boxes: number) {
      if (!((models.get(model) ?? 0) & level)) return
      const values = stock.get(model) ?? [0, 0]
      values[level - 1] += boxes
      stock.set(model, values)
    }
    for (const row of rows)
      add(
        share.fold.get(row.model) ?? row.model,
        share.fold.has(row.model) ? 2 : grade(row.grade),
        Number(row.now_boxes) - Number(row.resv_boxes) - Number(row.pend_boxes),
      )
    let held = 0
    for (const r of reserved)
      if (cats.has(r.owner) && (models.get(r.model) ?? 0) & r.level) {
        held += r.boxes
        add(r.model, r.level, r.boxes)
      }
    const active = [...stock.values()].filter((v) => v.some((n) => Math.abs(n) >= 0.5))
    return {
      ...rule,
      parents,
      count: active.length,
      first: active.reduce((s, v) => s + v[0], 0),
      second: active.reduce((s, v) => s + v[1], 0),
      held,
      items: receipts(models, (_, owner) => cats.has(owner)),
    }
  })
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
  return { day, sheets: report(share, snapshot.rows, moves, reservations, day, scope) }
}

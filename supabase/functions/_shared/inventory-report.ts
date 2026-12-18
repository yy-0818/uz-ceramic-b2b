import { readAll } from './ledger-price-service.ts'
import { readShare } from './stock-share.ts'

type Stock = {
  model: string
  grade: string
  grps?: string[]
  series?: string
  now_boxes: number
  resv_boxes: number
  pend_boxes: number
}
type Snapshot = { rows: Stock[]; colors: { model: string; color: string; b: number }[] }
type Hold = {
  model: string
  grade: string
  color: string | null
  boxes: number
  customer: string
  doc_no: string
  doc_date: string
}

function count(n: number) {
  if (n == null || !Number.isFinite(Number(n))) throw Error('Missing inventory quantity')
  return Number(n)
}
function kind(model: string) {
  return model.endsWith('降级') ? 'down' : model.endsWith('处理') ? 'clearance' : undefined
}
export function warehouseRows(snapshot: Snapshot, separate: Set<string>) {
  const models = new Set(snapshot.rows.map((r) => r.model))
  const bases = new Map<string, string>()
  for (const model of models) {
    if (!kind(model) || separate.has(model)) continue
    const base = model
      .slice(0, -2)
      .replace(/开票$/, '')
      .replace(/[\s-]+$/, '')
    const parent = [base, base.replace(/二级$/, ''), base.replace(/-(3|叶卡)$/, '')].find(
      (m) => models.has(m) && !kind(m),
    )
    if (parent) bases.set(model, parent)
  }
  function empty(model: string) {
    return {
      model,
      group: '',
      series: '',
      first: 0,
      second: 0,
      down: 0,
      clearance: 0,
      other: 0,
      physical: 0,
      held: 0,
      heldByGrade: { first: 0, second: 0, down: 0, clearance: 0, other: 0 },
      pending: 0,
      available: 0,
      shades: [] as { code: string; boxes: number }[],
    }
  }
  const rows = new Map<string, ReturnType<typeof empty>>()
  for (const r of snapshot.rows) {
    const model = bases.get(r.model) ?? r.model
    const row = rows.get(model) ?? empty(model)
    const field =
      kind(r.model) ??
      (r.grade === '2级' ? 'second' : !r.grade || ['优等品', '1级'].includes(r.grade) ? 'first' : 'other')
    if (!bases.has(r.model) || !row.group) row.group = r.grps?.join('、') || row.group
    if (!bases.has(r.model) || !row.series) row.series = r.series?.split(/[;；、,，]/)[0] || row.series
    const physical = count(r.now_boxes),
      held = count(r.resv_boxes),
      pending = count(r.pend_boxes)
    row.physical += physical
    row.held += held
    row.heldByGrade[field] += held
    row.pending += pending
    row.available += physical - held - pending
    row[field] += physical - held - pending
    rows.set(model, row)
  }
  for (const r of snapshot.colors) {
    if (!kind(r.model) && r.color && Number(r.b)) rows.get(r.model)?.shades.push({ code: r.color, boxes: count(r.b) })
  }
  return [...rows.values()]
}

export async function warehouseInventory(source: any) {
  const [snapshot, same] = await Promise.all([
    source.rpc('stock_summary', {}),
    readAll(() => source.from('stock_same').select('model', { count: 'exact' }).order('id')),
  ])
  if (snapshot.error || !snapshot.data?.rows?.length || !Array.isArray(snapshot.data.colors))
    throw Error('Invalid stock summary')
  return warehouseRows(snapshot.data, new Set(same.map((r) => r.model)))
}

export function ownReservations(
  rows: Hold[],
  share: Awaited<ReturnType<typeof readShare>>,
  scope: { category: string; levels: Record<string, number> },
) {
  const owner = share.owners.get(scope.category)
  if (!owner) return []
  const sheets = share.sheets.filter((s) => s.parents.includes(scope.category) && s.cats.has(owner))
  return rows.flatMap((r) => {
    if (r.customer?.replace(/\s/g, '').toUpperCase() !== owner) return []
    const model = share.fold.get(r.model) ?? r.model
    const level = r.grade === '2级' ? 2 : !r.grade || ['1级', '优等品'].includes(r.grade) ? 1 : 0
    if (!level) return []
    const bit = share.fold.has(r.model) ? 2 : level
    if (!((scope.levels[model] ?? 0) & bit) || !sheets.some((s) => ((s.models.get(model) ?? 0) & bit) !== 0)) return []
    return [
      {
        model,
        no: r.doc_no,
        grade: bit + '级',
        color: bit === 1 ? r.color : '',
        boxes: count(r.boxes),
        date: r.doc_date,
      },
    ]
  })
}

export async function inventoryReservations(source: any, admin: any, caller: string | null) {
  const rows: Hold[] = await readAll(() =>
    source
      .from('stock_reservations')
      .select('model,grade,color,boxes,customer,doc_no,doc_date', { count: 'exact' })
      .is('deleted_at', null)
      .is('closed_at', null)
      .order('doc_date', { ascending: false })
      .order('id'),
  )
  if (caller === null)
    return rows.map((r) => ({
      model: r.model,
      grade: r.grade,
      color: r.color,
      boxes: count(r.boxes),
      customer: r.customer,
      no: r.doc_no,
      date: r.doc_date,
    }))
  if (!caller) throw Error('Missing inventory user')
  const { data, error } = await source.rpc('stock_summary', {})
  if (error || !data?.rows?.length) throw Error('Invalid stock summary')
  const share = await readShare(source, data.rows)
  const scope = await admin.rpc('stock_share_scope', {
    p_caller: caller,
    p_models: [...new Set(rows.map((r) => share.fold.get(r.model) ?? r.model))],
  })
  if (scope.error || !scope.data?.category || !scope.data.levels) throw Error('Missing stock access')
  return ownReservations(rows, share, scope.data)
}

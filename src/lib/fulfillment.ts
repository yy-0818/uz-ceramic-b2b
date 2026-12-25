import { useI18n } from './i18n'
import type { Fulfillment } from '../../supabase/functions/uzi-erp-customers/fulfillment'
export type { Fulfillment }
const words = {
  compared: ['原订购 → 实际履约', 'Ordered → fulfilled', 'Заказано → отгружено', 'Buyurtma → yetkazildi'],
  changed: ['履约变更', 'Fulfillment changes', 'Изменения поставки', 'Yetkazishdagi oʻzgarishlar'],
  owner: ['客户调整', 'Customer changed', 'Клиент изменён', 'Mijoz oʻzgardi'],
  lines: ['商品调整', 'Items changed', 'Товары изменены', 'Mahsulotlar oʻzgardi'],
  prices: ['美元单价调整', 'USD unit price changed', 'Изменена цена в USD', 'USD narxi oʻzgardi'],
  returned: ['退货调整', 'Returns changed', 'Изменения возвратов', 'Qaytarish oʻzgardi'],
  invoice: ['发票更新', 'Invoices updated', 'Счета-фактуры обновлены', 'Hisob-faktura yangilandi'],
  hidden: [
    '履约待核 · 已隐藏相关明细',
    'Unverified · Details hidden',
    'Требует сверки · Детали скрыты',
    'Tekshirilmagan · Tafsilotlar yashirildi',
  ],
  title: ['最新履约', 'Latest fulfillment', 'Исполнение заказа', 'Oxirgi ijro'],
  ordered: ['原始订购明细', 'Original order lines', 'Изначальный заказ', 'Dastlabki buyurtma'],
  original: [
    '原始订单与审批记录保留',
    'Original order and approvals retained',
    'Заказ и согласования сохранены',
    'Asl buyurtma va tasdiqlar saqlangan',
  ],
  legacy: [
    '沿用原单据 · 调账版本待核',
    'Source document · revision unverified',
    'Исходный документ · версия не сверена',
    'Asl hujjat · versiya tekshirilmagan',
  ],
  notApplicable: ['不适用', 'Not applicable', 'Не применимо', 'Tatbiq etilmaydi'],
  unknown: ['待核', 'Unverified', 'Требует сверки', 'Tekshirilmagan'],
  retry: ['刷新履约', 'Refresh fulfillment', 'Обновить исполнение', 'Ijroni yangilash'],
  old: ['历史票', 'Previous', 'Архив', 'Avvalgi'],
  reissued: ['已重开', 'Reissued', 'Перевыставлен', 'Qayta chiqarildi'],
  rejected: ['已拒签', 'Rejected', 'Отклонён', 'Rad etildi'],
  void: ['已作废', 'Voided', 'Аннулирован', 'Bekor qilindi'],
  signed: ['已签署', 'Signed', 'Подписан', 'Imzolandi'],
  signing: ['等待签署', 'Awaiting signature', 'Ожидает подписи', 'Imzo kutilmoqda'],
  invoicing: ['开票中', 'Invoicing', 'Оформляется', 'Tayyorlanmoqda'],
  returns: ['关联退货', 'Linked returns', 'Возвраты', 'Qaytarishlar'],
  current: ['当前票', 'Current', 'Действующий', 'Amaldagi'],
  actual: ['实际商品', 'Actual items', 'Товары по факту', 'Haqiqiy tovarlar'],
}
export function useFulfillmentWords() {
  const { locale } = useI18n()
  return (key: keyof typeof words) => words[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]
}
export function currentInvoice(f: Fulfillment) {
  const active = f.invoices.filter((i) => i.current)
  if (!active.length) {
    if (f.invoices.length && f.invoices.every((i) => i.state === 'rejected')) return 'rejected'
    if (f.invoices.length && f.invoices.every((i) => i.state === 'void')) return 'void'
    return 'unknown'
  }
  if (active.some((i) => i.state === 'rejected')) return 'rejected'
  if (active.some((i) => i.state === 'signing')) return 'signing'
  return active.every((i) => i.state === active[0]?.state) ? active[0]!.state : 'unknown'
}

// Compare business values only. Ledger regenerates row IDs on edits.
export function compareSnapshots(a: Fulfillment, b: Fulfillment) {
  const changed: ('owner' | 'lines' | 'prices' | 'returned' | 'invoice')[] = []
  const canonical = (rows: unknown[][]) => JSON.stringify(rows.map((row) => JSON.stringify(row)).sort())
  const key = (l: Fulfillment['lines'][number]) => [l.model, l.grade, l.color]
  const quantities = (f: Fulfillment) => canonical(f.lines.map((l) => [...key(l), l.boxes]))
  const returns = (f: Fulfillment) => canonical(f.returns.map((r) => [r.doc, r.model, r.grade, r.color, r.boxes]))
  const invoices = (f: Fulfillment) =>
    canonical(f.invoices.map((i) => [i.id, i.number, i.current, i.state, i.replacement]))
  if (a.customer !== b.customer || a.name !== b.name) changed.push('owner')
  if (a.doc !== b.doc || quantities(a) !== quantities(b)) changed.push('lines')
  const deltas = new Map<string, { name: string; before: number; after: number }>()
  for (const [side, f] of [
    ['before', a],
    ['after', b],
  ] as const) {
    for (const l of f.lines) {
      const k = JSON.stringify(key(l))
      const row = deltas.get(k) ?? { name: key(l).filter(Boolean).join(' · '), before: 0, after: 0 }
      row[side] += l.boxes
      deltas.set(k, row)
    }
  }
  function visiblePrices(f: Fulfillment) {
    const result = new Map<string, number[]>()
    for (const l of f.lines) {
      const k = JSON.stringify(key(l))
      const values = result.get(k) ?? []
      values.push(l.price != null && l.currency === 'USD' ? l.price : NaN)
      result.set(k, values)
    }
    return result
  }
  const current = visiblePrices(b)
  for (const [k, prev] of visiblePrices(a)) {
    const next = current.get(k)
    if (
      next &&
      prev.length === next.length &&
      prev.every(Number.isFinite) &&
      next.every(Number.isFinite) &&
      prev.sort().join() !== next.sort().join()
    ) {
      changed.push('prices')
      break
    }
  }
  if (returns(a) !== returns(b)) changed.push('returned')
  if (invoices(a) !== invoices(b)) changed.push('invoice')
  return { changed, deltas: [...deltas.values()].filter((d) => d.before !== d.after) }
}

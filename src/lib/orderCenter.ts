import type { OrderRow } from '@/composables/useOrders'
import { historyStatus, salesDocument } from './orderProgress'
import { gradeLabel } from './shadeLabel'
import { useI18n } from './i18n'
const { locale } = useI18n()
const copy = {
  stage: ['订单进度', 'Order progress', 'Ход заказа', 'Buyurtma jarayoni'],
  recorded: ['已确认', 'Confirmed', 'Подтверждено', 'Tasdiqlangan'],
  unconfirmed: ['尚未确认', 'Not yet confirmed', 'Пока не подтверждено', 'Hali tasdiqlanmagan'],
  consult: ['咨询此订单', 'Ask about this order', 'Обсудить заказ', 'Buyurtma haqida so‘rash'],
  model: ['咨询此型号', 'Ask about this model', 'Узнать о модели', 'Model haqida so‘rash'],
  stockQuestion: [
    '请帮我查一下 {model} 的可用库存。',
    'How much stock is available for {model}?',
    'Сколько плитки {model} есть в наличии?',
    'Omborda {model} modelidan qancha bor?',
  ],
  savedHint: [
    '收藏常用型号，方便下次选购。',
    'Save models here for your next purchase.',
    'Добавьте модели в избранное для следующей покупки.',
    'Keyingi xarid uchun modellarni saqlang.',
  ],
  browse: ['浏览商品', 'Browse products', 'В каталог', 'Katalogga o‘tish'],
  batch: ['逐单审批', 'Review in sequence', 'Проверить по очереди', 'Navbat bilan tasdiqlash'],
  queue: ['处理队列', 'Work queue', 'Очередь задач', 'Vazifalar'],
  review: ['待主账号审批', 'Awaiting approval', 'На согласовании', 'Tasdiq kutilmoqda'],
  follow: ['待跟进', 'Follow up', 'В работе', 'Nazorat'],
  ship: ['待发货', 'Awaiting shipment', 'К отгрузке', 'Jo‘natish kutilmoqda'],
  signed: ['Didox 已签署', 'Didox signed', 'Didox подписан', 'Didox imzolangan'],
  closed: ['已终止', 'Closed', 'Закрыто', 'Yopilgan'],
  filters: ['筛选与显示', 'Filters & view', 'Фильтры и вид', 'Filtr va ko‘rinish'],
  from: ['下单起始日', 'Ordered from', 'Заказы с', 'Buyurtma sanasidan'],
  to: ['截止日', 'Through', 'По', 'Gacha'],
  search: [
    '订单、单据、客户、税号、型号、车牌',
    'Order, document, customer, tax ID, model, plate',
    'Заказ, документ, клиент, ИНН, модель, авто',
    'Buyurtma, hujjat, mijoz, STIR, model, avtomobil',
  ],
  scope: [
    '按全部可见订单筛选，日期按塔什干时间',
    'All visible orders · Tashkent dates',
    'Все доступные заказы · даты по Ташкенту',
    'Barcha ko‘rinadigan buyurtmalar · Toshkent vaqti',
  ],
  reset: ['重置', 'Reset', 'Сбросить', 'Tiklash'],
  export: ['导出全部结果', 'Export all matches', 'Выгрузить всю выборку', 'Barcha natijalarni yuklash'],
  loaded: ['仅导出已加载', 'Export loaded only', 'Только загруженные', 'Faqat yuklanganlar'],
  more: ['加载更多订单', 'Load more orders', 'Ещё заказы', 'Yana buyurtmalar'],
  failed: [
    '订单读取失败，请刷新重试',
    'Could not read orders. Refresh and retry.',
    'Ошибка загрузки. Обновите заказы.',
    'Buyurtmalarni yangilang va qayta urining.',
  ],
  changed: [
    '结果已变化或读取中断，未导出。请刷新重试。',
    'Results changed or unavailable. Nothing exported. Refresh and retry.',
    'Данные изменились или недоступны. Экспорт отменён. Обновите список.',
    'Ma’lumot o‘zgardi yoki mavjud emas. Eksport bekor qilindi. Yangilang.',
  ],
  dates: [
    '截止日不能早于起始日',
    'End date must not precede start date',
    'Проверьте порядок дат',
    'Sana oralig‘ini tekshiring',
  ],
  manifest: [
    '备货单 · 订购数量',
    'Picking list · ordered quantities',
    'Лист сборки · заказано',
    'Yig‘ish ro‘yxati · buyurtma miqdori',
  ],
  print: ['打印无价单', 'Print without prices', 'Печать без цен', 'Narxsiz chop etish'],
  finance: ['前往财务核对', 'Check statements', 'Перейти к сверке', 'Hisobni solishtirish'],
  notice: [
    '签署状态不代表款项已结清，请按正式单据核对。',
    'Signature does not confirm payment. Check the sales document.',
    'Подпись не подтверждает оплату. Сверьте документ продажи.',
    'Imzo to‘lovni tasdiqlamaydi. Sotuv hujjatini tekshiring.',
  ],
  overview: ['进度', 'Progress', 'Ход заказа', 'Jarayon'],
  lines: ['商品明细', 'Items', 'Позиции', 'Mahsulotlar'],
  timeline: ['时间线', 'Timeline', 'Хронология', 'Voqealar'],
  revision: ['版本', 'Revision', 'Версия', 'Versiya'],
  received: [
    '流水账已接收，等待开单回执',
    'Received by Ledger, awaiting sales document',
    'Получено Ledger, ожидается документ продажи',
    'Ledger qabul qildi, sotuv hujjati kutilmoqda',
  ],
  delta: ['回执与订单箱数差额', 'Receipt minus ordered boxes', 'Разница коробок с заказом', 'Qutilar sonidagi farq'],
  retry: [
    '请先刷新核对回执，避免重复下单',
    'Refresh to verify the receipt before resubmitting',
    'Проверьте ответ перед повторной отправкой',
    'Qayta yuborishdan oldin javobni tekshiring',
  ],
  check: ['核对下单信息', 'Check order', 'Проверка заказа', 'Buyurtmani tekshiring'],
} as const
export function oc(key: keyof typeof copy) {
  return copy[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]
}
export function lane(o: OrderRow) {
  const p = o.ledger_progress
  if (
    historyStatus(o) === 'cancelled' ||
    ['rejected', 'cancelled'].includes(o.parent_review ?? '') ||
    ['rejected', 'cancelled'].includes(p?.review ?? '')
  )
    return 'closed'
  if (o.parent_review === 'pending' || p?.review === 'pending') return 'review'
  if (o.shipped_at || p?.shipped_at || o.status === 'shipped' || p?.status === 'shipped') return 'done'
  if (salesDocument(o) || (!p && o.status === 'accounted')) return 'ship'
  return 'follow'
}
export function orderDay(date: string) {
  const d = new Date(date)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}
export function csvCell(value: unknown) {
  const s = String(value ?? '')
  return '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
}
export function boxDifferences(
  order: OrderRow,
  actual: { model: string; grade: string; color?: string | null; boxes: number }[],
) {
  const totals = new Map<string, { model: string; grade: string; color: string; delta: number }>()
  function add(model: string, grade: string, shade: string | null | undefined, boxes: number) {
    const color = shade || '无色号'
    const key = JSON.stringify([model, gradeLabel(grade), color])
    const row = totals.get(key) ?? { model, grade, color, delta: 0 }
    row.delta += boxes
    totals.set(key, row)
  }
  for (const i of order.items ?? []) add(i.product?.model || '—', i.stock_level + '级', i.color_code, -Number(i.boxes))
  for (const i of actual) add(i.model, i.grade, i.color, Number(i.boxes))
  return [...totals.values()].filter((r) => r.delta !== 0)
}

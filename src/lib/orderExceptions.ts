import { useI18n } from './i18n'

export const reasons = ['rejected', 'void', 'failed', 'conflict', 'price', 'shipping', 'receipt', 'processing'] as const
export type ExceptionReason = (typeof reasons)[number]
export type ExceptionScope = 'all' | 'mine' | 'open'
export type ExceptionRow = {
  id: string
  order_no: string
  customer: string | null
  reason: ExceptionReason
  issue: string
  hours: number | null
  owner_id: string | null
  owner_name: string | null
  version: number
  history: { id: number; actor: string | null; assignee: string | null; assigned_at: string }[]
}
export type ExceptionList = {
  count: number
  mine: number
  open: number
  total: number
  manager: boolean
  rows: ExceptionRow[]
  staff: { id: string; name: string }[]
}

const words = {
  title: ['异常待办', 'Order exceptions', 'Проблемные заказы', 'Muammoli buyurtmalar'],
  assigned: ['你有新的订单待办', 'Order assigned to you', 'Вам назначен заказ', 'Sizga buyurtma biriktirildi'],
  note: [
    '根据最近收到的订单和发票状态提醒，超过 24 小时未推进的订单也会列出。问题解决后自动移出。',
    'Based on the latest order and invoice updates received. Includes orders waiting 24 hours or more. Resolved issues disappear automatically.',
    'По последним полученным данным о заказах и счетах. Включены заказы без движения от 24 часов. Решённые вопросы исчезнут автоматически.',
    'Oxirgi olingan buyurtma va hisob-faktura holatlari. 24 soatdan ortiq kutilgan buyurtmalar ham kiradi. Hal etilganlar avtomatik chiqadi.',
  ],
  open: ['待领取', 'Unassigned', 'Без исполнителя', 'Biriktirilmagan'],
  mine: ['我负责的', 'Mine', 'Мои', 'Mening vazifalarim'],
  all: ['全部', 'All', 'Все', 'Barchasi'],
  reason: ['全部原因', 'All reasons', 'Все причины', 'Barcha sabablar'],
  rejected: ['发票拒签', 'Invoice rejected', 'Счёт отклонён', 'Hisob-faktura rad etildi'],
  void: ['发票已作废', 'Invoice voided', 'Счёт аннулирован', 'Hisob-faktura bekor qilindi'],
  failed: ['订单推送失败', 'Order sync failed', 'Заказ не передан', 'Buyurtma yuborilmadi'],
  conflict: ['订单变更待核对', 'Check order changes', 'Сверить изменения', 'O‘zgarishlarni tekshiring'],
  price: ['待补价', 'Price missing', 'Нет цены', 'Narx kiritilmagan'],
  shipping: ['发货超时', 'Shipment overdue', 'Отгрузка задержана', 'Jo‘natish kechikdi'],
  receipt: ['等待开单回执超时', 'Sales receipt overdue', 'Нет подтверждения продажи', 'Sotuv tasdig‘i kechikdi'],
  processing: ['处理超时', 'Processing overdue', 'Заказ задержан', 'Jarayon kechikdi'],
  claim: ['领取', 'Claim', 'Взять', 'Qabul qilish'],
  owner: ['负责人', 'Owner', 'Исполнитель', 'Mas’ul'],
  transfer: ['转交', 'Transfer', 'Передать', 'Topshirish'],
  allocate: ['指派', 'Assign', 'Назначить', 'Biriktirish'],
  recent: ['最近分工记录', 'Recent assignments', 'Последние назначения', 'Oxirgi topshiriqlar'],
  changed: [
    '订单或负责人已变更，请核对后重试。',
    'Order or assignee changed. Review and retry.',
    'Заказ или исполнитель изменился. Проверьте ещё раз.',
    'Buyurtma yoki mas’ul o‘zgardi. Tekshirib, qayta urining.',
  ],
  done: ['已更新负责人', 'Assignment saved', 'Исполнитель обновлён', 'Mas’ul yangilandi'],
  error: ['暂时无法读取异常待办', 'Cannot load exceptions', 'Не удалось загрузить список', 'Ro‘yxatni yuklab bo‘lmadi'],
  elapsed: ['已等候 {n} 小时', 'Waiting {n} h', 'Ожидание {n} ч', '{n} soat kutildi'],
  reported: [
    '回执更新于 {n} 小时前',
    'Invoice updated {n} h ago',
    'Счёт обновлён {n} ч назад',
    'Hisob {n} soat oldin yangilandi',
  ],
} as const
export function useExceptionWords() {
  const { locale } = useI18n()
  return (key: keyof typeof words) => words[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]!
}

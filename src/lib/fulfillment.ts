import { useI18n } from './i18n'
import type { Fulfillment } from '../../supabase/functions/uzi-erp-customers/fulfillment'
export type { Fulfillment }
const words = {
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
  return active.length && active.every((i) => i.state === active[0]?.state) ? active[0]!.state : 'unknown'
}

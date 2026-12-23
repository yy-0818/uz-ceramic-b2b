import { shadeLabel } from '@/lib/shadeLabel'
import { confirmAction } from '@/composables/useFeedback'
import type { OrderRow } from '@/composables/useOrders'
import { useI18n } from './i18n'

export function reviewShipping(order: OrderRow) {
  const { t } = useI18n()
  const lines = order.items ?? []
  if (!lines.length) throw Error(t('warehouse.shipFail'))
  const summary = lines.map((i) =>
    [
      i.product?.model || i.product_id,
      t('share.grade') + ' ' + i.stock_level,
      t('share.color') + ' ' + shadeLabel(i.color_code, t),
      i.boxes + ' ' + t('share.boxes'),
    ].join(' · '),
  )
  return confirmAction({
    title: t('warehouse.review') + ' · ' + order.order_no,
    description: [order.account?.account_name, order.sub_account?.account_name, ...summary].filter(Boolean).join('\n'),
    confirmText: t('warehouse.shipBtn'),
  })
}

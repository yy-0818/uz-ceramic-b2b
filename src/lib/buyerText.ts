import { useI18n } from './i18n'

const labels = {
  shortage: [
    '需求已保留。请调整缺货行或移除该规格后再下单。',
    'Requested quantities are saved. Adjust or remove short items before checkout.',
    'Количество сохранено. Измените или удалите позиции с нехваткой товара перед оформлением.',
    'So‘ralgan miqdor saqlandi. Buyurtmadan oldin yetishmayotgan qatorlarni tuzating yoki olib tashlang.',
  ],
  keep: ['保留需求并返回', 'Keep quantities and go back', 'Сохранить и вернуться', 'Saqlash va qaytish'],
  cancelled: [
    '已取消本次提交，购物车已保留。',
    'Submission cancelled. Your cart was kept.',
    'Отправка отменена. Корзина сохранена.',
    'Yuborish bekor qilindi. Savat saqlandi.',
  ],
} as const

const { locale } = useI18n()
export function buyerText(key: keyof typeof labels) {
  return labels[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]
}

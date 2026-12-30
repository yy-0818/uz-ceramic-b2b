import { useI18n } from './i18n'

const labels = {
  fits: ['单色号可配齐', 'One shade covers demand', 'Хватит одного тона', 'Bir ton yetarli'],
  mix: [
    '已选多个色号，铺贴时可能有色差。',
    'Different shades may vary in tone.',
    'При укладке разных тонов возможны отличия в цвете.',
    'Turli tonlar yotqizilganda rang farqi sezilishi mumkin.',
  ],
  choose: ['选择账号后核价', 'Choose account for pricing', 'Выберите счёт для расчёта', 'Narx uchun hisobni tanlang'],
  plate: ['填写车牌号', 'Enter plate number', 'Укажите госномер', 'Avtoraqamni kiriting'],
  more: ['增加一箱', 'Add one box', 'Добавить коробку', 'Bir quti qo‘shish'],
  less: ['减少一箱', 'Remove one box', 'Убрать коробку', 'Bir quti kamaytirish'],
  shortage: [
    '需求已保留。请调整缺货行或移除该规格后再下单。',
    'Requested quantities are saved. Adjust or remove short items before checkout.',
    'Количество сохранено. Измените или удалите позиции с нехваткой товара перед оформлением.',
    'So‘ralgan miqdor saqlandi. Buyurtmadan oldin yetishmayotgan qatorlarni tuzating yoki olib tashlang.',
  ],
  keep: ['保留需求并返回', 'Keep quantities and go back', 'Сохранить и вернуться', 'Saqlash va qaytish'],
  fill: ['填入建议箱数', 'Use suggested quantities', 'Заполнить по расчёту', 'Tavsiya etilgan miqdorni kiritish'],
  checkout: ['加入并结算', 'Add and check out', 'Добавить и оформить', 'Qo‘shish va rasmiylashtirish'],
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

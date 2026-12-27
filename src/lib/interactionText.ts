import { useI18n } from './i18n'

const messages = {
  undo: ['撤销本次', 'Undo', 'Отменить', 'Bekor qilish'],
  undone: ['已撤销本次加购', 'Last addition undone', 'Последнее добавление отменено', 'Oxirgi qo‘shish bekor qilindi'],
  invalid: [
    '请输入正整数箱数',
    'Enter a whole number of boxes above zero',
    'Введите целое число коробок больше нуля',
    'Musbat butun quti sonini kiriting',
  ],
  added: ['本次新增', 'Just added', 'Добавлено', 'Qo‘shildi'],
  stale: [
    '购物车已更新，请重新核对',
    'Cart changed. Please review it.',
    'Корзина изменилась. Проверьте её.',
    'Savat o‘zgardi. Tekshiring.',
  ],
  created: ['订单已创建', 'Order created', 'Заказ создан', 'Buyurtma yaratildi'],
  verify: ['核对订单中…', 'Checking order…', 'Проверяем заказ…', 'Buyurtma tekshirilmoqda…'],
  files: ['正在上传附件…', 'Uploading attachments…', 'Загрузка файлов…', 'Fayllar yuklanmoqda…'],
  recent: ['最近查看', 'Recently viewed', 'Вы смотрели', 'Yaqinda ko‘rilgan'],
  searches: ['最近搜索', 'Recent searches', 'Недавние запросы', 'Oxirgi qidiruvlar'],
  compare: ['对比型号', 'Compare tiles', 'Сравнить модели', 'Modellarni taqqoslash'],
  divider: ['拖动对比线', 'Comparison slider', 'Разделитель сравнения', 'Taqqoslash chizig‘i'],
  compareHint: [
    '选择另一款瓷砖，拖动中线对比',
    'Choose a tile and drag the divider',
    'Выберите модель и сдвиньте разделитель',
    'Modelni tanlang va chiziqni suring',
  ],
  restore: ['显示工具', 'Show tools', 'Показать инструменты', 'Vositalarni ko‘rsatish'],
} as const
const { locale } = useI18n()
export function interactionText(key: keyof typeof messages) {
  return messages[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]
}

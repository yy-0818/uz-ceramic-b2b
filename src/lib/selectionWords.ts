import { useI18n } from './i18n'
const words = {
  share: ['分享选品', 'Share selection', 'Поделиться', 'Ulashish'],
  quick: ['常购与补货', 'Buy again', 'Повторить покупку', 'Qayta xarid'],
  recent: [
    '基于已加载订单中的发货记录',
    'Based on shipments in loaded orders',
    'По отгрузкам в загруженных заказах',
    'Yuklangan buyurtmalardagi jo‘natmalar asosida',
  ],
  pin: ['置顶', 'Pin', 'Закрепить', 'Mahkamlash'],
  unpin: ['取消置顶', 'Unpin', 'Открепить', 'Ajratish'],
  last: ['上次订购', 'Last order', 'Последний заказ', 'Oxirgi buyurtma'],
  check: ['核对原色号', 'Check original shade', 'Проверить тон', 'Avvalgi tusni tekshirish'],
  short: [
    '原色号不足，请核对',
    'Original shade short • check stock',
    'Исходного тона недостаточно',
    'Avvalgi tus yetarli emas',
  ],
  unknown: ['请重新核对色号', 'Recheck shade', 'Уточните тон', 'Tusni tekshiring'],
  board: ['选品册', 'Shortlist', 'Подборка', 'Tanlov'],
  layout: ['铺贴预览', 'Layout preview', 'Раскладка', 'Terish ko‘rinishi'],
  grid: ['对缝', 'Straight', 'Прямая', 'Tekis'],
  offset: ['错缝', 'Staggered', 'Со сдвигом', 'Siljitib'],
  added: ['已加入选品册', 'Added to shortlist', 'В подборке', 'Tanlovga qo‘shildi'],
  forecast: ['预计补货', 'Estimated reorder', 'Ожидаемый заказ', 'Taxminiy buyurtma'],
  add: ['加入选品册', 'Add to shortlist', 'В подборку', 'Tanlovga qo‘shish'],
  remove: ['移除', 'Remove', 'Убрать', 'Olib tashlash'],
  save: ['保存图片', 'Save image', 'Сохранить фото', 'Rasmni saqlash'],
  copy: ['复制清单', 'Copy list', 'Копировать список', 'Ro‘yxatni nusxalash'],
  copied: ['已复制', 'Copied', 'Скопировано', 'Nusxalandi'],
  notice: [
    '仅供参考，以实物为准',
    'Illustration only • check actual samples',
    'Сверяйте с образцом',
    'Haqiqiy namuna bilan solishtiring',
  ],
  privacy: [
    '本次展厅内保留，分享不含价格和库存。',
    'Session only. Prices and stock are excluded.',
    'До выхода из зала. Без цен и остатков.',
    'Faqat shu seansda. Narx va zaxirasiz.',
  ],
  fallback: [
    '图片不可用，可复制型号清单',
    'Image unavailable. Copy the model list instead.',
    'Фото недоступно. Скопируйте список.',
    'Rasm yo‘q. Ro‘yxatni nusxalang.',
  ],
}
export function useSelectionWords() {
  const { locale } = useI18n()
  return (key: keyof typeof words) => words[key][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]
}

import { useI18n } from './i18n'
const words = {
  title: ['历史采购', 'Past purchases', 'История закупок', 'Xaridlar tarixi'],
  sale: ['历史出库', 'Past dispatches', 'Отгрузки', 'Jo‘natmalar'],
  returns: ['退货', 'Returns', 'Возвраты', 'Qaytarish'],
  again: ['再购到新草稿', 'Reorder in new draft', 'Повторить в черновике', 'Yangi qoralamaga olish'],
  invalid: [
    '型号、等级、色号或箱数不完整，请手动选品',
    'Check model, grade, shade and boxes manually',
    'Проверьте модель, сорт, тон и количество',
    'Model, nav, rang va quti sonini tekshiring',
  ],
  note: [
    '仅统计已加载单据。出库不含已关联平台的销售，退货单列。',
    'Loaded documents only. Excludes linked sales. Returns shown separately.',
    'Только загруженные документы. Без связанных продаж. Возвраты отдельно.',
    'Faqat yuklangan hujjatlar. Bog‘langan savdolar kirmaydi. Qaytarish alohida.',
  ],
  draft: [
    '只生成草稿，按当前库存及价格重新核对',
    'Draft only. Check current stock and prices.',
    'Только черновик. Проверьте остатки и цены.',
    'Faqat qoralama. Qoldiq va narxni tekshiring.',
  ],
  source: ['来源单号参考', 'Source reference', 'Исходный документ', 'Manba hujjati'],
  platform: ['平台订单', 'Platform orders', 'Заказы платформы', 'Platforma buyurtmalari'],
  more: ['加载更多历史单据', 'Load older documents', 'Загрузить ещё', 'Yana yuklash'],
}
export function useArchiveWords() {
  const { locale } = useI18n()
  return (k: keyof typeof words) => words[k][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]!
}

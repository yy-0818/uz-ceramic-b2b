import { useI18n } from '@/lib/i18n'
import { tileSpecification } from '@/lib/tileSpecification'
import type { ProductWithColors as Product } from '@/composables/useProducts'
const words = {
  minimum: '最低价|Min price|Мин. цена|Min. narx',
  maximum: '最高价|Max price|Макс. цена|Maks. narx',
  finish: '工艺|Finish|Фактура|Sirt',
  hub: '选品中心|Product finder|Подбор плитки|Mahsulot tanlash',
  all: '全部|All|Все|Barchasi',
  items: '款|models|моделей|model',
  find: '按需求找货|Find by area|По площади|Maydon bo‘yicha',
  loss: '损耗 %|Waste %|Запас %|Zaxira %',
  area: '铺贴面积 ㎡|Area ㎡|Площадь ㎡|Maydon ㎡',
  same: '同一色号|Single shade|Один тон|Bir xil tus',
  go: '查找|Find|Найти|Qidirish',
  reset: '清空条件|Clear|Сбросить|Tozalash',
  fav: '我的收藏|Favorites|Избранное|Saralangan',
  recent: '最近浏览|Recently viewed|Недавние|Yaqinda ko‘rilgan',
  display: '展示模式|Show tiles|Витрина|Namoyish',
  exit: '退出展示|Exit|Закрыть|Chiqish',
  group: '收藏分组|Collection|Подборка|To‘plam',
  save: '保存|Save|Сохранить|Saqlash',
  saved: '已保存|Saved|Сохранено|Saqlandi',
  need: '需要|Need|Нужно|Kerak',
  max: '最大单色号|Largest shade|Макс. один тон|Maks. bitta tus',
  available: '目录库存|Catalog stock|Остаток каталога|Katalog qoldig‘i',
  notice:
    '库存仅供选品，加入购物车前请核对色号与可添加数量。|Check shade and remaining quantity before adding.|Проверьте тон и доступное количество перед заказом.|Buyurtmadan oldin tus va qoldiqni tekshiring.',
  fail: '数据未更新，请重试|Refresh failed. Try again.|Повторите обновление|Qayta urinib ko‘ring',
  empty: '没有符合条件的商品|No matches|Ничего не найдено|Topilmadi',
  photos: '仅看有图|With photos|С фото|Rasmli',
  previousModel: '上一款|Previous model|Предыдущая модель|Oldingi model',
  nextModel: '下一款|Next model|Следующая модель|Keyingi model',
  stock: '仅有货|In stock|В наличии|Mavjud',
  rules: '数量提醒|Stock alerts|Уведомления об остатке|Miqdor xabari',
  repeat: '重新达标时提醒|Repeat on restock|Повторять при пополнении|Qayta xabar berish',
  shade: '指定色号（可选）|Shade (optional)|Тон (необязательно)|Tus (ixtiyoriy)',
  threshold: '至少箱数|Min boxes|Мин. коробок|Kamida quti',
  quality: '资料待完善|Incomplete|Неполные данные|To‘liq emas',
  columns: '显示列|Columns|Столбцы|Ustunlar',
  history: '入库记录|Receipts|Приход|Kirim',
  match: '匹配商品|Matching tiles|Товары|Mahsulotlar',
  mode: '切换视图|Change view|Вид|Ko‘rinish',
  table: '表格|Table|Таблица|Jadval',
  savedFilter: '常用条件|Saved filter|Мой фильтр|Saqlangan filtr',
  local: '本设备|This device|Это устройство|Shu qurilma',
  check: '查询明细|Check stock|Проверить|Tekshirish',
  invalid: '请检查面积、损耗和箱数|Check area, waste and boxes|Проверьте значения|Qiymatlarni tekshiring',
  unknown: '缺少换算资料|Missing conversion|Нет коэффициента|Koeffitsient yo‘q',
  total: '合计|Total|Всего|Jami',
  plan: '用量清单|Material list|Расчёт|Hisob',
  refresh: '刷新|Refresh|Обновить|Yangilash',
}
export function useWords() {
  const { locale } = useI18n()
  return (k: keyof typeof words) =>
    words[k].split('|')[['zh', 'en', 'ru', 'uz'].indexOf(locale.value)] || words[k].split('|')[1]
}
export const codeOf = (category: string) =>
  (category || '')
    .split(/[、;；,，]/)
    .map((s) => s.trim())
    .find(Boolean) || ''
export const cover = (p: Product) => p.image_url?.trim() || p.image_urls?.find((url) => url?.trim())?.trim() || null
export function sizeOf(p: Product) {
  const s = tileSpecification(p.category || '', p.model, p.conversion_rate)
  return s ? s.width + '×' + s.height : ''
}
export function fits(p: Product, input: string) {
  const q = input.trim().toLowerCase()
  if (!q) return true
  const compact = (v: string) => v.toLowerCase().replace(/[\s-]/g, '')
  const dim = q.match(/^(\d{2,4})[\s×x*х]+(\d{2,4})$/)
  return (
    p.model.toLowerCase().includes(q) ||
    (!!compact(q) && compact(p.model).includes(compact(q))) ||
    (!!dim &&
      dim
        .slice(1)
        .map((x) => (x.length === 2 ? +x * 10 : +x))
        .join('×') === sizeOf(p)) ||
    p.category?.toLowerCase().includes(q)
  )
}
export function demand(p: Product, level: number, area: number, loss: number) {
  const rate = level === 2 ? (p.conversion_rate_level2 ?? p.conversion_rate) : p.conversion_rate
  if (
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isFinite(area) ||
    area <= 0 ||
    loss < 0 ||
    loss > 100 ||
    !Number.isFinite(loss)
  )
    return 0
  const n = Math.round(area * 1000) * Math.round(10000 + loss * 100)
  const d = Math.round(rate * 1000) * 10000
  return Number.isSafeInteger(n) && d > 0 ? Math.ceil(n / d) : 0
}

export function suggestShades(
  colors: readonly { color_code: string; available: number }[],
  boxes: number,
  shade?: string,
) {
  const lines: { code: string; boxes: number }[] = []
  if (!Number.isSafeInteger(boxes) || boxes <= 0) return { lines, missing: 0 }
  let missing = boxes
  const options = colors.filter((color) => shade === undefined || color.color_code === shade)
  for (const color of options.sort((first, second) => second.available - first.available)) {
    if (!missing) break
    if (!Number.isSafeInteger(color.available) || color.available <= 0) continue
    const count = Math.min(missing, color.available)
    lines.push({ code: color.color_code, boxes: count })
    missing -= count
  }
  return { lines: missing ? [] : lines, missing }
}

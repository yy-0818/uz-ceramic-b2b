import type { ProductWithColors } from '@/types/product'
import type { Locale } from './i18n'
export type Intent = 'stock' | 'price' | 'order' | 'human' | 'help' | 'unknown'
export type Filter = {
  intent: Intent
  language: Locale
  model: string
  size: string
  shade: string
  grade: number
  area: number
}
const norm = (s: string) => s.toUpperCase().replace(/\s/g, '').replace(/[×Х*]/g, 'X')
const sizeKey = (s: string) =>
  norm(s).replace(/^(\d{2,3})0X(\d{2,3})0$/, (_, a, b) => (Number(a) >= 20 && Number(b) >= 20 ? a + 'X' + b : _))
export function classify(q: string, lang: Locale, ai?: Partial<Filter>): Filter {
  const language = /[\u4e00-\u9fff]/.test(q)
    ? 'zh'
    : /^[а-яё\s]+/i.test(q)
      ? 'ru'
      : /\b(bormi|quti|narx|ombor|kerak)\b/i.test(q)
        ? 'uz'
        : /\b(stock|boxes|price|order|show)\b/i.test(q)
          ? 'en'
          : ai?.language && ['ru', 'en', 'zh', 'uz'].includes(ai.language)
            ? ai.language
            : lang
  const size = q.match(/\d{2,4}\s*[xх×*]\s*\d{2,4}/i)?.[0] || ''
  const area = Number(
    q.match(/(\d+(?:[.,]\d+)?)\s*(?:平方|平米|㎡|[mм][²2]|kvadrat|кв\.?\s*м|square met)/i)?.[1].replace(',', '.') || 0,
  )
  const model = q.match(/\b[a-z]{2,10}[-_]?\d[\w-]*/i)?.[0] || ''
  const grade = /二等|二级|2\s*[- ]?(?:сорт|nav)|grade 2/i.test(q)
    ? 2
    : /一等|一级|1\s*[- ]?(?:сорт|nav)|grade 1/i.test(q)
      ? 1
      : 0
  const shade = q.match(/(?:色号|shade|тон|rang)\s*[:：]?\s*([a-z]?\d+)/i)?.[1] || ''
  const intent = /人工|折扣|投诉|оператор|скидк|human|operator|discount|chegirma/i.test(q)
    ? 'human'
    : /价格|报价|多少钱|单价|цен|стоит|price|cost|narx/i.test(q)
      ? 'price'
      : /订单|заказ|order|buyurtma/i.test(q)
        ? 'order'
        : /帮助|help|помощ|yordam/i.test(q)
          ? 'help'
          : ai?.intent && ['stock', 'price', 'order', 'human', 'help', 'unknown'].includes(ai.intent)
            ? ai.intent
            : model || area || size || grade || shade || /库存|商品|找货|склад|налич|stock|ombor|bormi/i.test(q)
              ? 'stock'
              : 'unknown'
  const literal = (s?: string) => (typeof s === 'string' && s.length <= 48 && norm(q).includes(norm(s)) ? s : '')
  return {
    language,
    intent,
    model: model || literal(ai?.model),
    size: size || literal(ai?.size),
    grade: grade || ([1, 2].includes(ai?.grade ?? 0) ? Number(ai?.grade) : 0),
    area: area || (ai?.area && ai.area > 0 && ai.area < 1e6 && q.includes(String(ai.area)) ? ai.area : 0),
    shade: shade || literal(ai?.shade),
  }
}
export function matchStock(products: ProductWithColors[], f: Filter) {
  return products
    .flatMap((p) => {
      if ((f.model && norm(p.model) !== norm(f.model)) || (f.size && sizeKey(p.category) !== sizeKey(f.size))) return []
      return p.colors.flatMap((c) => {
        const grade = Number(c.stock_level)
        const rate = Number(grade === 2 ? (p.conversion_rate_level2 ?? p.conversion_rate) : p.conversion_rate)
        if (
          (f.grade && f.grade !== grade) ||
          (f.shade && norm(f.shade) !== norm(c.color_code)) ||
          !(c.boxes > 0 && rate > 0)
        )
          return []
        const needed = Math.ceil(Math.round(f.area * 1e6) / Math.round(rate * 1e6))
        return [
          {
            model: p.model,
            size: p.category,
            shade: c.color_code,
            grade,
            boxes: c.boxes,
            area: +(rate * c.boxes).toFixed(4),
            needed,
            total: +(needed * rate).toFixed(4),
            enough: c.boxes >= needed,
          },
        ]
      })
    })
    .sort((a, b) => Number(b.enough) - Number(a.enough) || b.boxes - a.boxes)
    .slice(0, 5)
}

import { tileSpecification } from './spec.ts'
export type Locale = 'zh' | 'ru' | 'uz' | 'en'
export type ProductWithColors = {
  product_id?: string
  image_url?: string | null
  visual?: import('./design.ts').Visual | null
  model: string
  category: string
  conversion_rate: number
  conversion_rate_level2?: number | null
  colors: { stock_level: number; color_code: string; boxes: number }[]
}
export type Intent = 'stock' | 'price' | 'order' | 'human' | 'help' | 'unknown'
export type Filter = {
  intent: Intent
  language: Locale
  model: string
  size: string
  shade: string
  grade: number
  area: number
  follow?: boolean
}
const norm = (s: string) => s.toUpperCase().replace(/\s/g, '').replace(/[×Х*]/g, 'X')
const modelKey = (s: string) => norm(s.normalize('NFKC')).replace(/[-_‐‑–—]/g, '')
const sizeKey = (s: string) =>
  norm(s).replace(/^(\d{2,3})0X(\d{2,3})0$/, (_, a, b) => (Number(a) >= 20 && Number(b) >= 20 ? a + 'X' + b : _))
export function wholeInventory(q: string) {
  return (
    /全库|全仓|整个仓库|所有库存|全部库存|总库存|所有型号|全部型号|多少个?型号|全厂|全品类|整个库存|所有产品|所有商品|all models|whole warehouse|entire inventory|весь склад|все модели|всего на складе|barcha modellar|butun ombor/i.test(
      q,
    ) && !/这款|该款|这个型号|该型号|上一款|这个规格|这个尺寸|这批/.test(q)
  )
}
export function allGrades(q: string) {
  return /(?:(?:一|1)(?:等品?|级)\s*(?:和|与|、|加|及|\/|\+|,|，|跟)?|(?:一|1)\s*(?:和|与|、|加|及|\/|\+|,|，|跟)|一(?=二))\s*(?:二|2)(?:等|级)|各等级|全部等级|所有等级|both grades|оба сорта|ikkala nav/i.test(
    q,
  )
}
export function classify(q: string, lang: Locale, ai?: Partial<Filter>): Filter {
  q = q.normalize('NFKC').replace(/(\d)\s*乘以?\s*(?=\d)/g, '$1×')
  q = q
    .replace(/([一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])(?=个?[平方])/g, (s) => {
      const digit = (ch: string) => (ch === '两' ? 2 : '零一二三四五六七八九'.indexOf(ch))
      const [a, b] = s.split('十')
      return String(b === undefined ? digit(a) : (a ? digit(a) : 1) * 10 + (b ? digit(b) : 0))
    })
    .replace(/(\d)个(?=[平方])/g, '$1')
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
    q
      .match(/(\d+(?:[.,]\d+)?)\s*(?:平方|平米|平|方|㎡|[mм][²2]|kvadrat|кв\.?\s*м|square met)/i)?.[1]
      .replace(',', '.') || 0,
  )
  const codes = q.replace(size || '___', ' ').replace(/\d+(?:[.,]\d+)?\s*(?:平|方|[mм]2|kvadrat)/gi, ' ')
  const model =
    codes.match(/\b[a-z]?(?:12|60|36)[a-z]{1,3}[\w-]*\d[\w-]*/i)?.[0] ||
    codes.match(
      /\b(?!(?:grade|shade|size|model|stock|nav|rang|order|need|show|have|for|is|in)\b)[a-z]{2,10}[\s_‐‑–—-]*\d[\w-]*/i,
    )?.[0] ||
    ''
  const suffix = codes.match(/(?:^|[^\da-z])(\d{3,8})(?![\da-z]|[.]\d|\s*(?:箱|片|块|件|元))/i)?.[1] || ''
  const grade = allGrades(q)
    ? 0
    : /二等|二级|2\s*[- ]?(?:сорт|nav)|grade 2/i.test(q)
      ? 2
      : /一等|一级|1\s*[- ]?(?:сорт|nav)|grade 1/i.test(q)
        ? 1
        : 0
  const shade =
    codes
      .replace(/\d+(?:[.,]\d+)?\s*(?:箱|boxes|короб|quti|кв\.?\s*м|square met)/gi, ' ')
      .match(/(?:色号|shade|тон|rang)\s*[:：]?\s*([a-z]?\d+)/i)?.[1] ||
    q.replace(model || '___', ' ').match(/\b(?!m2\b)[A-Z]\d{1,2}\b/i)?.[0] ||
    ''
  const follow = /这款|这个|刚才|那个呢|还有多少|有多少|多少箱|几箱|几平|多少平|够吗|够不够|还剩|换成/.test(q)
  const intent = /人工|折扣|投诉|оператор|скидк|human|operator|discount|chegirma/i.test(q)
    ? 'human'
    : /价格|报价|多少钱|单价|цен|стоит|price|cost|narx/i.test(q)
      ? 'price'
      : /订单|заказ|order|buyurtma/i.test(q)
        ? 'order'
        : /帮助|^你好[！!。呀啊吗？?]*$|你.*(?:知道什么|会什么|能做|能干|能帮)|怎么用|^hi$|^hello$|help|помощ|yordam/i.test(
              q,
            )
          ? 'help'
          : follow ||
              model ||
              suffix ||
              grade ||
              shade ||
              area ||
              size ||
              /有货|有啥|有什么|哪些款|还有多少|够吗|库存|几箱|几平|多少箱|多少平|这款|那个呢/.test(q)
            ? 'stock'
            : ai?.intent && ['stock', 'price', 'order', 'human', 'help', 'unknown'].includes(ai.intent)
              ? ai.intent
              : follow ||
                  model ||
                  area ||
                  size ||
                  grade ||
                  shade ||
                  /库存|商品|找货|склад|налич|stock|ombor|bormi/i.test(q)
                ? 'stock'
                : 'unknown'
  const literal = (s?: string) => (typeof s === 'string' && s.length <= 48 && norm(q).includes(norm(s)) ? s : '')
  return {
    language,
    follow,
    intent,
    model: model || suffix || (size || area ? '' : literal(ai?.model)),
    size: size || literal(ai?.size),
    grade: grade || ([1, 2].includes(ai?.grade ?? 0) ? Number(ai?.grade) : 0),
    area:
      area ||
      (!model && !suffix && !size && ai?.area && ai.area > 0 && ai.area < 1e6 && q.includes(String(ai.area))
        ? ai.area
        : 0),
    shade: shade || literal(ai?.shade),
  }
}
export function matchStock(products: ProductWithColors[], f: Filter, limit = 5) {
  return products
    .flatMap((p) => {
      const spec = /\d\s*[x×*]\s*\d/i.test(p.category)
        ? undefined
        : tileSpecification(p.category, p.model, p.conversion_rate)
      const size = spec ? spec.width + '×' + spec.height : p.category
      if ((f.model && modelKey(p.model) !== modelKey(f.model)) || (f.size && sizeKey(size) !== sizeKey(f.size)))
        return []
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
            size,
            shade: c.color_code,
            grade,
            boxes: Number(c.boxes),
            area: +(rate * c.boxes).toFixed(4),
            needed,
            total: +(needed * rate).toFixed(4),
            enough: c.boxes >= needed,
          },
        ]
      })
    })
    .sort((a, b) => Number(b.enough) - Number(a.enough) || b.boxes - a.boxes)
    .slice(0, limit)
}

export function stockReply(products: ProductWithColors[], input: Filter, previous?: Filter) {
  const f = { ...input }
  const zh = f.language === 'zh'
  const names = [...new Set(products.map((p) => p.model))]
  const key = modelKey(f.model)
  const exact = names.find((n) => modelKey(n) === key)
  const options = key && !exact ? names.filter((n) => modelKey(n).includes(key)) : []
  if (options.length > 1) {
    return {
      cards: [],
      choices: options.slice(0, 5),
      answer: zh
        ? '这几个型号都有这个片段，你想看哪一款？'
        : { ru: 'Какая модель?', uz: 'Qaysi model?', en: 'Which model?', zh: '' }[f.language],
      context: f,
    }
  }
  if (exact || options.length === 1) f.model = exact || options[0]
  if (previous && !f.model && !f.size && (f.grade || f.area || f.shade || f.follow)) {
    f.model = previous.model
    f.size = previous.size
    if (!f.follow || f.area || f.grade || f.shade) f.area ||= previous.area
    if (!f.grade || f.grade === previous.grade) f.shade ||= previous.shade
    f.grade ||= previous.grade
  }
  const cards = matchStock(products, f)
  const first = cards[0]
  let answer = ''
  let choices: string[] = []
  if (!first && zh) {
    const exists = names.includes(f.model)
    if (exists) {
      const available = matchStock(products, { ...f, grade: 0, shade: '', size: '' })
      const grades = [...new Set(available.map((c) => (c.grade === 1 ? '一等品' : '二等品')))]
      answer = grades.length
        ? f.model + ' 没找到符合这组条件的库存。现在能查到' + grades.join('和') + '，要看看吗？'
        : '这款目前查不到可用库存。'
      if (grades.length) choices = [f.model]
    } else {
      answer = f.model
        ? '没找到 ' + f.model + '，可以只发型号最后几位，或者看看下面这些款。'
        : '这个条件下没找到货。要不要换个规格看看？'
      choices = names.slice(0, 3)
    }
  } else if (first && zh) {
    const one = cards.every((c) => c.model === first.model)
    const prefix = one ? first.model + '（' + first.size + '）' : ''
    if (f.area) {
      const pick = cards.find((c) => c.enough)
      const c = pick || first
      const item = c.model + ' ' + (c.grade === 1 ? '一等品' : '二等品') + ' ' + c.shade
      answer = pick
        ? '够的。' +
          item +
          ' 有 ' +
          c.boxes +
          ' 箱，铺 ' +
          f.area +
          '㎡ 要拿 ' +
          c.needed +
          ' 箱，共 ' +
          c.total +
          '㎡。'
        : item + ' 只有 ' + c.boxes + ' 箱，按同一色号算，铺 ' + f.area + '㎡ 还差 ' + (c.needed - c.boxes) + ' 箱。'
    } else if (cards.length === 1) {
      answer =
        prefix +
        ' 有货，' +
        (first.grade === 1 ? '一等品' : '二等品') +
        ' ' +
        first.shade +
        ' 还剩 ' +
        first.boxes +
        ' 箱，合 ' +
        first.area +
        '㎡。你要铺多少平？'
    } else
      answer = one
        ? prefix + ' 有货。你要多少平？我可以帮你看哪个色号够用。'
        : '这几款都有货。点一下型号，或者告诉我你要铺多少平。'
  }
  return { cards, choices, answer, context: f }
}

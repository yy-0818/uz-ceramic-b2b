import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib'
import { statementSales, type Statement, type PaymentDetails } from './statement'
import { orderMoney } from './orderPricing'

export async function statementPdf(
  s: Statement,
  account: { name: string; company?: string | null; taxNumber?: string | null },
  doc: string,
  end: string,
  closing: number | undefined,
  currency: string,
  h: (key: string) => string,
  payments: PaymentDetails | null,
) {
  const pdf = await PDFDocument.create()
  const clean = (v?: string | null) => v?.trim().replace(/\s+/g, ' ') || h('missing')
  const company = clean(account.company)
  const tax = clean(account.taxNumber)
  pdf.setTitle([account.company?.trim() || account.name, h('statement'), doc].join(' · '))
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  pdf.setCreator('TilePort')
  const ink = '#192924',
    green = '#095643',
    muted = '#586E66',
    white = '#FFFFFF'
  const color = (hex: string) =>
    rgb(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]))
  const data = statementSales(s)
  const amount = (v?: number | null) =>
    orderMoney(v, currency)
      .replaceAll('\u00a0', ' ')
      .replace(' ' + currency, '')
  let page: PDFPage
  function box(x: number, y: number, width: number, height: number, fill: string) {
    page.drawRectangle({ x, y, width, height, color: color(fill) })
  }
  // Numeric columns and document references stay searchable. Cache localized labels across pages.
  const images = new Map<string, ReturnType<typeof pdf.embedPng>>()
  async function text(
    value: string,
    x: number,
    y: number,
    size: number,
    fill = ink,
    strong = false,
    right = false,
    width = 523,
  ) {
    const face = strong ? bold : font
    if (/^[ -~]+$/.test(value)) {
      const pt = Math.min(size, (width / Math.max(1, face.widthOfTextAtSize(value, size))) * size)
      page.drawText(value, {
        x: right ? x - face.widthOfTextAtSize(value, pt) : x,
        y,
        size: pt,
        font: face,
        color: color(fill),
      })
      return
    }
    const key = [size, fill, strong, value].join('|')
    if (!images.has(key)) {
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d')!
      const style = (strong ? 'bold ' : '') + size * 4 + 'px sans-serif'
      ctx.font = style
      canvas.width = Math.ceil(ctx.measureText(value).width) + 8
      canvas.height = Math.ceil(size * 7)
      ctx.font = style
      ctx.fillStyle = fill
      ctx.fillText(value, 2, size * 5)
      images.set(key, pdf.embedPng(canvas.toDataURL()))
    }
    const img = await images.get(key)!
    const scale = Math.min(0.25, width / img.width)
    page.drawImage(img, {
      x: right ? x - img.width * scale : x,
      y: y - (img.height - size * 5) * scale,
      width: img.width * scale,
      height: img.height * scale,
    })
  }
  const period = [s.from, end].filter(Boolean).join('  -  ')
  const total = data.rows.length
  const pad = (i: number) => String(i).padStart(2, '0')
  async function header(first: boolean) {
    box(36, 790, 24, 24, green)
    for (let i = 0; i < 4; i++)
      box(39 + (i % 2) * 10, 803 - Math.floor(i / 2) * 10, 8, 8, [white, '#A2D8BF', '#C7E7D7', '#E4C68D'][i]!)
    await text('TilePort', 68, 795, 18, green, true)
    await text(h('statement'), 559, 795, first ? 18 : 14, green, true, true, 310)
    box(36, 778, 523, 1, green)
    await text(h('company'), 36, 762, 9, muted, false, false, 350)
    await text('INN', 559, 762, 9, muted, false, true)
    await text(company, 36, 745, 13, ink, true, false, 375)
    await text(tax, 559, 745, 13, ink, true, true, 136)
    await text(account.name, 36, 726, 10, green, true, false, 315)
    await text(doc, 559, 726, 10, green, true, true, 198)
    await text(period, 36, 710, 9, muted)
    if (s.date) {
      await text(h('reconciled'), 500, 710, 9, muted, false, true, 230)
      await text(s.date, 559, 710, 9, muted, false, true)
    }
  }
  async function overview() {
    box(36, 653, 523, 44, '#E7F3ED')
    box(36, 653, 4, 44, green)
    await text(h('closing'), 51, 671, 13, green, true, false, 200)
    await text(amount(closing), 511, 669, 20, green, true, true, 244)
    await text(currency, 546, 670, 10, green, true, true, 31)
    const columns = [
      ['opening', 'received', 'rebate'],
      ['system', 'confirmed', 'difference'],
    ] as const
    box(297, 567, 0.6, 72, '#D7E3DC')
    for (const [c, fields] of columns.entries()) {
      for (const [i, k] of fields.entries()) {
        const y = 623 - i * 25
        await text(h(k), 36 + c * 277, y, 10, muted, false, false, 105)
        await text(amount(s[k]), 281 + c * 278, y, 10.5, k === 'difference' && s[k] ? '#AE520F' : ink, true, true, 137)
      }
    }
  }
  const rowHeight = 18.3
  let paymentTop = 0
  let offset = 0
  do {
    const first = offset === 0
    page = pdf.addPage([595, 842])
    await header(first)
    if (first) await overview()
    const top = first ? 534 : 676
    const remaining = total - offset
    // Reserve space for the total and warning. Avoid a final page with only one or two documents.
    const capacity = Math.floor((top - 32 - 63) / rowHeight) + 1
    const finalCapacity = Math.floor((top - 32 - (data.mismatch ? 111 : 94)) / rowHeight) + 1
    const count = remaining <= finalCapacity ? remaining : Math.min(capacity, remaining - 4)
    box(36, top - 9, 523, 27, green)
    await text('#', 46, top, 9, white, true)
    await text(h('docDay'), 82, top, 10, white, true, false, 96)
    await text(h('docNo'), 190, top, 10, white, true, false, 165)
    await text(h('docAmount'), 514, top, 10, white, true, true, 150)
    await text(currency, 547, top, 9, '#C5E9D9', true, true, 30)
    let y = top - 32
    if (!total) await text(h('noDocs'), 46, y, 10, muted)
    for (let i = 0; i < count; i++) {
      const d = data.rows[offset + i]!
      if (i % 2 === 1) box(36, y - 6, 523, rowHeight, '#F3F7F5')
      await text(pad(offset + i + 1), 46, y, 8.5, muted, false, false, 30)
      await text(d.day ?? '-', 82, y, 9.5, muted)
      await text(d.doc, 190, y, 10, ink, false, false, 180)
      await text(amount(d.value), 547, y, 10, d.value != null && d.value < 0 ? '#994629' : ink, false, true, 166)
      y -= rowHeight
    }
    offset += count
    paymentTop = y - (total ? (data.mismatch ? 74 : 56) : 46)
    if (total && offset === total) {
      box(36, y - 19, 523, 30, '#E7F3ED')
      box(36, y + 11, 523, 1, green)
      await text(h('docTotal') + '  (' + total + ')', 46, y - 8, 11, green, true, false, 245)
      await text(amount(data.total) + '  ' + currency, 547, y - 8, 12, green, true, true, 245)
      if (data.mismatch) await text(h('totalMismatch'), 36, y - 35, 10, '#AE520F', true)
    }
  } while (offset < total)
  let index = 0
  const count = payments?.rows.length ?? 0
  do {
    const remaining = count - index
    const minimum = remaining > 3 ? 133 : 112 + rowHeight * Math.max(1, remaining)
    if (paymentTop < minimum) {
      page = pdf.addPage([595, 842])
      await header(false)
      paymentTop = 676
    }
    box(36, paymentTop - 9, 523, 27, green)
    await text('#', 46, paymentTop, 9, white, true)
    await text(h('payDay'), 82, paymentTop, 10, white, true, false, 100)
    await text(h('payList'), 190, paymentTop, 10, white, true, false, 165)
    await text(h('payAmount'), 514, paymentTop, 10, white, true, true, 150)
    await text(currency, 547, paymentTop, 9, '#C5E9D9', true, true, 30)
    let y = paymentTop - 32
    if (!payments || !count) {
      await text(h(!payments ? 'payUnknown' : 'noPayments'), 46, y, 10, muted)
      if (payments?.mismatch) await text(h('payMismatch'), 46, y - 19, 10, '#AE520F', true)
      break
    }
    const fits = Math.floor((y - (payments.mismatch ? 111 : 94)) / rowHeight) + 1
    const take =
      remaining <= fits ? remaining : Math.max(1, Math.min(Math.floor((y - 63) / rowHeight) + 1, remaining - 2))
    for (let i = 0; i < take; i++) {
      const r = payments.rows[index++]!
      if (i % 2 === 1) box(36, y - 6, 523, rowHeight, '#F3F7F5')
      await text(pad(index), 46, y, 8.5, muted, false, false, 30)
      await text(r.day, 82, y, 9.5, muted)
      await text(h(r.kind), 190, y, 10, ink, false, false, 84)
      await text(r.doc, 280, y, 10, muted, false, false, 95)
      await text(amount(r.amount), 547, y, 10, r.amount < 0 ? '#994629' : ink, false, true, 165)
      y -= rowHeight
    }
    if (index === count) {
      box(36, y - 19, 523, 30, '#E7F3ED')
      box(36, y + 11, 523, 1, green)
      await text(h('payTotal') + '  (' + count + ')', 46, y - 8, 11, green, true, false, 245)
      await text(amount(payments.total) + '  ' + currency, 547, y - 8, 12, green, true, true, 245)
      if (payments.mismatch) await text(h('payMismatch'), 36, y - 35, 10, '#AE520F', true)
    }
    paymentTop = 0
  } while (index < count)
  const pages = pdf.getPages()
  for (const [i, p] of pages.entries()) {
    page = p
    box(36, 43, 523, 0.65, '#C9DAD1')
    await text('TilePort', 36, 25, 9, green, true)
    await text(doc, 92, 25, 8.5, muted, false, false, 330)
    await text(pad(i + 1) + '   /   ' + pad(pages.length), 559, 25, 9, green, true, true)
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
}

import writeExcel, { type Row } from 'write-excel-file/browser'
import type { Entry, Query } from './financeHistory'
import { statementFields } from './statement'
import { gradeLabel, shadeLabel } from './shadeLabel'

export async function exportHistory(
  rows: Entry[],
  account: { id: number; name: string; currency: string },
  query: Query,
  t: (key: string) => string,
  current: () => boolean,
) {
  const h = (key: string) => t('ledgerHistory.' + key)
  const header = (labels: string[]): Row =>
    labels.map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#075B49', color: '#FFFFFF' }))
  const money = (value?: number | null) => (value == null ? null : { value, format: '#,##0.00;[Red]-#,##0.00;0.00' })
  const statements = query.mode === 'statements'
  const docs: Row[] = [
    header([
      'ID',
      t('funds.account'),
      h('docDay'),
      h('docNo'),
      t('orders.detail.colDir'),
      t('funds.currency'),
      statements ? h('closing') : t('orders.colTotal'),
      ...(statements
        ? [h('start'), h('reconciled'), ...statementFields.map(h)]
        : [h('running'), h('open'), t('workspace.plate'), h('linked'), t('orders.colBoxes'), 'm²']),
    ]),
  ]
  const items: Row[] = [
    header(
      statements
        ? [h('statement'), h('docDay'), h('docNo'), h('docAmount'), t('funds.currency')]
        : [
            h('docNo'),
            t('orders.colModel'),
            t('orderingUi.grade'),
            t('orderingUi.color'),
            t('funds.spec'),
            t('orders.colBoxes'),
            'm²',
            t('orders.colUnitPrice') + ' USD/m²',
            t('orders.colLineTotal') + ' USD',
            t('pricing.salesRate'),
          ],
    ),
  ]
  for (const r of rows) {
    const s = Array.isArray(r.lines) ? undefined : r.lines
    docs.push([
      String(account.id),
      account.name,
      r.day,
      r.doc,
      h(r.kind),
      account.currency,
      money(r.amount),
      ...(statements
        ? [s?.from ?? null, s?.date ?? null, ...statementFields.map((k) => money(s?.[k]))]
        : [
            r.matched ? money(r.running) : null,
            r.unsettled ? h('open') : null,
            r.plate ?? null,
            r.origin ?? null,
            r.boxes ?? null,
            r.sqm ?? null,
          ]),
    ])
    if (Array.isArray(r.lines))
      for (const l of r.lines)
        items.push([
          r.doc,
          l.model,
          l.grade ? gradeLabel(l.grade) : null,
          l.color ? shadeLabel(l.color, t) : null,
          l.spec ?? null,
          l.boxes ?? null,
          l.sqm ?? null,
          money(l.price),
          money(l.usd),
          l.rate ?? null,
        ])
    for (const d of s?.docs ?? []) items.push([r.doc, d.day, d.doc, money(d.system ?? d.amount), account.currency])
  }
  const sheet = (name: string, data: Row[]) => ({
    sheet: name,
    data,
    stickyRowsCount: 1,
    columns: data[0]!.map((_, i) => ({ width: i === 1 ? 36 : 26 })),
  })
  const sheets = [sheet(h(query.mode), docs)]
  if (items.length > 1) sheets.push(sheet(t('orders.detail.items'), items))
  const blob = await writeExcel(sheets).toBlob()
  if (!current()) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'TilePort-' + account.id + '-' + h(query.mode) + '-' + new Date().toISOString().slice(0, 10) + '.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

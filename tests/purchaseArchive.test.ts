import { it, expect } from 'vitest'
import { archiveStats, exactHistory, draftLines, stage, take } from '../src/lib/purchaseArchive'
const l = { grade: '2级', model: 'A60', color: 'D8', spec: '600×600', boxes: 3, sqm: 4.32, price: 100, usd: 432 }
const r = {
  customer: 1,
  name: 'Demo',
  doc: 'XSCK-1',
  origin: 'XSDD-1',
  currency: 'USD',
  day: '2026-12-18',
  kind: 'sale',
  boxes: 3,
  sqm: 4.32,
  lines: [l],
}
it('counts dispatch documents once and keeps returns and customer identities separate', () => {
  expect(
    archiveStats([
      r,
      r,
      { ...r, customer: 2 },
      { ...r, kind: 'return', boxes: -1 },
      { ...r, kind: 'pending' },
      { ...r, kind: 'void' },
    ]),
  ).toMatchObject({ sales: 2, returns: 1, boxes: 6, returned: 1, partial: true })
})
it('matches exact model lines and never includes another model in its repeat draft', () => {
  const rows = exactHistory({ accounts: [], more: false, rows: [{ ...r, lines: [l, { ...l, model: 'A600' }] }] }, 'a60')
  expect(rows[0]?.boxes).toBe(3)
  expect(draftLines(rows[0]!)).toHaveLength(1)
})
it('does not copy historic prices, accept missing grades or reorder returns', () => {
  expect(draftLines(r)[0]).toMatchObject({ model: 'A60', level: 2, shade: 'D8', amount: 3, price: null, cost: null })
  expect(draftLines({ ...r, kind: 'return' })).toEqual([])
  expect(draftLines({ ...r, lines: [l, { ...l, grade: 'unknown' }] })).toEqual([])
  expect(draftLines({ ...r, lines: [{ ...l, color: '' }] })).toEqual([])
})
it('restricts handoff to the current identity and consumes a draft once', () => {
  expect(take('b', stage('a', r))).toBeUndefined()
  const token = stage('a', r)
  expect(take('a', token)?.title).toBe(r.doc)
  expect(take('a', token)).toBeUndefined()
})

import examples from './fixtures/ledger-fulfillment.json'
import { it, expect } from 'vitest'
import { projectFulfillment } from '../supabase/functions/uzi-erp-customers/fulfillment'
import { compareSnapshots, currentInvoice } from '../src/lib/fulfillment'
const line = { customer: 7, id: 'line', model: 'A60', boxes: 15, color: 'D8', grade: 'L1', price: 27, secret: 'no' }
const inv = { customer: 7, id: 'a', number: 'A', current: false, state: 'signed' }
const raw = {
  customer: 7,
  verified: true,
  doc: 'S',
  name: 'Demo',
  currency: 'USD',
  revision: 2,
  updated: '2026-12-24T10:20:00Z',
  lines: [line],
  returns: [{ ...line, doc: 'R', boxes: 2 }],
  invoices: [inv, { ...inv, id: 'b', current: true, state: 'rejected', replacement: true }],
}
const project = (v: unknown) => projectFulfillment(v, [7], { customer: 7, doc: 'S' }, false)
it('projects current revisions, redacts private fields and separates returns', () => {
  const v = project(raw)
  expect(v.lines[0]).not.toHaveProperty('price')
  expect(JSON.stringify(v)).not.toContain('secret')
  expect(v.returns[0]?.boxes).toBe(2)
  expect(projectFulfillment({ ...raw, order: 'a' }, [7], { order: 'a' }, true).lines[0]?.price).toBe(27)
})
it.each(['signing', 'void', 'rejected', 'signed', 'reissued', 'invoicing', 'future'])(
  'uses current invoice only: %s',
  (state) => {
    expect(currentInvoice(project({ ...raw, invoices: [inv, { ...inv, id: 'b', state, current: true }] }))).toBe(
      state === 'future' ? 'unknown' : state,
    )
  },
)
it('does not promote superseded or mixed invoices', () => {
  expect(currentInvoice(project({ ...raw, invoices: [inv] }))).toBe('unknown')
  expect(currentInvoice(project({ ...raw, invoices: [{ ...inv, current: true }, raw.invoices[1]] }))).toBe('rejected')
})
it('rejects wrong owner, duplicate lines, reassignment and mismatched platform references', () => {
  for (const v of [
    { customer: 9 },
    { doc: 'other' },
    { verified: false },
    { lines: [line, line] },
    { returns: [{ ...line, doc: 'R', customer: 9 }] },
    { invoices: [{ ...inv, customer: 9 }] },
  ])
    expect(() => project({ ...raw, ...v })).toThrow()
  expect(() => projectFulfillment(raw, [8], { doc: 'S', customer: 7 }, false)).toThrow()
  expect(() => projectFulfillment(raw, [7], { order: 'other' }, false)).toThrow()
})
it('ignores regenerated ids, revision and sync time but identifies quantity and price edits', () => {
  const snapshot = (lines: (typeof line)[]) =>
    projectFulfillment({ ...raw, lines }, [7], { doc: 'S', customer: 7 }, true)
  const old = snapshot([line])
  expect(compareSnapshots(old, { ...snapshot([{ ...line, id: 'new' }]), revision: 5 }).changed).toEqual([])
  const change = compareSnapshots(old, snapshot([{ ...line, boxes: 10, price: 30 }]))
  expect(change.changed).toEqual(['lines', 'prices'])
  expect(change.deltas[0]).toMatchObject({ before: 15, after: 10 })
  expect(compareSnapshots(old, { ...old, returns: [] }).changed).toEqual(['returned'])
  expect(compareSnapshots(old, { ...old, name: 'Other', invoices: [] }).changed).toEqual(['owner', 'invoice'])
})
it('requires all current invoices signed and suppresses non-USD prices', () => {
  const combined = (state: string) =>
    currentInvoice(
      project({
        ...raw,
        invoices: [
          { ...inv, current: true },
          { ...inv, current: true, id: 'b', state },
        ],
      }),
    )
  expect(combined('signing')).toBe('signing')
  expect(combined('signed')).toBe('signed')
  expect(combined('void')).toBe('unknown')
  expect(
    projectFulfillment({ ...raw, currency: 'UZS' }, [7], { doc: 'S', customer: 7 }, true).lines[0],
  ).not.toHaveProperty('currency')
  for (const flag of [
    { active: false },
    { customer_active: false },
    { cross_dealer: true },
    { disabled: true },
    { revoked: true },
  ])
    expect(() => project({ ...raw, ...flag })).toThrow()
})
// Ledger field guide 2026-12-25, anonymized responses 1–8.
it.each(examples.map((value, i) => [i, value] as const))('projects guide example %i', (i, value) => {
  const read = () => projectFulfillment(value, [9001], { customer: 9001, doc: value?.doc }, i !== 1)
  if (!value) {
    expect(read).toThrow()
    return
  }
  const f = read()
  expect(currentInvoice(f)).toBe(['signed', 'signed', 'signing', 'signed', 'rejected', 'signed', 'signed'][i])
  expect(f.lines.map((l) => l.boxes)).toEqual(value.lines.map((l) => l.boxes))
  if (i === 1) expect(JSON.stringify(f)).not.toMatch(/currency|price|USD/)
  else expect(f.lines[0]).toMatchObject({ price: 9.99, currency: 'USD' })
  if (i === 3) {
    expect(f.returns[0]).toMatchObject({ grade: 'L1', color: 'D18', boxes: 339 })
    expect(f.lines.reduce((n, l) => n + l.boxes, 0) - f.returns.reduce((n, l) => n + l.boxes, 0)).toBe(202)
  }
  if (i === 5) expect(f.invoices.filter((i) => i.replacement)).toHaveLength(1)
  if (i === 6) expect(f.invoices.filter((i) => i.current)).toHaveLength(2)
})
it('accepts a standalone return, preserves grade and shade, rejects a mixed lookup', () => {
  const sale = { ...raw, lines: [], returns: [{ id: 'return-1', customer: 7, doc: 'S', boxes: 1, grade: 'L3' }] }
  const r = project(sale)
  expect(r.returns[0]).toMatchObject({ grade: 'L3', color: '', model: '' })
  expect(compareSnapshots(r, project({ ...sale, returns: [{ ...sale.returns[0], color: 'D2' }] })).changed).toEqual([
    'returned',
  ])
  expect(() => project({ ...raw, order: 'foreign' })).toThrow()
  expect(() => projectFulfillment(raw, [7, 8], { doc: 'S', customer: 7 }, true)).toThrow()
})

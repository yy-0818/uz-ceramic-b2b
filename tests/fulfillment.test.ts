import { it, expect } from 'vitest'
import { projectFulfillment } from '../supabase/functions/uzi-erp-customers/fulfillment'
import { currentInvoice } from '../src/lib/fulfillment'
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
  expect(currentInvoice(project({ ...raw, invoices: [{ ...inv, current: true }, raw.invoices[1]] }))).toBe('unknown')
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

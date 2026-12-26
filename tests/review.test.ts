// @vitest-environment node
import { expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { projectReview, review, projectDifferences } from '../supabase/functions/uzi-erp-customers/review'
import { readPeriod } from '../src/lib/reviewPeriod'
const book = {
  customer: 2,
  currency: 'USD',
  opening: 12,
  sales: 4,
  received: 1,
  adjustment: 0,
  closing: 9,
  asOf: '2026-12-25',
  from: '2026-12-01',
  id: 'doc',
  version: '1',
  current: true,
  complete: true,
  final: true,
}
const data = {
  ...book,
  formal: book,
  privateBook: book,
  publicBook: { ...book, currency: 'UZS' },
  proofs: [
    { ...book, amount: 1, ref: 'a', receipt: 'b', day: book.from, bank: 'secret' },
    { ...book, customer: 3, ref: 'x', receipt: 'y', day: book.from, amount: 2 },
  ],
}
it('projects only scoped proof metadata and authorized books', () => {
  expect(projectReview(data, 3, 'USD', true)).toBeNull()
  expect(projectReview(data, 2, 'USD', false)?.privateBook).toBeNull()
  expect(projectReview(data, 2, 'USD', true)?.publicBook).toBeNull()
  expect(projectReview(data, 2, 'USD', true)?.proofs).toEqual([{ amount: 1, ref: 'a', receipt: 'b', day: book.from }])
  expect(projectReview({ ...data, formal: { ...book, current: false } }, 2, 'USD', false)?.formal).toBeNull()
})
it('refuses stale and child acknowledgements before writing', async () => {
  const scope = { family: 'a', child: 'b', customer: 2 }
  for (const parent of [true, false])
    await expect(
      review(
        {},
        async () => ({ data }),
        {
          op: 'confirm',
          id: 'doc',
          version: '1',
          snapshot: parent ? 'old' : JSON.stringify(projectReview(data, 2, 'USD', false)?.formal),
        },
        scope,
        'user',
        false,
        parent,
        false,
        'USD',
      ),
    ).rejects.toThrow('stale')
})
it('paginates signed entries and rejects foreign rows', async () => {
  const q = { mode: 'ledger', page: 1, search: '', customer: 2, start: book.from, end: book.asOf }
  const line = { customer: 2, currency: 'USD', kind: 'sale', day: book.from, doc: 's', name: 'A', amount: -21 }
  const rows = [
    line,
    { ...line, kind: 'return', amount: 1 },
    { ...line, kind: 'receipt', amount: 11 },
    { ...line, kind: 'refund', amount: -1 },
  ]
  const read = async ({ page }: { page: number }) => ({
    accounts: [],
    more: page === 1,
    rows: rows.slice((page - 1) * 2, page * 2),
  })
  expect(await readPeriod(q, 'USD', read)).toEqual({ sales: 20, received: 10, net: -10 })
  await expect(readPeriod(q, 'UZS', read)).rejects.toThrow()
  await expect(readPeriod({ ...q, customer: 3 }, 'USD', read)).rejects.toThrow()
})
it('denies browser access and preserves immutable statements', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    await db.exec(readFileSync('supabase/migrations/20261225000004_reconciliation.sql', 'utf8'))
    await db.exec('set role authenticated')
    await expect(db.exec('select * from finance_review_events')).rejects.toThrow()
    await db.exec('reset role; set role service_role')
    const insert = `insert into finance_review_events(family,child,customer,actor,staff,kind,message,snapshot) values(gen_random_uuid(),gen_random_uuid(),2,gen_random_uuid(),false,'confirm','','{"id":"x","version":"1"}')`
    await db.exec(insert)
    await expect(
      db.exec(
        'insert into finance_review_events select gen_random_uuid(),family,child,customer,actor,staff,created_at,kind,previous,message,snapshot from finance_review_events',
      ),
    ).rejects.toThrow()
    await expect(db.exec('delete from finance_review_events')).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 20000)
it('keeps issue history scoped when the upstream interface is missing', async () => {
  const scope = { family: 'a', child: 'b', customer: 2 }
  const db = {
    from: () => ({
      select: () => ({
        match: (filter: typeof scope) => {
          expect(filter).toEqual(scope)
          return { order: () => ({ limit: async () => ({ data: [] }) }) }
        },
      }),
    }),
  }
  const missing = async () => {
    throw Error('unavailable')
  }
  expect(await review(db, missing, { op: 'read' }, scope, 'user', false, true, false, 'USD')).toMatchObject({
    data: null,
    history: [],
  })
  await expect(review(db, missing, { op: 'confirm' }, scope, 'user', false, true, false, 'USD')).rejects.toThrow(
    'stale',
  )
})
it('projects unique UZS book rows only for authorized accounts and keeps pending bank checks', () => {
  const row = { customer: 71, currency: 'UZS', asOf: '2026-12-24', invoice: 0, bank: 120, privateNote: 'hidden' }
  const result = projectDifferences(
    [row, { ...row, customer: 72 }, { ...row, customer: 73, currency: 'USD' }],
    [71, 73],
  )
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({ customer: 71, verified: false, invoice: 0, actual: null })
  expect(result[0]).not.toHaveProperty('privateNote')
  expect(projectDifferences([row, row], [71])).toEqual([])
})

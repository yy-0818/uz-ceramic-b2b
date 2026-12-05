// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

let db: PGlite
const root = '10000000-0000-4000-8000-000000000001'
const sub = '10000000-0000-4000-8000-000000000002'
const erp = '20000000-0000-4000-8000-000000000001'
const erp2 = '20000000-0000-4000-8000-000000000002'
const internal = '00000000-0000-0000-0000-000000000000'
const source = (patch = {}) => ({
  id: erp,
  category: 'New category',
  customer_name: 'New customer',
  tax_number: '123456',
  account_level: 2,
  is_active: true,
  ...patch,
})
const replace = async (rows: unknown[]) =>
  (
    await db.query<{ result: Record<string, number> }>('select public.replace_uzi_erp_customers($1::jsonb) as result', [
      JSON.stringify(rows),
    ])
  ).rows[0]!.result
const account = async (id: string, name: string, parent: string | null = null, externalId: string | null = null) => {
  await db.query(
    `insert into accounts (id, parent_id, account_name, company_name, account_type,
    inn, address, bank, bank_account, mfo, director, uzi_erp_customer_id)
    values ($1, $2, $3, $3, '1_public', '-', '-', '-', '-', '-', '-', $4)`,
    [id, parent, name, externalId],
  )
}
const get = async (id: string) =>
  (await db.query<Record<string, any>>('select * from accounts where id = $1', [id])).rows[0]!

beforeAll(async () => {
  db = new PGlite()
  const initial = await readFile(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8')
  const accountDdl = initial.slice(
    initial.indexOf('create table if not exists public.accounts ('),
    initial.indexOf('create index if not exists idx_accounts_parent_id'),
  )
  await db.exec(`create role anon; create role authenticated; create role service_role;
    ${accountDdl}
    alter table accounts add column is_main boolean not null default false;
    alter table accounts add column login_email text;
    alter table accounts add column user_id uuid;
    alter table accounts add column uzi_erp_customer_id uuid unique;
    create table orders (id uuid primary key default gen_random_uuid(), account_id uuid references accounts(id), sub_account_id uuid references accounts(id));
    create table customer_group_mappings (id uuid primary key default gen_random_uuid(), customer_group varchar(64) not null,
      account_id uuid not null references accounts(id), is_active boolean default true, remark varchar(255), unique(customer_group, account_id));`)
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261205000001_replace_uzi_erp_customers.sql', import.meta.url),
      'utf8',
    ),
  )
}, 30_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await db.exec('truncate accounts, orders, customer_group_mappings cascade')
  await account(internal, '_internal')
  await account(root, 'Old category')
  await account(sub, 'Old customer', root, erp)
})

describe('authoritative ERP replacement (PostgreSQL)', () => {
  it('renames a whole category and customer without changing IDs, orders, login or stock mappings', async () => {
    await db.query("update accounts set login_email = 'customer@example.com' where id = $1", [root])
    await db.query('insert into orders (account_id, sub_account_id) values ($1, $2)', [root, sub])
    await db.query(
      "insert into customer_group_mappings (customer_group, account_id, is_active) values ('Stock group', $1, false)",
      [root],
    )
    expect(await replace([source()])).toMatchObject({ parentsAdded: 0, subsAdded: 0, subsUpdated: 1 })
    expect(await get(root)).toMatchObject({
      account_name: 'New category',
      login_email: 'customer@example.com',
      uzi_erp_archived: false,
    })
    expect(await get(sub)).toMatchObject({
      account_name: 'New customer',
      company_name: 'New customer',
      parent_id: root,
      account_type: '2_cash',
      inn: '123456',
    })
    expect((await db.query('select account_id, sub_account_id from orders')).rows).toEqual([
      { account_id: root, sub_account_id: sub },
    ])
    expect(
      (await db.query("select is_active from customer_group_mappings where customer_group = 'Stock group'")).rows,
    ).toEqual([{ is_active: false }])
    expect((await get(internal)).uzi_erp_archived).toBe(false)
  })

  it('archives obsolete manual accounts and parents, preserving their order references', async () => {
    const extraParent = '30000000-0000-4000-8000-000000000001'
    const extraSub = '30000000-0000-4000-8000-000000000002'
    await account(extraParent, 'Obsolete category')
    await account(extraSub, 'Obsolete customer', extraParent)
    await db.query('insert into orders (account_id, sub_account_id) values ($1, $2)', [extraParent, extraSub])
    expect(await replace([source()])).toMatchObject({ accountsArchived: 2 })
    expect(await get(extraParent)).toMatchObject({ status: 'inactive', uzi_erp_archived: true })
    expect(await get(extraSub)).toMatchObject({ status: 'inactive', uzi_erp_archived: true })
    expect((await db.query('select count(*)::int as count from orders')).rows[0]).toEqual({ count: 1 })
  })

  it('is idempotent and restores archived identities that return in ERP', async () => {
    await replace([source()])
    expect(await replace([source()])).toMatchObject({ parentsAdded: 0, subsAdded: 0, accountsArchived: 0 })
    await replace([source({ id: erp2, category: 'Other', customer_name: 'Other customer' })])
    expect((await get(sub)).uzi_erp_archived).toBe(true)
    await replace([source()])
    expect(await get(sub)).toMatchObject({ account_name: 'New customer', uzi_erp_archived: false })
  })

  it('supports category merges and moves while preserving customer IDs', async () => {
    const other = '30000000-0000-4000-8000-000000000003'
    await account(other, 'New category')
    await replace([source()])
    expect((await get(sub)).parent_id).toBe(other)
    expect((await get(root)).uzi_erp_archived).toBe(true)
    expect((await get(sub)).uzi_erp_customer_id).toBe(erp)
  })

  it('handles swapped customer names and archives conflicting stale names', async () => {
    const other = '30000000-0000-4000-8000-000000000003'
    await account(other, 'Second customer', root, erp2)
    await replace([
      source({ category: 'Old category', customer_name: 'Second customer' }),
      source({ id: erp2, category: 'Old category', customer_name: 'Old customer' }),
    ])
    expect((await get(sub)).account_name).toBe('Second customer')
    expect((await get(other)).account_name).toBe('Old customer')
  })

  it('attaches an unambiguous legacy customer after a category rename', async () => {
    await db.query('update accounts set uzi_erp_customer_id = null where id = $1', [sub])
    expect(await replace([source({ customer_name: 'Old customer' })])).toMatchObject({ parentsAdded: 0, subsAdded: 0 })
    expect(await get(sub)).toMatchObject({ uzi_erp_customer_id: erp, parent_id: root })
  })

  it('does not hide an inactive customer still present in ERP', async () => {
    await replace([source({ is_active: false })])
    expect(await get(sub)).toMatchObject({ status: 'inactive', uzi_erp_archived: false })
  })

  it('rejects empty, invalid and duplicate snapshots before modifying accounts', async () => {
    for (const rows of [[], [source({ id: 'bad-id' })], [source(), source()], [source({ is_active: 'yes' })]]) {
      await expect(replace(rows)).rejects.toThrow()
      expect((await get(root)).account_name).toBe('Old category')
      expect((await get(sub)).account_name).toBe('Old customer')
    }
  })

  it('rolls back category renames and archiving when a later write fails', async () => {
    // Mapping column is shorter than account_name: force a constraint failure
    // after customers have been written to prove the transaction is atomic.
    await expect(replace([source({ category: 'x'.repeat(80) })])).rejects.toThrow()
    expect(await get(root)).toMatchObject({ account_name: 'Old category', uzi_erp_archived: false })
    expect((await get(sub)).account_name).toBe('Old customer')
    expect((await db.query('select count(*)::int as count from customer_group_mappings')).rows[0]).toEqual({ count: 0 })
  })

  it('denies direct browser execution of the replacement function', async () => {
    await db.exec('set role authenticated')
    try {
      await expect(replace([source()])).rejects.toThrow(/permission denied/)
    } finally {
      await db.exec('reset role')
    }
  })
})

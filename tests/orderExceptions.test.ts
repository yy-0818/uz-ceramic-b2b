import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const uuid = (number: number) => '00000000-0000-0000-0000-' + String(number).padStart(12, '0')

it('queues live exceptions, serializes handoffs and ignores obsolete invoice revisions', async () => {
  const database = new PGlite()
  try {
    await database.exec(
      `create role anon; create role authenticated; create role service_role;
      create schema auth; create schema staff_access; grant usage on schema staff_access to authenticated;
      create function auth.uid() returns uuid language sql as $$select current_setting('test.user_id')::uuid$$;
      create table users(id uuid primary key, full_name text,is_super_admin bool, staff_permissions text[],role text,staff_disabled bool);
      create table accounts(id uuid primary key,account_name text);
      create table orders(id uuid primary key,order_no text,created_at timestamptz,accounted_at timestamptz,
        shipped_at timestamptz,parent_reviewed_at timestamptz,customer_snapshot jsonb,account_id uuid,
        ledger_progress jsonb,parent_review text,status text);
      create table order_items(order_id uuid,unit_price numeric);
      create table order_sync_outbox(order_id uuid,state text,received_at timestamptz,conflict boolean);
      create table notifications(user_id uuid,kind text,title text,body text,link text,payload jsonb);
      insert into users values ('${uuid(1)}','Manager',true,null,'admin',false),
        ('${uuid(2)}','Clerk',false,'{orders}','admin',false),
        ('${uuid(3)}','Accounts',false,'{notifications,orders}','admin',false),
        ('${uuid(4)}','Customer',false,null,'customer',false),
        ('${uuid(5)}','Catalog',false,'{catalog}','admin',false),
        ('${uuid(6)}','Retired',true,null,'admin',true);
      insert into orders(id,order_no,created_at,status,parent_review)
        select ('00000000-0000-0000-0000-'||lpad(number::text,12,'0'))::uuid,'TP-'||number,
          now()-interval '30 hours','pending','approved' from generate_series(1,17) number;
      insert into order_items values ('${uuid(1)}',null),('${uuid(2)}',0);
      update orders set ledger_progress='{"status":"shipped","doc":"Doc-2","invoice":"signed"}',status='shipped' where id='${uuid(2)}';
      update orders set parent_reviewed_at=now() where id='${uuid(3)}';
      update orders set status='cancelled' where id='${uuid(4)}';
      update orders set parent_review='pending' where id='${uuid(5)}';
      update orders set status='accounted' where id='${uuid(6)}';
      update orders set ledger_progress='{"invoice":"void","status":"shipped"}' where id='${uuid(7)}';
      update orders set ledger_progress='{"invoice":"rejected","cancelled_by":"staff"}' where id='${uuid(8)}';
      insert into order_sync_outbox values ('${uuid(9)}','failed',null,false),
        ('${uuid(10)}','received',now()-interval '25 hours',false),
        ('${uuid(11)}','received',now(),true);`,
    )
    await database.exec(await readFile('supabase/migrations/20261225000006_order_exceptions.sql', 'utf8'))
    const login = (user: number) => database.exec(`set role authenticated; set test.user_id='${uuid(user)}';`)
    const snapshot = async (revision: number, state: string, day = 20) =>
      (
        await database.query<{ result: boolean }>('select save_order_invoice_state($1,$2,$3,$4,$5) result', [
          uuid(2),
          'Doc-2',
          revision,
          state,
          '2026-12-' + day,
        ])
      ).rows[0]!.result
    const list = async (args = '') =>
      (
        await database.query<{
          result: {
            total: number
            count: number
            mine: number
            staff: { name: string }[]
            rows: { reason: string; owner_id: string | null; version: number; history: unknown[] }[]
          }
        }>('select workspace_exceptions(' + args + ') result')
      ).rows[0]!.result
    const assign = (recipient: number, version: number, issue = 'price') =>
      database.query('select assign_order_exception($1,$2,$3,$4)', [uuid(1), issue, version, uuid(recipient)])
    await database.exec('set role anon')
    await expect(list()).rejects.toThrow()
    await database.exec('set role service_role')
    expect(await snapshot(3, 'rejected')).toBe(true)
    expect(await snapshot(2, 'signed', 21)).toBe(false)
    expect(await snapshot(3, 'signed', 19)).toBe(false)
    expect(await snapshot(3, 'signed')).toBe(false)
    for (const invalid of [4, 5, 6]) {
      await login(invalid)
      await expect(list()).rejects.toThrow()
      await expect(assign(2, 0)).rejects.toThrow()
    }
    await login(2)
    await expect(database.query('select * from staff_access.order_handoffs')).rejects.toThrow()
    await expect(snapshot(4, 'signed', 22)).rejects.toThrow()
    const summary = await list('p_summary=>true')
    expect(summary).toMatchObject({ count: 13, rows: [], staff: [] })
    const first = await list()
    expect(first.staff.map((person) => person.name)).toEqual(['Accounts', 'Clerk', 'Manager'])
    expect(first.rows).toHaveLength(8)
    expect((await list('p_page=>1')).rows).toHaveLength(5)
    for (const reason of ['price', 'shipping', 'failed', 'conflict', 'receipt', 'void', 'rejected']) {
      expect((await list(`p_reason=>'${reason}'`)).total).toBe(1)
    }
    await expect(assign(3, 0)).rejects.toThrow()
    await expect(assign(2, 0, 'shipping')).rejects.toThrow('EXCEPTION_CHANGED')
    await assign(2, 0)
    const claimed = (await list("'mine'")).rows[0]!
    expect(claimed.owner_id).toBe(uuid(2))
    await login(3)
    await expect(assign(3, 0)).rejects.toThrow('EXCEPTION_CHANGED')
    await expect(assign(3, claimed.version)).rejects.toThrow()
    await login(2)
    await expect(assign(5, claimed.version)).rejects.toThrow()
    await assign(3, claimed.version)
    await login(3)
    expect((await list("'mine'")).rows[0]!.history).toHaveLength(2)
    await database.exec('reset role')
    expect((await database.query('select user_id,link from notifications')).rows).toEqual([
      { user_id: uuid(3), link: '/orders/' + uuid(1) },
    ])
    await database.exec(`update users set staff_disabled=true where id='${uuid(3)}'`)
    await login(2)
    const reopened = (await list("'open','price'")).rows[0]!
    expect(reopened.owner_id).toBeNull()
    await assign(2, reopened.version)
    await database.exec('reset role;update order_items set unit_price=5;set role service_role')
    expect(await snapshot(4, 'signed', 22)).toBe(true)
    await login(1)
    expect((await list("p_reason=>'rejected'")).total).toBe(0)
    expect((await list("p_reason=>'price'")).total).toBe(0)
    await expect(assign(1, reopened.version)).rejects.toThrow('EXCEPTION_CHANGED')
  } finally {
    await database.close()
  }
}, 20000)

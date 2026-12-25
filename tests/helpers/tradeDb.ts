import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
export const key = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
export async function tradeDb() {
  const db = new PGlite()
  await db.exec(`create role authenticated;create role anon;create schema auth;
 create function auth.uid() returns uuid language sql as $$select current_setting('app.uid',true)::uuid$$;
 create table accounts(id uuid primary key,parent_id uuid,status text default 'active',account_name text default 'Branch',legacy_retired_at timestamptz,uzi_erp_archived boolean default false);
 create table users(id uuid primary key,account_id uuid,role text,staff_disabled boolean default false,staff_permissions text[],is_super_admin boolean default false);
 insert into accounts(id,parent_id)values('${key(11)}',null),('${key(12)}',null),('${key(13)}','${key(11)}');
 insert into users(id,account_id,role)values('${key(1)}','${key(11)}','customer'),('${key(2)}','${key(12)}','customer'),('${key(3)}','${key(13)}','customer'),('${key(4)}',null,'admin'),('${key(5)}','${key(12)}','fin_customer'),('${key(6)}',null,'guest');
 `)
  await db.exec(await readFile('supabase/migrations/20261224173502_trade_workspace.sql', 'utf8'))
  async function rpc(n: number, name: string, a: any) {
    return db.transaction(async (tx) => {
      await tx.exec(n ? `set local role authenticated;set local app.uid='${key(n)}';` : 'set local role anon')
      const out =
        name === 'trade_book'
          ? await tx.query('select trade_book($1,$2,$3) as r', [a.k, a.op, JSON.stringify(a.arg)])
          : await tx.query('select trade_view($1,$2,$3) as r', [a.t, a.code, a.reply])
      return (out.rows[0] as any).r
    })
  }
  return { db, rpc }
}

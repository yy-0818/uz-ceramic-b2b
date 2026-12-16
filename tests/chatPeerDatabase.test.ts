// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
it('only exposes the active counterpart inside the signed-in member’s account', async () => {
  const db = new PGlite()
  const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
  try {
    await db.exec(`
create role authenticated; create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '${id(1)}'::uuid $$;
create function current_user_role() returns text language sql as $$select 'fin_customer'::text$$;
create function current_account_id() returns uuid language sql as $$select '${id(2)}'::uuid$$;
create function is_chat_staff() returns boolean language sql as $$select false$$;
create function is_chat_member_of(uuid) returns boolean language sql as $$select $1 <> '${id(7)}'::uuid$$;
create table accounts(id uuid,parent_id uuid);
insert into accounts values ('${id(2)}','${id(3)}');
create table users(id uuid,role text,full_name text,staff_disabled boolean);
insert into users values ('${id(4)}','admin','Operator',false);
create table chat_conversations(id uuid,account_id uuid,assigned_to uuid);
insert into chat_conversations values ('${id(5)}','${id(3)}','${id(4)}'),('${id(6)}','${id(9)}','${id(4)}'),('${id(7)}','${id(3)}','${id(4)}');
create table chat_messages(conversation_id uuid,sender_id uuid,message_type text,created_at timestamptz,deleted_at timestamptz);
create table chat_conversation_members(conversation_id uuid,user_id uuid,left_at timestamptz,member_type text);
insert into chat_conversation_members select id,assigned_to,null,'staff' from chat_conversations;
`)
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261216112500_chat_peer_names.sql', import.meta.url), 'utf8'),
    )
    const query = () => db.query('select * from rpc_chat_peer_names($1::uuid[])', [[id(5), id(6), id(7)]])
    await db.exec('set role authenticated')
    expect((await query()).rows).toEqual([{ conversation_id: id(5), peer_name: 'Operator' }])
    await expect(db.query('select * from users')).rejects.toThrow(/permission denied/)
    await db.exec('reset role; update users set staff_disabled=true; set role authenticated')
    expect((await query()).rows).toEqual([])
    await db.exec('reset role; set role anon')
    await expect(query()).rejects.toThrow(/permission denied/)
  } finally {
    await db.close()
  }
}, 15000)

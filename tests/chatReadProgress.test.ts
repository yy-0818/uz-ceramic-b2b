// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

it('keeps both inboxes and the notification badge at the furthest read message', async () => {
  const db = new PGlite()
  const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
  try {
    await db.exec(`
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${id(1)}'::uuid$$;
 create function current_user_role() returns text language sql as $$select 'admin'::text$$;
 create function staff_catalog_only() returns boolean language sql as $$select false$$;
 create function is_chat_staff() returns boolean language sql as $$select true$$;
 create table chat_conversation_members(id uuid,conversation_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz,last_read_message_id uuid,left_at timestamptz);
 create table chat_messages(id uuid,conversation_id uuid,sender_id uuid,created_at timestamptz,deleted_at timestamptz,body text);
 create table chat_message_recipients(message_id uuid,user_id uuid,read_at timestamptz,primary key(message_id,user_id));
 create table notifications(user_id uuid,kind text,read_at timestamptz,payload jsonb);
 create table chat_conversations(id uuid,account_id uuid,subject_order_id uuid,assigned_to uuid,status varchar,last_message_at timestamptz,created_at timestamptz,updated_at timestamptz);
 create table accounts(id uuid,account_name text,company_name text);
 create table orders(id uuid,order_no text);
 create table users(id uuid,full_name text);
 insert into chat_conversations(id,status) values ('${id(2)}','open');
 insert into chat_conversation_members values ('${id(3)}','${id(2)}','${id(1)}','2026-01-01',now(),'${id(99)}',null);
 insert into chat_messages(id,conversation_id,sender_id,created_at) values
 ('${id(99)}','${id(2)}','${id(4)}','2026-01-02'),
 ('${id(90)}','${id(2)}','${id(4)}','2026-01-03'),
 ('${id(5)}','${id(2)}','${id(4)}','2026-01-04'),
 ('${id(6)}','${id(2)}','${id(4)}','2026-01-04');
 insert into chat_message_recipients values ('${id(90)}','${id(1)}',now());
 insert into notifications select '${id(1)}','chat_message',null,jsonb_build_object('conversation_id',conversation_id,'message_id',id) from chat_messages;
 insert into notifications values ('${id(1)}','order_status',null,'{}');
 `)
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261216115837_chat_read_progress.sql', import.meta.url), 'utf8'),
    )
    const verify = async (n: number, cursor: number) => {
      const { rows } = await db.query(`select unread_count::int as customer,unread_for_me::int as staff,
 (select count(*)::int from notifications where read_at is null) as bell,
 (select last_read_message_id from chat_conversation_members) as cursor
 from rpc_chat_unread_counts(array['${id(2)}'::uuid]) cross join rpc_chat_admin_list_conversations()`)
      expect(rows).toEqual([{ customer: n, staff: n, bell: n + 1, cursor: id(cursor) }])
    }
    const mark = (n: number) => db.query('select rpc_chat_mark_read($1,$2)', [id(2), id(n)])
    await verify(2, 90)
    await mark(5)
    await verify(1, 5)
    await mark(99)
    await verify(1, 5)
    await mark(6)
    await mark(6)
    await verify(0, 6)
    await expect(db.query('select rpc_chat_mark_read($1,$2)', [id(8), id(5)])).rejects.toThrow(
      'Active membership required',
    )
  } finally {
    await db.close()
  }
}, 15000)

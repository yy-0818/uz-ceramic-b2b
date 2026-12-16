import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
export const uid = (i: number) => '00000000-0000-0000-0000-' + String(i).padStart(12, '0')
export async function fixture() {
  const db = new PGlite()
  await db.exec(`
create role anon; create role authenticated; create schema auth; create schema storage;
create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
create publication supabase_realtime;
create function auth.uid() returns uuid language sql stable as $$select current_setting('im.actor')::uuid$$;
create table accounts(id uuid,user_id uuid,parent_id uuid,account_name text,status text default 'active',legacy_retired_at timestamptz,uzi_erp_archived boolean default false);
create table users(id uuid,account_id uuid,full_name text,role text,staff_disabled boolean default false);
create function current_user_role() returns text language sql stable as $$select role from public.users where id=auth.uid()$$;
create function current_account_id() returns uuid language sql stable as $$select account_id from public.users where id=auth.uid()$$;
create function is_chat_staff() returns boolean language sql stable as $$select public.current_user_role()='admin'$$;
create function staff_catalog_only() returns boolean language sql stable as $$select public.current_user_role()='guest'$$;
create table orders(id uuid,order_no text,account_id uuid,sub_account_id uuid,parent_review text default 'pending');
create table chat_conversations(id uuid,account_id uuid,subject_order_id uuid);
create table chat_messages(id uuid,conversation_id uuid,sender_id uuid,body text,created_at timestamptz default now(),message_type text default 'text',message_kind text default 'text',deleted_at timestamptz,reply_to_id uuid);
create table chat_message_metadata(message_id uuid,payload jsonb);
create table chat_message_attachments(message_id uuid,storage_path text);
create table chat_conversation_members(conversation_id uuid,user_id uuid,left_at timestamptz,last_read_message_id uuid);
create table notifications(user_id uuid,kind text,read_at timestamptz,payload jsonb);
${['Parent', 'Child', 'Sibling', 'Other', 'Alice', 'Bob', 'Restricted', 'Carol']
  .map(
    (n, i) => `
insert into accounts(id,parent_id,account_name) values('${uid(i + 1)}',${[1, 2].includes(i) ? "'" + uid(1) + "'" : 'null'},'${n}');
insert into users(id,account_id,full_name,role) values('${uid(i + 1)}','${uid(i + 1)}','${n}','${i < 4 ? 'customer' : i === 6 ? 'guest' : 'admin'}');`,
  )
  .join('')}
update accounts set user_id=id;
insert into orders values('${uid(20)}','PO101','${uid(1)}','${uid(2)}');
insert into chat_conversations values('${uid(11)}','${uid(1)}',null),('${uid(12)}','${uid(1)}','${uid(20)}');
insert into chat_conversation_members(conversation_id,user_id) values('${uid(12)}','${uid(2)}');
insert into chat_messages(id,conversation_id,sender_id,body) values('${uid(13)}','${uid(11)}','${uid(5)}','parent only'),('${uid(14)}','${uid(12)}','${uid(5)}','old order');
`)
  await db.exec(await readFile('supabase/migrations/20261216140000_messaging.sql', 'utf8'))
  return db
}

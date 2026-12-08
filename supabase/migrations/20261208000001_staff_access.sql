alter table public.users
  add column is_super_admin boolean not null default false,
  add column staff_disabled boolean not null default false,
  add constraint users_super_admin_role_check check (not is_super_admin or (role = 'admin' and not staff_disabled));

create unique index users_one_super_admin on public.users (is_super_admin) where is_super_admin;

alter table public.users drop constraint users_role_check;
alter table public.users add constraint users_role_check
  check (role in ('admin', 'guest', 'checker', 'warehouse', 'finance', 'customer', 'fin_customer'));

-- Match the selected operator against both the profile name and the known ID prefix.
update public.users set is_super_admin = true
where role = 'admin' and full_name = '袁凯' and id::text like 'b508fe0a%';

do $$
begin
  if exists (select 1 from public.users where role = 'admin')
    and not exists (select 1 from public.users where is_super_admin) then
    raise exception 'Verify the designated super administrator before applying the staff access migration';
  end if;
end;
$$;

-- The existing order clerk moves to the regular administrator role.
update public.users set role = 'admin'
where role = 'checker' and full_name = '马益' and regexp_replace(phone, '[^0-9]', '', 'g') = '998507349922';

-- Revoke access while retaining IDs referenced by order and chat history.
update public.users u set staff_disabled = true
from auth.users a
where a.id = u.id and u.role = 'admin'
  and lower(a.email) in ('goc_test_1785347549369@example.com', 'admin@vip.com');

update auth.users a set banned_until = 'infinity'::timestamptz
from public.users u where u.id = a.id and u.staff_disabled;

create or replace function public.current_user_role()
returns varchar language sql stable security definer set search_path = '' as $$
  select u.role from public.users u join public.accounts a on a.id = u.account_id
  where u.id = auth.uid() and a.legacy_retired_at is null and not u.staff_disabled
    and u.role in ('admin', 'customer', 'fin_customer');
$$;

create or replace function public.current_account_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select u.account_id from public.users u join public.accounts a on a.id = u.account_id
  where u.id = auth.uid() and a.legacy_retired_at is null and not u.staff_disabled
    and u.role in ('admin', 'customer', 'fin_customer');
$$;

create function public.is_catalog_guest()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users u where u.id = auth.uid() and u.role = 'guest' and not u.staff_disabled
  );
$$;

create function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users u where u.id = auth.uid() and u.is_super_admin and not u.staff_disabled
  );
$$;

drop policy users_require_live_identity on public.users;
create policy users_require_live_identity on public.users as restrictive for all to authenticated
  using (public.current_user_role() is not null or (id = auth.uid() and public.is_catalog_guest()))
  with check (public.current_user_role() is not null);

drop policy users_admin_all on public.users;
create policy users_admin_all on public.users for all
  using (public.is_admin() and (public.is_super_admin() or role in ('customer', 'fin_customer')))
  with check (public.is_admin() and (public.is_super_admin() or role in ('customer', 'fin_customer')));

create policy users_protect_staff on public.users as restrictive for select to authenticated using (
  id = auth.uid() or public.is_super_admin() or role in ('customer', 'fin_customer')
);

-- Self-service profile edits must never alter the account or authorization fields.
create function public.protect_user_access_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.is_super_admin()
     and (new.role, new.account_id, new.is_super_admin, new.staff_disabled)
         is distinct from (old.role, old.account_id, old.is_super_admin, old.staff_disabled)
     and (old.id = auth.uid() or old.role not in ('customer', 'fin_customer')
          or new.role not in ('customer', 'fin_customer') or not public.is_admin()) then
    raise insufficient_privilege using message = 'Cannot change profile access fields';
  end if;
  return new;
end;
$$;

create trigger protect_user_access_fields before update on public.users
for each row execute function public.protect_user_access_fields();

drop policy products_read on public.products;
create policy products_read on public.products for select to authenticated using (
  public.is_admin() or public.is_catalog_guest() or public.customer_can_view_product(id, stock_group)
);

-- Staff transfers need the team directory, without exposing the staff management rows.
create function public.list_chat_team()
returns table (id uuid, full_name text, role varchar)
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name::text, u.role
  from public.users u
  where public.is_admin() and u.role = 'admin' and not u.staff_disabled
  order by u.full_name;
$$;
revoke all on function public.list_chat_team() from public, anon;
grant execute on function public.list_chat_team() to authenticated;

-- Only server-owned app metadata can provision staff. Customer invites still create their own profiles.
create or replace function public.fn_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  staff_role text := new.raw_app_meta_data->>'staff_role';
begin
  if staff_role in ('admin', 'guest') then
    insert into public.users (id, account_id, role, is_main, full_name, phone)
    values (new.id, '00000000-0000-0000-0000-000000000000', staff_role,
      false, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.raw_user_meta_data->>'phone');
  end if;
  return new;
end;
$$;

create function public.staff_catalog_only()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users u where u.id = auth.uid()
      and (u.staff_disabled or u.role in ('guest', 'checker', 'warehouse', 'finance'))
  );
$$;

-- Existing memberships and JWTs must not retain access after staff are demoted.
do $$
declare
  target record;
begin
  for target in
    select n.nspname, c.relname from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relrowsecurity and (
      (n.nspname = 'public' and c.relname not in ('users', 'products', 'stock_colors'))
      or (n.nspname = 'storage' and c.relname = 'objects')
    )
  loop
    execute format(
      'create policy staff_catalog_only on %I.%I as restrictive for all to authenticated
       using (not public.staff_catalog_only()) with check (not public.staff_catalog_only())',
      target.nspname, target.relname
    );
  end loop;
end;
$$;

create or replace function public.is_chat_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin();
$$;

create or replace function public.is_chat_member_of(conv_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.staff_catalog_only() and exists (
    select 1 from public.chat_conversation_members m
    where m.conversation_id = conv_id and m.user_id = auth.uid() and m.left_at is null
  );
$$;

-- Chat's security-definer procedures bypass table RLS. Protect their writes
-- even when callers still appear in historical conversation membership.
create function public.enforce_staff_catalog_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.staff_catalog_only() then
    raise insufficient_privilege using message = 'Staff access is limited to the product catalog';
  end if;
  return null;
end;
$$;

create trigger chat_members_staff_access before insert or update or delete on public.chat_conversation_members
for each statement execute function public.enforce_staff_catalog_only();
create trigger chat_messages_staff_access before insert or update or delete on public.chat_messages
for each statement execute function public.enforce_staff_catalog_only();
create trigger chat_receipts_staff_access before insert or update or delete on public.chat_message_recipients
for each statement execute function public.enforce_staff_catalog_only();
create trigger chat_conversations_staff_access before insert or update or delete on public.chat_conversations
for each statement execute function public.enforce_staff_catalog_only();

create or replace view public.v_customer_product_visibility as
select ap.account_id, ap.product_id, ap.is_visible, ap.stock_level_1, ap.stock_level_2, cgm.customer_group
from public.account_products ap
left join public.customer_group_mappings cgm on cgm.account_id = ap.account_id
where ap.is_visible = true and not public.staff_catalog_only();

create function public.set_staff_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise insufficient_privilege using message = 'Super administrator required';
  end if;
  if p_role is null or p_role not in ('admin', 'guest') then
    raise invalid_parameter_value using message = 'Invalid staff role';
  end if;
  update public.users set role = p_role
  where id = p_user_id and role in ('admin', 'guest', 'checker', 'warehouse', 'finance') and not is_super_admin and not staff_disabled;
  if not found then
    raise invalid_parameter_value using message = 'Staff account cannot be changed';
  end if;
end;
$$;
revoke all on function public.set_staff_role(uuid, text) from public, anon;
grant execute on function public.set_staff_role(uuid, text) to authenticated;

create or replace function public.rpc_chat_unread_counts(
  p_conversation_ids uuid[]
)
returns table(conversation_id uuid, unread_count bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if public.staff_catalog_only() then
    raise insufficient_privilege using message = 'Staff access is limited to the product catalog';
  end if;
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  return query
  select
    c.id as conversation_id,
    count(m.id) as unread_count
  from public.chat_conversations c
  join public.chat_conversation_members mem
    on mem.conversation_id = c.id
    and mem.user_id = v_uid
    and mem.left_at is null
  left join lateral (
    select last_msg.id, last_msg.created_at
    from public.chat_messages last_msg
    where last_msg.conversation_id = c.id
      and last_msg.sender_id <> v_uid
      and last_msg.deleted_at is null
      -- cutoff: 用户已读位点 (优先 last_read_at, fallback last_read_message_id 对应消息的 created_at)
      and last_msg.created_at > coalesce(mem.last_read_at, '1970-01-01 00:00:00+00'::timestamptz)
      and last_msg.created_at > mem.joined_at
      -- last_read_message_id 作为额外 cutoff (如果 last_read_at 缺失但 last_read_message_id 存在)
      and (
        mem.last_read_message_id is null
        or last_msg.created_at > coalesce(
          (select created_at from public.chat_messages where id = mem.last_read_message_id limit 1),
          '1970-01-01 00:00:00+00'::timestamptz
        )
      )
    order by last_msg.created_at desc, last_msg.id desc
    limit 1000
  ) m on true
  where c.id = any(p_conversation_ids)
  group by c.id;

  -- 不需要 (v_uid check) 后再 select auth.uid(), 已 declare
end;
$$;

comment on function public.rpc_chat_unread_counts(uuid[]) is
  '返回传入会话 id 列表中, 当前用户未读消息数 (精确化位点比较)';

-- 测试权限: 仅成员可调用 (function 默认 SECURITY DEFINER, 但仍然通过 auth.uid 验证)

create or replace function public.rpc_chat_search_messages(
  p_keyword text,
  p_account_id uuid default null,
  p_limit int default 50
)
returns table (
  message_id uuid,
  conversation_id uuid,
  sender_id uuid,
  sender_name text,
  body text,
  message_kind varchar,
  created_at timestamptz,
  account_id uuid,
  account_name text,
  order_no text
)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_normalized text;
begin
  if public.staff_catalog_only() then
    raise insufficient_privilege using message = 'Staff access is limited to the product catalog';
  end if;
  if v_uid is null then raise exception 'unauthenticated'; end if;

  select role into v_role from public.users where id = v_uid;
  v_normalized := trim(coalesce(p_keyword, ''));
  if v_normalized = '' then
    return;
  end if;

  return query
    select
      m.id, m.conversation_id, m.sender_id,
      coalesce(us.full_name, '—')::text,
      m.body::text,
      m.message_kind,
      m.created_at,
      c.account_id,
      coalesce(a.account_name, '—')::text,
      o.order_no::text
    from public.chat_messages m
    join public.chat_conversations c on c.id = m.conversation_id
    left join public.users us on us.id = m.sender_id
    left join public.accounts a on a.id = c.account_id
    left join public.orders o on o.id = c.subject_order_id
    where m.deleted_at is null
      and (
        m.body ilike '%' || v_normalized || '%'
        or o.order_no ilike '%' || v_normalized || '%'
        or a.account_name ilike '%' || v_normalized || '%'
      )
      and (p_account_id is null or c.account_id = p_account_id)
      and (
        -- staff 全看
        v_role in ('admin','checker','finance','warehouse')
        -- customer: 成员限定
        or public.is_chat_member_of(m.conversation_id)
      )
    order by m.created_at desc
    limit p_limit;
end $$;

-- Account management remains available, but only the owner can modify the
-- internal account that owns staff profiles and their foreign keys.
create policy accounts_protect_staff_update on public.accounts as restrictive
for update to authenticated using (
  id <> '00000000-0000-0000-0000-000000000000' or public.is_super_admin()
) with check (
  id <> '00000000-0000-0000-0000-000000000000' or public.is_super_admin()
);
create policy accounts_protect_staff_delete on public.accounts as restrictive
for delete to authenticated using (
  id <> '00000000-0000-0000-0000-000000000000' or public.is_super_admin()
);

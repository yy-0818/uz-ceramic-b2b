-- Keep invitation identity binding atomic, and retain the ERP customer key on
-- each order independently from mutable display snapshots.

alter table public.customer_invites
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;
create unique index if not exists uq_accounts_user_id
  on public.accounts(user_id) where user_id is not null;

comment on column public.customer_invites.auth_user_id is
  'Auth user reserved for this invitation; makes completion retries idempotent.';

drop policy if exists cust_invites_select_token on public.customer_invites;
create or replace function public.get_customer_invite_info(p_token text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public as $$
  select jsonb_build_object('account_id', a.id, 'expires_at', i.expires_at, 'login_email', a.login_email)
  from public.customer_invites i join public.accounts a on a.id = i.account_id
  where i.token = p_token and i.status = 'pending' and i.used_at is null and i.expires_at > now()
    and a.parent_id is null and a.status = 'active' and not a.uzi_erp_archived
    and nullif(btrim(a.login_email), '') is not null;
$$;
revoke all on function public.get_customer_invite_info(text) from public;
grant execute on function public.get_customer_invite_info(text) to anon, authenticated, service_role;

create table public.customer_invite_auth_attempts (
  invite_id uuid primary key references public.customer_invites(id) on delete cascade,
  creation_key uuid not null default gen_random_uuid(),
  login_email text not null,
  created_at timestamptz not null default now()
);
alter table public.customer_invite_auth_attempts enable row level security;
revoke all on public.customer_invite_auth_attempts from public, anon, authenticated;
grant select, insert on public.customer_invite_auth_attempts to service_role;

create or replace function public.prepare_customer_invite(p_invite_id uuid, p_login_email text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  attempt_row public.customer_invite_auth_attempts;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception '邀请绑定仅允许服务端执行'; end if;
  if p_invite_id is null or nullif(btrim(p_login_email), '') is null then raise exception '邀请绑定参数无效'; end if;
  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found or invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期、已使用或已作废';
  end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.parent_id is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户主账号不可用';
  end if;
  if lower(btrim(coalesce(account_row.login_email, ''))) <> lower(btrim(p_login_email)) then
    raise exception '邀请邮箱与客户主账号设置不一致';
  end if;
  if account_row.user_id is not null and account_row.user_id is distinct from invite_row.auth_user_id then
    raise exception '客户主账号已绑定其他登录账号';
  end if;
  insert into public.customer_invite_auth_attempts(invite_id, login_email)
    values (p_invite_id, lower(btrim(p_login_email))) on conflict(invite_id) do nothing;
  select * into attempt_row from public.customer_invite_auth_attempts where invite_id = p_invite_id;
  if attempt_row.login_email <> lower(btrim(p_login_email)) then
    raise exception '邀请邮箱已变化，请管理员重新生成邀请';
  end if;
  return jsonb_build_object('creation_key', attempt_row.creation_key, 'auth_user_id', invite_row.auth_user_id);
end;
$$;
revoke all on function public.prepare_customer_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.prepare_customer_invite(uuid, text) to service_role;

create or replace function public.claim_customer_invite_user(
  p_invite_id uuid,
  p_user_id uuid,
  p_login_email text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  auth_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception '邀请绑定仅允许服务端执行';
  end if;
  if p_invite_id is null or p_user_id is null or nullif(btrim(p_login_email), '') is null then
    raise exception '邀请绑定参数无效';
  end if;

  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found then raise exception '邀请不存在'; end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.parent_id is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户主账号不可用';
  end if;
  if lower(btrim(coalesce(account_row.login_email, ''))) <> lower(btrim(p_login_email)) then
    raise exception '邀请邮箱与客户主账号设置不一致';
  end if;
  select lower(btrim(email)) into auth_email from auth.users where id = p_user_id;
  if auth_email is null or auth_email <> lower(btrim(p_login_email)) then
    raise exception '登录账号邮箱与邀请邮箱不一致';
  end if;
  if invite_row.status = 'used' then
    if invite_row.used_by = p_user_id and account_row.user_id = p_user_id
      and invite_row.auth_user_id = p_user_id and exists (
        select 1 from public.users u where u.id = p_user_id and u.account_id = account_row.id and u.role = 'customer' and u.is_main
      ) then
      return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
    end if;
    raise exception '邀请已由其他账号使用';
  end if;
  if invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期或已作废';
  end if;
  if invite_row.auth_user_id is not null and invite_row.auth_user_id <> p_user_id then
    raise exception '邀请已绑定其他登录账号';
  end if;
  if account_row.user_id is not null and account_row.user_id <> p_user_id then
    raise exception '客户主账号已绑定其他登录账号';
  end if;
  if exists (select 1 from public.accounts a where a.user_id = p_user_id and a.id <> account_row.id) then
    raise exception '该登录账号已绑定其他客户';
  end if;
  if exists (
    select 1 from public.users u
    where u.id = p_user_id and (u.account_id is distinct from account_row.id or u.role is distinct from 'customer')
  ) then
    raise exception '该登录账号已属于其他业务账号';
  end if;

  update public.customer_invites set auth_user_id = p_user_id where id = invite_row.id;
  return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'claimed');
end;
$$;

create or replace function public.complete_customer_invite_binding(
  p_invite_id uuid,
  p_user_id uuid,
  p_login_email text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  auth_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception '邀请绑定仅允许服务端执行';
  end if;
  if p_invite_id is null or p_user_id is null or nullif(btrim(p_login_email), '') is null then
    raise exception '邀请绑定参数无效';
  end if;
  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found then raise exception '邀请不存在'; end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.parent_id is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户主账号不可用';
  end if;
  if lower(btrim(coalesce(account_row.login_email, ''))) <> lower(btrim(coalesce(p_login_email, ''))) then
    raise exception '邀请邮箱与客户主账号设置不一致';
  end if;
  select lower(btrim(email)) into auth_email from auth.users where id = p_user_id;
  if auth_email is null or auth_email <> lower(btrim(p_login_email)) then
    raise exception '登录账号邮箱与邀请邮箱不一致';
  end if;
  if invite_row.status = 'used' then
    if invite_row.used_by = p_user_id and account_row.user_id = p_user_id
      and invite_row.auth_user_id = p_user_id and exists (
        select 1 from public.users u where u.id = p_user_id and u.account_id = account_row.id and u.role = 'customer' and u.is_main
      ) then
      return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
    end if;
    raise exception '邀请已由其他账号使用';
  end if;
  if invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期或已作废';
  end if;
  if invite_row.auth_user_id is distinct from p_user_id then
    raise exception '邀请尚未预留给该登录账号';
  end if;
  if account_row.user_id is not null and account_row.user_id <> p_user_id then
    raise exception '客户主账号已绑定其他登录账号';
  end if;
  if exists (select 1 from public.accounts a where a.user_id = p_user_id and a.id <> account_row.id) then
    raise exception '该登录账号已绑定其他客户';
  end if;
  if exists (
    select 1 from public.users u
    where u.id = p_user_id and (u.account_id is distinct from account_row.id or u.role is distinct from 'customer')
  ) then
    raise exception '该登录账号已属于其他业务账号';
  end if;
  if exists (select 1 from public.users u where u.account_id = account_row.id and u.id <> p_user_id and u.is_main) then
    raise exception '客户主账号已有其他主登录账号';
  end if;

  update public.accounts set user_id = p_user_id where id = account_row.id;
  insert into public.users(id, account_id, role, is_main, full_name)
    values (p_user_id, account_row.id, 'customer', true, btrim(p_login_email))
    on conflict (id) do update set account_id = excluded.account_id,
      role = excluded.role, is_main = true, updated_at = now();
  update public.customer_invites set used_at = now(), used_by = p_user_id, status = 'used'
    where id = invite_row.id;
  return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
end;
$$;

revoke all on function public.claim_customer_invite_user(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_customer_invite_binding(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_customer_invite_user(uuid, uuid, text) to service_role;
grant execute on function public.complete_customer_invite_binding(uuid, uuid, text) to service_role;

alter table public.orders add column if not exists uzi_erp_customer_id uuid;
update public.orders o set uzi_erp_customer_id = coalesce(
  case when (o.customer_snapshot #>> '{sub_account,uzi_erp_customer_id}') ~*
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (o.customer_snapshot #>> '{sub_account,uzi_erp_customer_id}')::uuid end,
  (select a.uzi_erp_customer_id from public.accounts a where a.id = o.sub_account_id)
) where o.uzi_erp_customer_id is null;
create index if not exists idx_orders_uzi_erp_customer on public.orders(uzi_erp_customer_id);

create or replace function public.set_order_uzi_erp_customer_id()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  expected_customer_id uuid;
begin
  if tg_op = 'UPDATE' and old.uzi_erp_customer_id is not null then
    if new.uzi_erp_customer_id is distinct from old.uzi_erp_customer_id
      or new.account_id is distinct from old.account_id or new.sub_account_id is distinct from old.sub_account_id then
      raise exception '历史订单客户身份不可更改';
    end if;
    return new;
  end if;
  if new.sub_account_id is null then return new; end if;
  select a.uzi_erp_customer_id into expected_customer_id
    from public.accounts a
    where a.id = new.sub_account_id and a.parent_id = new.account_id;
  if expected_customer_id is null then return new; end if;
  if new.uzi_erp_customer_id is not null and new.uzi_erp_customer_id <> expected_customer_id then
    raise exception '订单客户外部 ID 与子账号不匹配';
  end if;
  new.uzi_erp_customer_id := expected_customer_id;
  return new;
end;
$$;
drop trigger if exists trg_orders_uzi_erp_customer_id on public.orders;
create trigger trg_orders_uzi_erp_customer_id
  before insert or update of account_id, sub_account_id, uzi_erp_customer_id on public.orders
  for each row execute function public.set_order_uzi_erp_customer_id();
revoke all on function public.set_order_uzi_erp_customer_id() from public, anon, authenticated;

create table if not exists public.order_external_refs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  source_system text not null check (length(btrim(source_system)) between 1 and 64),
  external_order_id text not null check (length(btrim(external_order_id)) between 1 and 128),
  created_at timestamptz not null default now(),
  unique (source_system, external_order_id),
  unique (order_id, source_system)
);
comment on table public.order_external_refs is
  'Cross-system order identity map; unique source key makes external order imports idempotent.';
alter table public.order_external_refs enable row level security;
revoke all on public.order_external_refs from public, anon, authenticated;
grant select, insert, update, delete on public.order_external_refs to service_role;

create or replace function public.resolve_uzi_erp_accounts(p_customers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  category_row record;
  customer_row record;
  parent_uuid uuid;
  candidate_uuid uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception '客户身份同步仅允许服务端执行'; end if;
  if jsonb_typeof(p_customers) is distinct from 'array' then
    raise exception 'UziERP customer snapshot must be an array';
  end if;
  if jsonb_array_length(p_customers) = 0 then
    raise exception 'UziERP 返回空客户列表；为避免误归档，已停止身份同步';
  end if;
  if jsonb_array_length(p_customers) > 50000 then
    raise exception 'UziERP customer snapshot must contain at most 50000 customers';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_customers) c
    where jsonb_typeof(c->'is_active') is distinct from 'boolean'
      or jsonb_typeof(c->'account_level') is distinct from 'number'
  ) then
    raise exception 'Invalid UziERP customer status or account level';
  end if;

  -- Serialize identity reconciliation and ordinary account writes. Every change below rolls
  -- back together if validation, a constraint or a write fails.
  lock table public.accounts in share row exclusive mode;
  create temporary table uzi_live_source on commit drop as
    select id::uuid as erp_id, btrim(category) as category,
      btrim(customer_name) as name,
      case when coalesce(btrim(tax_number), '') in ('', '-', '0', '无') then '-' else btrim(tax_number) end as inn,
      case account_level when 1 then '1_public' when 2 then '2_cash' when 3 then '3_export' end as account_type,
      case when is_active then 'active' else 'inactive' end as status,
      null::uuid as account_id
    from jsonb_to_recordset(p_customers) as c(
      id text, category text, customer_name text, tax_number text,
      account_level integer, is_active boolean
    );
  if exists (
    select 1 from pg_temp.uzi_live_source
    where erp_id is null or category is null or category = '' or length(category) > 128
      or name is null or name = '' or length(name) > 128 or length(inn) > 32
      or account_type is null
  ) then
    raise exception 'Invalid or incomplete UziERP customer data';
  end if;
  if exists (select erp_id from pg_temp.uzi_live_source group by erp_id having count(*) > 1) then
    raise exception 'Duplicate UziERP customer IDs or names within a category';
  end if;

  -- Stable ERP identity survives both customer and category renames.
  update pg_temp.uzi_live_source s set account_id = a.id
    from public.accounts a where a.uzi_erp_customer_id = s.erp_id and a.parent_id is not null;
  create temporary table uzi_live_parents (
    category text primary key, account_id uuid not null unique
  ) on commit drop;
  for category_row in select distinct category from pg_temp.uzi_live_source order by category loop
    parent_uuid := null;
    select a.id into parent_uuid from public.accounts a
      where a.parent_id is null and coalesce(a.uzi_erp_category_key, a.account_name) = category_row.category
        and a.id <> '00000000-0000-0000-0000-000000000000'::uuid
      order by a.uzi_erp_archived, a.created_at, a.id limit 1;
    if parent_uuid is null then
      -- Reuse a renamed category only when the matching is unambiguous in both
      -- directions. Splits and merges use the target category instead.
      select min(a.parent_id::text)::uuid into candidate_uuid
        from pg_temp.uzi_live_source s join public.accounts a on a.id = s.account_id
        where s.category = category_row.category
        having count(distinct a.parent_id) = 1;
      if candidate_uuid is not null
        and candidate_uuid <> '00000000-0000-0000-0000-000000000000'::uuid
        and not exists (select 1 from pg_temp.uzi_live_parents where account_id = candidate_uuid)
        and not exists (
          select 1 from public.accounts p join pg_temp.uzi_live_source s on s.category = coalesce(p.uzi_erp_category_key, p.account_name)
          where p.id = candidate_uuid
        )
        and not exists (
          select 1 from pg_temp.uzi_live_source s join public.accounts a on a.id = s.account_id
          where a.parent_id = candidate_uuid and s.category <> category_row.category
        ) then
        parent_uuid := candidate_uuid;
      end if;
    end if;
    if parent_uuid is null then
      insert into public.accounts (
        parent_id, account_name, company_name, account_type, address,
        bank, bank_account, mfo, inn, director, status, balance, is_main
      ) values (
        null, 'ERP category ' || gen_random_uuid()::text, '-', '1_public', '-',
        '-', '-', '-', '-', '-', 'active', 0, false
      ) returning id into parent_uuid;
    else
      update public.accounts set uzi_erp_category_key = category_row.category, uzi_erp_archived = false
        where id = parent_uuid and (uzi_erp_category_key is distinct from category_row.category or uzi_erp_archived);
    end if;
    update public.accounts set uzi_erp_category_key = category_row.category where id = parent_uuid and uzi_erp_category_key is distinct from category_row.category;
    insert into pg_temp.uzi_live_parents values (category_row.category, parent_uuid);
  end loop;

  -- The resolved target, rather than the category text alone, determines
  -- whether a login's existing customer membership would change.
  if exists (
    select 1 from public.accounts bound
    where bound.parent_id is null
      and bound.id <> '00000000-0000-0000-0000-000000000000'::uuid
      and (bound.user_id is not null or nullif(btrim(bound.login_email), '') is not null
        or exists (select 1 from public.users u join public.accounts ua on ua.id = u.account_id
          where coalesce(ua.parent_id, ua.id) = bound.id))
      and (
        not exists (select 1 from pg_temp.uzi_live_parents target where target.account_id = bound.id)
        or exists (select 1 from public.accounts child
          where child.parent_id = bound.id and child.uzi_erp_customer_id is not null and not child.uzi_erp_archived
            and not exists (select 1 from pg_temp.uzi_live_source s
              join pg_temp.uzi_live_parents target using(category)
              where s.erp_id = child.uzi_erp_customer_id and target.account_id = bound.id))
        or exists (select 1 from pg_temp.uzi_live_source s
          join pg_temp.uzi_live_parents target using(category)
          where target.account_id = bound.id
            and not exists (select 1 from public.accounts child
              where child.id = s.account_id and child.parent_id = bound.id and not child.uzi_erp_archived))
      )
  ) then
    raise exception '登录客户组成员将发生变化；请管理员先确认登录范围，当前同步未应用';
  end if;

  -- Archive obsolete rows rather than deleting IDs referenced by orders/users.
  update public.accounts a set uzi_erp_archived = true
    where a.id <> '00000000-0000-0000-0000-000000000000'::uuid
      and not a.uzi_erp_archived
      and not exists (select 1 from pg_temp.uzi_live_parents p where p.account_id = a.id)
      and not exists (select 1 from pg_temp.uzi_live_source s where s.account_id = a.id);

  for customer_row in
    select s.*, p.account_id as target_parent_id
      from pg_temp.uzi_live_source s join pg_temp.uzi_live_parents p using (category)
  loop
    if customer_row.account_id is null then
      insert into public.accounts (
        parent_id, account_name, company_name, account_type, inn, status,
        uzi_erp_customer_id, uzi_erp_archived, address, bank, bank_account, mfo, director, balance, is_main
      ) values (
        customer_row.target_parent_id, 'ERP customer ' || customer_row.erp_id::text, '-', '1_public',
        '-', 'active', customer_row.erp_id, false,
        '-', '-', '-', '-', '-', 0, false
      );
    else
      update public.accounts set parent_id = customer_row.target_parent_id,
        uzi_erp_customer_id = customer_row.erp_id, uzi_erp_archived = false
        where id = customer_row.account_id and (
          parent_id is distinct from customer_row.target_parent_id
          or uzi_erp_customer_id is distinct from customer_row.erp_id or uzi_erp_archived
        );
    end if;
  end loop;

  return (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from public.accounts a
    where a.id <> '00000000-0000-0000-0000-000000000000'::uuid);
end;
$$;

revoke all on function public.resolve_uzi_erp_accounts(jsonb) from public, anon, authenticated;
revoke execute on function public.resolve_uzi_erp_accounts(jsonb) from service_role;

create table public.customer_identity_sync_state (
  singleton boolean primary key default true check(singleton),
  snapshot_started_at timestamptz not null default '-infinity'
);
insert into public.customer_identity_sync_state(singleton) values(true);
alter table public.customer_identity_sync_state enable row level security;
revoke all on public.customer_identity_sync_state from public, anon, authenticated;

create or replace function public.sync_uzi_erp_customer_identities(p_customers jsonb, p_started_at timestamptz)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  previous_started_at timestamptz;
  result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception '客户身份同步仅允许服务端执行'; end if;
  select snapshot_started_at into previous_started_at from public.customer_identity_sync_state where singleton for update;
  if p_started_at is null or p_started_at <= previous_started_at or p_started_at > clock_timestamp() + interval '1 minute' then
    raise exception '客户快照已过时，请重新同步' using errcode = '40001';
  end if;
  result := public.resolve_uzi_erp_accounts(p_customers);
  update public.customer_identity_sync_state set snapshot_started_at = p_started_at where singleton;
  return result;
end;
$$;
revoke all on function public.sync_uzi_erp_customer_identities(jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.sync_uzi_erp_customer_identities(jsonb,timestamptz) to service_role;

create or replace function public.create_live_customer_order(
  p_caller uuid, p_account uuid, p_sub uuid, p_items jsonb, p_remark text, p_snapshot jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
  caller_role text;
  caller_account uuid;
  selected_sub public.accounts%rowtype;
  selected_parent public.accounts%rowtype;
  created_order public.orders%rowtype;
  line record;
begin
  select role, account_id into caller_role, caller_account from public.users where id = p_caller;
  if caller_role is null or caller_role not in ('admin','checker','customer','fin_customer') then
    raise exception '无下单权限';
  end if;
  if caller_role in ('customer','fin_customer') and p_account is distinct from (
    select coalesce(parent_id, id) from public.accounts where id = caller_account
  ) then raise exception '无权为其他客户下单'; end if;
  select * into selected_parent from public.accounts
    where id = p_account and parent_id is null and not uzi_erp_archived and status = 'active' for share;
  if selected_parent.id is null or (p_snapshot #>> '{account,account_name}') is distinct from selected_parent.uzi_erp_category_key then
    raise exception '客户类别关联已变化，请重新选择';
  end if;
  select * into selected_sub from public.accounts
    where id = p_sub and parent_id = p_account and not uzi_erp_archived and status = 'active' for share;
  if selected_sub.id is null or selected_sub.uzi_erp_customer_id is null
    or (p_snapshot->'sub_account'->>'uzi_erp_customer_id')::uuid is distinct from selected_sub.uzi_erp_customer_id then
    raise exception '客户关联已变化，请重新选择';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0
    or jsonb_array_length(p_items) > 500 then raise exception '订单明细须为 1 至 500 行'; end if;
  insert into public.orders (order_no, account_id, sub_account_id, created_by, status, remark, customer_snapshot)
    values (public.fn_generate_order_no(), p_account, p_sub, p_caller, 'pending', p_remark, p_snapshot)
    returning * into created_order;
  for line in select * from jsonb_to_recordset(p_items) as i(product_id uuid, boxes integer, stock_level integer, color_code text) loop
    if line.boxes is null or line.boxes <= 0 or coalesce(line.stock_level, 1) not in (1,2) then
      raise exception '订单数量或库存等级不合法';
    end if;
    -- Match catalog visibility: an active stock-group mapping or an explicit
    -- product assignment permits ordering. Stock deduction stays unchanged.
    if not exists (select 1 from public.account_products ap
      where ap.account_id = p_account and ap.product_id = line.product_id and ap.is_visible)
      and not exists (select 1 from public.products p
        join public.customer_group_mappings m on m.customer_group = p.stock_group
        where p.id = line.product_id and m.account_id = p_account and m.is_active) then
      raise exception '商品未分配给当前客户';
    end if;
    insert into public.order_items (order_id, product_id, boxes, m2_per_box, stock_level, color_code)
      select created_order.id, p.id, line.boxes, p.conversion_rate, coalesce(line.stock_level, 1), line.color_code
      from public.products p where p.id = line.product_id;
    if not found then raise exception '商品不存在'; end if;
  end loop;
  return to_jsonb(created_order);
end;
$$;
revoke all on function public.create_live_customer_order(uuid,uuid,uuid,jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.create_live_customer_order(uuid,uuid,uuid,jsonb,text,jsonb) to service_role;

create or replace function public.fn_revoke_invite(inv_id uuid)
returns public.customer_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.customer_invites;
begin
  if not public.is_admin() then
    raise exception '仅管理员可作废邀请链接';
  end if;

  select * into rec from public.customer_invites where id = inv_id for update;
  if not found then
    raise exception '邀请不存在';
  end if;

  if rec.status = 'used' then
    raise exception '该邀请已被客户激活，无法作废';
  end if;

  update public.customer_invites
  set status = 'revoked'
  where id = inv_id
  returning * into rec;

  return rec;
end;
$$;


create or replace function public.fn_regenerate_invite(inv_id uuid)
returns public.customer_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  rec       public.customer_invites;
  new_token text;
  new_exp   timestamptz;
  new_rec   public.customer_invites;
begin
  if not public.is_admin() then
    raise exception '仅管理员可重新生成邀请';
  end if;

  select * into rec from public.customer_invites where id = inv_id for update;
  if not found then
    raise exception '邀请不存在';
  end if;

  if rec.status = 'used' then
    raise exception '该邀请已被客户激活，无法重新生成（请新建）';
  end if;

  -- 标记旧记录（不作删，保留历史）
  update public.customer_invites set status = 'revoked' where id = inv_id;

  new_token := encode(gen_random_bytes(32), 'hex');
  new_exp := now() + interval '7 days';

  insert into public.customer_invites (account_id, token, expires_at, created_by, created_by_name, status)
  values (rec.account_id, new_token, new_exp, rec.created_by, rec.created_by_name, 'pending')
  returning * into new_rec;

  return new_rec;
end;
$$;


notify pgrst, 'reload schema';

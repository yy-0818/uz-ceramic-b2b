-- One-time retirement explicitly authorized for the pre-ERP B2B customer data.
-- Preserve FK anchors and audit history; retired identities are never reconciled again.
alter table public.accounts add column if not exists legacy_retired_at timestamptz;
comment on column public.accounts.legacy_retired_at is
  'Permanent retirement of a pre-ERP B2B identity; excluded from live matching and authorization.';

create table public.legacy_customer_retirement_batches (
  id text primary key,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  stats jsonb not null default '{}'::jsonb
);
create table public.legacy_customer_accounts_backup (
  account_id uuid primary key,
  batch_id text not null references public.legacy_customer_retirement_batches(id),
  account_snapshot jsonb not null,
  user_snapshots jsonb not null,
  auth_identity_snapshots jsonb not null,
  invite_snapshots jsonb not null,
  stock_group_snapshots jsonb not null,
  product_allocation_snapshots jsonb not null,
  retired_at timestamptz not null default now()
);
alter table public.legacy_customer_retirement_batches enable row level security;
alter table public.legacy_customer_accounts_backup enable row level security;
revoke all on public.legacy_customer_retirement_batches, public.legacy_customer_accounts_backup from public, anon, authenticated;
grant select on public.legacy_customer_retirement_batches, public.legacy_customer_accounts_backup to service_role;

create or replace function public.retire_legacy_b2b_customer_accounts()
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  batch constant text := '20261206000002';
  result jsonb;
  affected integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception '旧客户库停用仅允许服务端执行'; end if;
  lock table public.accounts, public.users, public.customer_invites in share row exclusive mode;
  select stats into result from public.legacy_customer_retirement_batches where id = batch;
  if found then return result || jsonb_build_object('already_completed', true); end if;
  if exists (select 1 from public.users u join public.accounts a on a.id = u.account_id
    where a.id <> '00000000-0000-0000-0000-000000000000'::uuid and a.legacy_retired_at is null
      and u.role not in ('customer', 'fin_customer')) then
    raise exception '发现员工挂在客户身份下，已停止停用以保护员工账号';
  end if;
  insert into public.legacy_customer_retirement_batches(id) values(batch);
  insert into public.legacy_customer_accounts_backup(
    account_id,batch_id,account_snapshot,user_snapshots,auth_identity_snapshots,
    invite_snapshots,stock_group_snapshots,product_allocation_snapshots
  )
  select a.id,batch,to_jsonb(a),
    coalesce((select jsonb_agg(to_jsonb(u)) from public.users u where u.account_id=a.id),'[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('id',au.id,'email',au.email)) from auth.users au
      where au.id=a.user_id or exists(select 1 from public.users u where u.id=au.id and u.account_id=a.id and u.role in ('customer','fin_customer'))),'[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(i)) from public.customer_invites i where i.account_id=a.id),'[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(m)) from public.customer_group_mappings m where m.account_id=a.id),'[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(ap)) from public.account_products ap where ap.account_id=a.id),'[]'::jsonb)
  from public.accounts a where a.id<>'00000000-0000-0000-0000-000000000000'::uuid and a.legacy_retired_at is null;
  get diagnostics affected = row_count;
  -- Freeze any legacy order display that was never captured. Existing snapshots and UUIDs are immutable.
  update public.orders o set customer_snapshot=jsonb_build_object(
    'account',(select jsonb_build_object('account_name',a.account_name,'company_name',a.company_name) from public.accounts a where a.id=o.account_id),
    'sub_account',(select jsonb_build_object('id',a.id,'account_name',a.account_name,'inn',a.inn,'uzi_erp_customer_id',a.uzi_erp_customer_id) from public.accounts a where a.id=o.sub_account_id)
  ) where o.customer_snapshot is null and exists(select 1 from public.legacy_customer_accounts_backup b where b.account_id=o.account_id and b.batch_id=batch);
  update public.customer_invites i set status='revoked' where status <> 'used' and used_at is null
    and exists(select 1 from public.legacy_customer_accounts_backup b where b.account_id=i.account_id and b.batch_id=batch);
  -- No new customer inherits old product/stock authorization. Quantities remain intact for audit.
  update public.customer_group_mappings m set is_active=false where is_active
    and exists(select 1 from public.legacy_customer_accounts_backup b where b.account_id=m.account_id and b.batch_id=batch);
  update public.account_products ap set is_visible=false where is_visible
    and exists(select 1 from public.legacy_customer_accounts_backup b where b.account_id=ap.account_id and b.batch_id=batch);
  update public.accounts a set legacy_retired_at=now(),uzi_erp_archived=true,status='inactive',
    user_id=null,login_email=null,is_main=false,uzi_erp_customer_id=null,uzi_erp_category_key=null,
    account_name='Retired B2B customer ' || a.id::text,company_name='-',inn='-',address='-',bank='-',bank_account='-',mfo='-',director='-',
    contract_no=null,contract_date=null
    where exists(select 1 from public.legacy_customer_accounts_backup b where b.account_id=a.id and b.batch_id=batch);
  update public.customer_identity_sync_state set snapshot_started_at='-infinity' where singleton;
  result:=jsonb_build_object('batch',batch,'retired_accounts',affected,
    'retired_customer_logins',(select count(*) from public.users u join public.legacy_customer_accounts_backup b on b.account_id=u.account_id where b.batch_id=batch and u.role in ('customer','fin_customer')),
    'preserved_orders',(select count(*) from public.orders),
    'order_fingerprint',(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text,'[]')) from public.orders o));
  update public.legacy_customer_retirement_batches set completed_at=now(),stats=result where id=batch;
  return result;
end;
$$;
revoke all on function public.retire_legacy_b2b_customer_accounts() from public,anon,authenticated;
grant execute on function public.retire_legacy_b2b_customer_accounts() to service_role;

create or replace function public.guard_external_account_fields()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception '客户身份关联不可删除'; end if;
  if tg_op = 'INSERT' then raise exception '客户资料由 UziERP 提供，请在 UziERP 中维护'; end if;
  if old.legacy_retired_at is not null then raise exception '旧 B2B 客户身份已永久停用'; end if;
  if new.legacy_retired_at is distinct from old.legacy_retired_at then raise exception '客户身份停用状态仅允许服务端修改'; end if;
  if new.account_name is distinct from old.account_name
    or new.company_name is distinct from old.company_name or new.inn is distinct from old.inn
    or new.address is distinct from old.address or new.bank is distinct from old.bank
    or new.bank_account is distinct from old.bank_account or new.mfo is distinct from old.mfo
    or new.director is distinct from old.director or new.contract_no is distinct from old.contract_no
    or new.contract_date is distinct from old.contract_date
    or new.account_type is distinct from old.account_type or new.status is distinct from old.status
    or new.parent_id is distinct from old.parent_id
    or new.uzi_erp_customer_id is distinct from old.uzi_erp_customer_id
    or new.uzi_erp_category_key is distinct from old.uzi_erp_category_key
    or new.uzi_erp_archived is distinct from old.uzi_erp_archived then
    raise exception '客户资料由 UziERP 提供，请在 UziERP 中维护';
  end if;
  return new;
end;
$$;

-- Existing JWTs for a retired customer must not retain active account privileges.
create or replace function public.current_account_id()
returns uuid language sql stable security definer set search_path = pg_catalog,public as $$
  select u.account_id from public.users u join public.accounts a on a.id=u.account_id
  where u.id=auth.uid() and a.legacy_retired_at is null;
$$;
create or replace function public.current_user_role()
returns varchar language sql stable security definer set search_path = pg_catalog,public as $$
  select u.role from public.users u join public.accounts a on a.id=u.account_id
  where u.id=auth.uid() and a.legacy_retired_at is null;
$$;
-- Prevent a still-valid old JWT from moving its profile to an active account.
create policy users_require_live_identity on public.users as restrictive for all to authenticated
  using(public.current_user_role() is not null) with check(public.current_user_role() is not null);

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
    from public.accounts a where a.uzi_erp_customer_id = s.erp_id and a.parent_id is not null and a.legacy_retired_at is null;
  create temporary table uzi_live_parents (
    category text primary key, account_id uuid not null unique
  ) on commit drop;
  for category_row in select distinct category from pg_temp.uzi_live_source order by category loop
    parent_uuid := null;
    select a.id into parent_uuid from public.accounts a
      where a.parent_id is null and a.legacy_retired_at is null and coalesce(a.uzi_erp_category_key, a.account_name) = category_row.category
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
    where bound.parent_id is null and bound.legacy_retired_at is null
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
      and a.legacy_retired_at is null and not a.uzi_erp_archived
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
    where a.id <> '00000000-0000-0000-0000-000000000000'::uuid and a.legacy_retired_at is null);
end;
$$;

revoke all on function public.resolve_uzi_erp_accounts(jsonb) from public, anon, authenticated;
revoke execute on function public.resolve_uzi_erp_accounts(jsonb) from service_role;


-- Run once during migration under the service role; repeated calls never retire newly-created ERP identities.
select set_config('request.jwt.claim.role','service_role',true);
select public.retire_legacy_b2b_customer_accounts();
notify pgrst, 'reload schema';

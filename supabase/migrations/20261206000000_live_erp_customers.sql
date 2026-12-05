-- Only identity and authorization links live locally. Customer attributes are
-- projected from UziERP on every directory request, never copied by this RPC.
alter table public.accounts add column if not exists uzi_erp_category_key text;
drop index if exists public.uq_accounts_parent_name;
create unique index uq_accounts_parent_name on public.accounts(parent_id, account_name)
  where parent_id is not null and not uzi_erp_archived and uzi_erp_customer_id is null;

-- Freeze historical display data before identity reconciliation changes groups.
alter table public.orders add column if not exists customer_snapshot jsonb;
update public.orders o set customer_snapshot = jsonb_build_object(
  'account', (select jsonb_build_object('account_name', a.account_name, 'company_name', a.company_name) from public.accounts a where a.id = o.account_id),
  'sub_account', (select jsonb_build_object('id', a.id, 'account_name', a.account_name, 'inn', a.inn, 'uzi_erp_customer_id', a.uzi_erp_customer_id) from public.accounts a where a.id = o.sub_account_id)
) where customer_snapshot is null;

-- The deployment is pre-production: retire the old customer attribute copies.
-- Keep identity IDs, login bindings and order snapshots; no test order is deleted.
update public.accounts set uzi_erp_category_key = account_name
where parent_id is null and id <> '00000000-0000-0000-0000-000000000000'::uuid;
update public.accounts set
  account_name = case when parent_id is null then 'ERP category ' || id::text
    else 'ERP customer ' || coalesce(uzi_erp_customer_id, id)::text end,
  company_name = '-', inn = '-', address = '-', bank = '-', bank_account = '-', mfo = '-', director = '-',
  account_type = '1_public', status = 'active', contract_no = null, contract_date = null
where id <> '00000000-0000-0000-0000-000000000000'::uuid;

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
  if jsonb_typeof(p_customers) is distinct from 'array' then
    raise exception 'UziERP customer snapshot must be an array';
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
grant execute on function public.resolve_uzi_erp_accounts(jsonb) to service_role;

-- All new orders validate the live customer in the Edge Function and commit
-- header + lines atomically. Inventory remains on its existing local workflow.
create or replace function public.create_live_customer_order(
  p_caller uuid, p_account uuid, p_sub uuid, p_items jsonb, p_remark text, p_snapshot jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
  caller_role text;
  caller_account uuid;
  selected_sub public.accounts%rowtype;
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
  select * into selected_sub from public.accounts where id = p_sub and parent_id = p_account and not uzi_erp_archived;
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
-- Clients must go through live validation; all other order permissions stay intact.
revoke insert on public.orders, public.order_items from authenticated;

-- Keep customer master fields read-only in B2B. Login, contact selection and
-- inventory permissions are still maintained by the platform.
create or replace function public.guard_external_account_fields()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception '客户身份关联不可删除'; end if;
  if tg_op = 'INSERT' then raise exception '客户资料由 UziERP 提供，请在 UziERP 中维护'; end if;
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
-- Resolver uses service role JWT, as do account creation/invitation functions.
create trigger guard_external_account_fields before insert or update or delete on public.accounts
  for each row execute function public.guard_external_account_fields();

create or replace function public.set_customer_main_contact(p_parent uuid, p_sub uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if not exists(select 1 from public.accounts where id = p_sub and parent_id = p_parent and not uzi_erp_archived) then
    raise exception '客户关联不存在';
  end if;
  perform 1 from public.accounts where id = p_parent for update;
  update public.accounts set is_main = (id = p_sub) where parent_id = p_parent and is_main is distinct from (id = p_sub);
end;
$$;
revoke all on function public.set_customer_main_contact(uuid,uuid) from public, anon;
grant execute on function public.set_customer_main_contact(uuid,uuid) to authenticated;

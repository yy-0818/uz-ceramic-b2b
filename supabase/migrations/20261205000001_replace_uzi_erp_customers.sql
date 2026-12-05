-- ERP customer snapshots replace the visible account tree. Historical identities
-- remain available to orders; archived rows are hidden only in management lists.
alter table public.accounts
  add column if not exists uzi_erp_archived boolean not null default false;

drop index if exists public.uq_accounts_parent_name;
create unique index uq_accounts_parent_name
  on public.accounts (parent_id, account_name)
  where parent_id is not null and not uzi_erp_archived;

create or replace function public.replace_uzi_erp_customers(p_customers jsonb)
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
  new_parents integer := 0;
  new_subs integer := 0;
  updated_subs integer := 0;
  archived_accounts integer := 0;
  added_mappings integer := 0;
begin
  if jsonb_typeof(p_customers) is distinct from 'array' then
    raise exception 'UziERP customer snapshot must be an array';
  end if;
  if jsonb_array_length(p_customers) = 0 or jsonb_array_length(p_customers) > 50000 then
    raise exception 'UziERP customer snapshot must contain 1 to 50000 customers';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_customers) c
    where jsonb_typeof(c->'is_active') is distinct from 'boolean'
      or jsonb_typeof(c->'account_level') is distinct from 'number'
  ) then
    raise exception 'Invalid UziERP customer status or account level';
  end if;

  -- Serialize replacement and ordinary account writes. Every change below rolls
  -- back together if validation, a constraint or a write fails.
  lock table public.accounts in share row exclusive mode;
  create temporary table uzi_replace_source on commit drop as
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
    select 1 from pg_temp.uzi_replace_source
    where erp_id is null or category is null or category = '' or length(category) > 128
      or name is null or name = '' or length(name) > 128 or length(inn) > 32
      or account_type is null
  ) then
    raise exception 'Invalid or incomplete UziERP customer data';
  end if;
  if exists (select erp_id from pg_temp.uzi_replace_source group by erp_id having count(*) > 1)
    or exists (select category, name from pg_temp.uzi_replace_source group by category, name having count(*) > 1) then
    raise exception 'Duplicate UziERP customer IDs or names within a category';
  end if;

  -- Stable ERP identity survives both customer and category renames.
  update pg_temp.uzi_replace_source s set account_id = a.id
    from public.accounts a where a.uzi_erp_customer_id = s.erp_id and a.parent_id is not null;
  -- First synchronization can attach legacy Excel/manual rows by category/name.
  update pg_temp.uzi_replace_source s set account_id = (
    select a.id from public.accounts a join public.accounts p on p.id = a.parent_id
    where p.account_name = s.category and a.account_name = s.name
      and (a.uzi_erp_customer_id is null or not exists (
        select 1 from pg_temp.uzi_replace_source other where other.erp_id = a.uzi_erp_customer_id
      ))
      and not exists (select 1 from pg_temp.uzi_replace_source other where other.account_id = a.id)
    order by a.uzi_erp_archived, a.created_at, a.id limit 1
  ) where s.account_id is null;
  -- A unique legacy customer name can also survive a category reset on first sync.
  update pg_temp.uzi_replace_source s set account_id = (
    select min(a.id::text)::uuid from public.accounts a
    where a.parent_id is not null and a.account_name = s.name and a.uzi_erp_customer_id is null
      and not exists (select 1 from pg_temp.uzi_replace_source other where other.account_id = a.id)
    having count(*) = 1
  ) where s.account_id is null and (
    select count(*) from pg_temp.uzi_replace_source other where other.name = s.name
  ) = 1;
  if exists (select account_id from pg_temp.uzi_replace_source where account_id is not null group by account_id having count(*) > 1) then
    raise exception 'Multiple UziERP customers matched the same B2B account';
  end if;

  create temporary table uzi_replace_parents (
    category text primary key, account_id uuid not null unique
  ) on commit drop;
  for category_row in select distinct category from pg_temp.uzi_replace_source order by category loop
    parent_uuid := null;
    select a.id into parent_uuid from public.accounts a
      where a.parent_id is null and a.account_name = category_row.category
        and a.id <> '00000000-0000-0000-0000-000000000000'::uuid
      order by a.uzi_erp_archived, a.created_at, a.id limit 1;
    if parent_uuid is null then
      -- Reuse a renamed category only when the matching is unambiguous in both
      -- directions. Splits and merges use the target category instead.
      select min(a.parent_id::text)::uuid into candidate_uuid
        from pg_temp.uzi_replace_source s join public.accounts a on a.id = s.account_id
        where s.category = category_row.category
        having count(distinct a.parent_id) = 1;
      if candidate_uuid is not null
        and candidate_uuid <> '00000000-0000-0000-0000-000000000000'::uuid
        and not exists (select 1 from pg_temp.uzi_replace_parents where account_id = candidate_uuid)
        and not exists (
          select 1 from public.accounts p join pg_temp.uzi_replace_source s on s.category = p.account_name
          where p.id = candidate_uuid
        )
        and not exists (
          select 1 from pg_temp.uzi_replace_source s join public.accounts a on a.id = s.account_id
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
        null, category_row.category, category_row.category, '1_public', '-',
        '-', '-', '-', '-', '-', 'active', 0, false
      ) returning id into parent_uuid;
      new_parents := new_parents + 1;
    else
      update public.accounts set account_name = category_row.category,
        company_name = category_row.category, status = 'active', uzi_erp_archived = false
        where id = parent_uuid;
    end if;
    insert into pg_temp.uzi_replace_parents values (category_row.category, parent_uuid);
  end loop;

  -- Archive obsolete rows rather than deleting IDs referenced by orders/users.
  update public.accounts a set status = 'inactive', uzi_erp_archived = true
    where a.id <> '00000000-0000-0000-0000-000000000000'::uuid
      and not a.uzi_erp_archived
      and not exists (select 1 from pg_temp.uzi_replace_parents p where p.account_id = a.id)
      and not exists (select 1 from pg_temp.uzi_replace_source s where s.account_id = a.id);
  get diagnostics archived_accounts = row_count;

  -- Free names before applying the snapshot so swaps and moves do not conflict
  -- with the unique (parent, name) index. These names never leave the transaction.
  update public.accounts a set account_name = '__uzi_sync_' || a.id::text
    where exists (select 1 from pg_temp.uzi_replace_source s where s.account_id = a.id);
  for customer_row in
    select s.*, p.account_id as target_parent_id
      from pg_temp.uzi_replace_source s join pg_temp.uzi_replace_parents p using (category)
  loop
    if customer_row.account_id is null then
      insert into public.accounts (
        parent_id, account_name, company_name, account_type, inn, status,
        uzi_erp_customer_id, uzi_erp_archived, address, bank, bank_account, mfo, director, balance, is_main
      ) values (
        customer_row.target_parent_id, customer_row.name, customer_row.name, customer_row.account_type,
        customer_row.inn, customer_row.status, customer_row.erp_id, false,
        '-', '-', '-', '-', '-', 0, false
      );
      new_subs := new_subs + 1;
    else
      update public.accounts set parent_id = customer_row.target_parent_id,
        account_name = customer_row.name, company_name = customer_row.name,
        account_type = customer_row.account_type, inn = customer_row.inn,
        status = customer_row.status, uzi_erp_customer_id = customer_row.erp_id, uzi_erp_archived = false
        where id = customer_row.account_id;
      updated_subs := updated_subs + 1;
    end if;
  end loop;

  -- Stock group names are independent of ERP categories: preserve assignments.
  insert into public.customer_group_mappings (customer_group, account_id, remark)
    select p.category, p.account_id, '由 UziERP 强制同步生成'
    from pg_temp.uzi_replace_parents p
    where not exists (select 1 from public.customer_group_mappings m
      where m.account_id = p.account_id and m.customer_group = p.category);
  get diagnostics added_mappings = row_count;

  return jsonb_build_object('parentsAdded', new_parents, 'subsAdded', new_subs,
    'subsUpdated', updated_subs, 'accountsArchived', archived_accounts, 'mappingsAdded', added_mappings);
end;
$$;

-- Only the Edge Function may apply a snapshot after reading ERP and authenticating
-- the administrator. Browsers cannot submit an arbitrary replacement snapshot.
revoke all on function public.replace_uzi_erp_customers(jsonb) from public, anon, authenticated;
grant execute on function public.replace_uzi_erp_customers(jsonb) to service_role;

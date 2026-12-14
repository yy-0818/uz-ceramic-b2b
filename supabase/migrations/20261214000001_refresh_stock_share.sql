-- Reconcile only Ledger grants, respecting safe-update checks.
create or replace function public.sync_inventory_and_shares(p_fetched_at timestamptz,p_products jsonb,p_sheets jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; n integer;
begin
  if jsonb_typeof(p_sheets) is distinct from 'array' or jsonb_array_length(p_sheets)=0 then
    raise exception 'Missing Ledger rules';
  end if;
  result:=public.sync_ledger_inventory(p_fetched_at,p_products);
  with desired(category,product_id,levels) as materialized (
    select c.category,p.id,bit_or(m.value::int)
    from jsonb_array_elements(p_sheets) s
    cross join lateral jsonb_array_elements_text(s->'parents') c(category)
    cross join lateral jsonb_each_text(s->'models') m
    join public.products p on p.model=m.key
    group by c.category,p.id
  ), removed as (
    delete from public.ledger_stock_access a
    where not exists (
      select 1 from desired d where d.category=a.category and d.product_id=a.product_id
    )
  )
  insert into public.ledger_stock_access(category,product_id,levels)
    select category,product_id,levels from desired
    on conflict (category,product_id) do update set levels=excluded.levels;
  get diagnostics n=row_count;
  return result||jsonb_build_object('stock_share_grants',n);
end $$;

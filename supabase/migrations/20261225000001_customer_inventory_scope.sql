-- Report the union of Ledger sheet grants and manual warehouse groups.
-- Individual catalog shares alone do not authorize the inventory report.
create function public.report_inventory_ids() returns table(product_id uuid)
language sql stable security definer set search_path = '' as $$
  with scope as (
    select p.id, p.uzi_erp_category_key category
    from public.users u
    join public.accounts a on a.id = u.account_id
    join public.accounts p on p.id = coalesce(a.parent_id, a.id)
    where u.id = auth.uid() and u.role in ('customer','fin_customer') and not u.staff_disabled
      and p.parent_id is null and p.status = 'active' and a.status = 'active'
      and not p.uzi_erp_archived and not a.uzi_erp_archived
      and p.legacy_retired_at is null and a.legacy_retired_at is null
      and (a.parent_id is null or public.child_inventory_access()->>'inventory' = 'true')
  )
  select s.product_id from scope a join public.ledger_stock_access s on s.category = a.category
  union
  select p.id from scope a
    join public.customer_group_mappings m on m.account_id = a.id and m.is_active
    join public.products p on p.stock_group = m.customer_group
$$;
revoke all on function public.report_inventory_ids() from public, anon;
grant execute on function public.report_inventory_ids() to authenticated;

-- Retain caller RLS, grade masks, holds and reservation handling in the existing view.
create view public.customer_report_inventory with (security_invoker = true) as
  select v.* from public.v_products_with_colors v
    join public.report_inventory_ids() ids using (product_id);
revoke all on public.customer_report_inventory from public, anon;
grant select on public.customer_report_inventory to authenticated;

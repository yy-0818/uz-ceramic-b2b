create function public.catalog_customer_account()
returns uuid language sql stable security definer set search_path = ''
as $$
  select coalesce(a.parent_id, a.id)
  from public.users u
  join public.accounts a on a.id = u.account_id
  join public.accounts parent on parent.id = coalesce(a.parent_id, a.id)
  where u.id = auth.uid() and u.role in ('customer', 'fin_customer')
    and a.status = 'active' and not a.uzi_erp_archived
    and parent.status = 'active' and not parent.uzi_erp_archived
$$;

create function public.customer_can_view_product(p_product uuid, p_stock_group text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.customer_group_mappings m
    where m.account_id = public.catalog_customer_account()
      and m.customer_group = p_stock_group and m.is_active
  ) or exists (
    select 1 from public.account_products ap
    where ap.account_id = public.catalog_customer_account()
      and ap.product_id = p_product and ap.is_visible
  )
$$;

revoke all on function public.catalog_customer_account() from public, anon;
revoke all on function public.customer_can_view_product(uuid, text) from public, anon;
grant execute on function public.catalog_customer_account() to authenticated;
grant execute on function public.customer_can_view_product(uuid, text) to authenticated;

drop policy products_read on public.products;
create policy products_read on public.products for select to authenticated using (
  (select public.current_user_role()) in ('admin', 'checker', 'finance', 'warehouse')
  or public.customer_can_view_product(id, stock_group)
);

drop policy stock_colors_read on public.stock_colors;
create policy stock_colors_read on public.stock_colors for select to authenticated using (
  exists (select 1 from public.products p where p.id = product_id)
);

drop policy cgm_select on public.customer_group_mappings;
create policy cgm_select on public.customer_group_mappings for select to authenticated using (
  (select public.current_user_role()) in ('admin', 'checker', 'finance', 'warehouse')
  or (is_active and account_id = (select public.catalog_customer_account()))
);

alter view public.v_products_with_colors set (security_invoker = true);
revoke select on public.v_products_with_colors from anon;

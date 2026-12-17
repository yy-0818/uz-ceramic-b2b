-- The RPC takes no target ID. It runs concurrently with Auth getUser and
-- the Edge handler must match the verified UID before starting any Ledger read.
create or replace function public.catalog_login_identity() returns json
language sql stable security definer set search_path='' as $$
 select json_build_object('id',u.id,'role',u.role,'account_id',u.account_id,
   -- Main customers already see their linked children. A child gets only itself and its root.
   'family',(select json_agg(json_build_object('id',b.id,'parent_id',b.parent_id,
      'account_name',b.account_name,'is_main',b.is_main,'uzi_erp_customer_id',b.uzi_erp_customer_id,
      'uzi_erp_category_key',b.uzi_erp_category_key))
     from public.accounts b
     where (b.id=root.id or (b.parent_id=root.id and (a.parent_id is null or a.id=b.id)))
       and not b.uzi_erp_archived and b.legacy_retired_at is null),
   'own',json_build_object('id',a.id,'parent_id',a.parent_id,'status',a.status,
     'can_view_balance',a.can_view_balance,'can_view_prices',a.can_view_prices))
 from public.users u join public.accounts a on a.id=u.account_id
 join public.accounts root on root.id=coalesce(a.parent_id,a.id)
 where u.id=auth.uid() and not u.staff_disabled and u.role in ('customer','fin_customer')
   and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null
   and root.parent_id is null and root.status='active' and not root.uzi_erp_archived and root.legacy_retired_at is null
$$;
revoke all on function public.catalog_login_identity() from public,anon;
grant execute on function public.catalog_login_identity() to authenticated;
-- Reuse the same RLS-protected compact read. Never infer live account validity from rows.
create or replace function public.catalog_startup(p_require_live boolean default false) returns json
language sql stable security invoker set search_path='' as $$
 with identity_row as materialized (
   select u,case when u.role in ('customer','fin_customer') and not p_require_live
     then public.catalog_login_account() end as account
   from public.users u where u.id=auth.uid()
 )
 select json_build_object('profile',i.u,'account',i.account,
   'rows',case when i.account is not null or (p_require_live and public.catalog_login_identity() is not null) then public.catalog_compact() end)
 from identity_row i
$$;
notify pgrst,'reload schema';

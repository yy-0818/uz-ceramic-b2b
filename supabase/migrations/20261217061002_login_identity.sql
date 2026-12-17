-- The RPC takes no target ID. It runs concurrently with Auth getUser and
-- the Edge handler must match the verified UID before starting any Ledger read.
create function public.catalog_login_identity() returns json
language sql stable security definer set search_path='' as $$
 select json_build_object('id',u.id,'role',u.role,'account_id',u.account_id,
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
notify pgrst,'reload schema';

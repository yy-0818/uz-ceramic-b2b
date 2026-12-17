-- Advisory only. No identities or directory data. The authenticated RPC still
-- validates account membership and enforces the ten-minute upper bound.
create function public.catalog_refresh_due(p_max_age integer default 600) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists (
   select 1 from public.account_directory_cache
   where source='erp' and observed_at<=now()
     and observed_at>now()-make_interval(secs=>least(600,greatest(0,p_max_age)))
 )
$$;
revoke all on function public.catalog_refresh_due(integer) from public;
grant execute on function public.catalog_refresh_due(integer) to anon,authenticated;
notify pgrst,'reload schema';

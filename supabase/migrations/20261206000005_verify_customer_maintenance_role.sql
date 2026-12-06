-- Verify server maintenance JWTs at PostgREST instead of comparing serialized
-- service keys, which may differ between management API and Edge runtime.
create or replace function public.authorize_customer_directory_maintenance()
returns boolean language sql stable set search_path=pg_catalog,auth as $$
  select coalesce(auth.role(),'')='service_role';
$$;
revoke all on function public.authorize_customer_directory_maintenance() from public,anon,authenticated;
grant execute on function public.authorize_customer_directory_maintenance() to service_role;
notify pgrst,'reload schema';

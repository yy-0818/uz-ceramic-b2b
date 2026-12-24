alter table public.catalog_login_samples
  add column hidden_ms int check (hidden_ms between 0 and 300000),
  add column foreground_ms int check (foreground_ms between 0 and 300000),
  add column route_ms int check (route_ms between 0 and 300000),
  add column chunk_load_ms int check (chunk_load_ms between 0 and 300000),
  add column catalog_ready_ms int check (catalog_ready_ms between 0 and 300000),
  add column render_ms int check (render_ms between 0 and 300000),
  add column long_task_ms int check (long_task_ms between 0 and 300000),
  add column network_retry_count int check (network_retry_count between 0 and 300000),
  add column visibility_changes int check (visibility_changes between 0 and 300000),
  add constraint login_visibility_total check (hidden_ms + foreground_ms = total_ms),
  add constraint login_render_total check (catalog_ready_ms + render_ms = total_ms and (render_ms is null or outcome='paint'));

create or replace function public.record_catalog_sample(p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  c text;
begin
  if uid is null or pg_column_size(p)>2048 then return; end if;
  c := case when p->>'source' in ('weak_network','automation') then p->>'source'
    when exists(select 1 from public.catalog_test_users where user_id=uid)
      or exists(select 1 from public.users u where u.id=uid and u.role='test_customer') then 'test_account'
    when p->>'source'='browser' then 'browser' end;
  if c is null then return; end if;
  insert into public.catalog_login_samples(cohort,mobile,cached,outcome,auth_ms,profile_ms,total_ms,
     startup_ms,edge_offset_ms,edge_ms,handler_ms,ledger_ms,attempts,first_request,request_id,
     hidden_ms,foreground_ms,route_ms,chunk_load_ms,catalog_ready_ms,render_ms,long_task_ms,network_retry_count,visibility_changes)
  select c,mobile,cached,outcome,auth,profile,total,startup,edge_offset,edge,handler,ledger,attempts,first_request,request_id,
     hidden_ms,foreground_ms,route_ms,chunk_load_ms,catalog_ready_ms,render_ms,long_task_ms,network_retry_count,visibility_changes
  from jsonb_to_record(p) x(mobile boolean,cached boolean,outcome text,auth int,profile int,total int,
    startup int,edge_offset int,edge int,handler int,ledger int,attempts int,first_request boolean,request_id uuid,
    hidden_ms int,foreground_ms int,route_ms int,chunk_load_ms int,catalog_ready_ms int,render_ms int,long_task_ms int,network_retry_count int,visibility_changes int)
  where total between 1 and 300000 and auth between 0 and total and profile between 0 and total;
end $$;
revoke all on function public.record_catalog_sample(jsonb) from public,anon;
grant execute on function public.record_catalog_sample(jsonb) to authenticated;
notify pgrst,'reload schema';

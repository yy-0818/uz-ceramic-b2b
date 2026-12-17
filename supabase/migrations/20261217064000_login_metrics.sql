-- v1 histograms lack provenance. Leave those rows and the old RPC intact for older clients.
create table public.catalog_test_users(user_id uuid primary key);
alter table public.catalog_test_users enable row level security;
revoke all on public.catalog_test_users from public, anon, authenticated;

create table public.catalog_login_samples(
 measured_at timestamptz not null default now(),
 cohort text not null check(cohort in ('browser','automation','test_account','weak_network')),
 mobile boolean not null, cached boolean not null,
 outcome text not null check(outcome in ('paint','profile_error','catalog_error')),
 auth_ms int not null, profile_ms int not null, total_ms int not null,
 startup_ms int, edge_offset_ms int, edge_ms int, handler_ms int, ledger_ms int,
 attempts int, first_request boolean, request_id uuid
);
create index catalog_samples_time on public.catalog_login_samples(measured_at);
alter table public.catalog_login_samples enable row level security;
revoke all on public.catalog_login_samples from public,anon,authenticated;

create function public.record_catalog_sample(p jsonb) returns void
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
     startup_ms,edge_offset_ms,edge_ms,handler_ms,ledger_ms,attempts,first_request,request_id)
  select c,mobile,cached,outcome,auth,profile,total,startup,edge_offset,edge,handler,ledger,attempts,first_request,request_id
  from jsonb_to_record(p) x(mobile boolean,cached boolean,outcome text,auth int,profile int,total int,
    startup int,edge_offset int,edge int,handler int,ledger int,attempts int,first_request boolean,request_id uuid)
  where total between 1 and 300000 and auth between 0 and total and profile between 0 and total;
end $$;
revoke all on function public.record_catalog_sample(jsonb) from public,anon;
grant execute on function public.record_catalog_sample(jsonb) to authenticated;
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   perform cron.schedule('prune-catalog-samples','23 2 * * *',
     'delete from public.catalog_login_samples where measured_at < now()-interval ''30 days''');
 end if;
end $$;
notify pgrst,'reload schema';

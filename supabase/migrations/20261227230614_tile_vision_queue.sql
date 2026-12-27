create table public.tp_tile_jobs(
  fingerprint text primary key, expires_at timestamptz default now()+interval '2 hours',
  started_at timestamptz, input_tokens int, output_tokens int
);
alter table public.tp_tile_jobs enable row level security;
revoke all on public.tp_tile_jobs from public,anon,authenticated;
grant select,insert,update on public.tp_tile_jobs to service_role;
create function public.tp_tile_reserve(fp text) returns boolean language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(71342199);
 if (select count(*) from public.tp_tile_jobs where started_at>now()-interval '1 minute')>=120 or
 (select count(*) from public.tp_tile_jobs where started_at is not null)>=30 then return false;end if;
 update public.tp_tile_jobs set started_at=now() where fingerprint=fp and started_at is null and expires_at>now();
 return found;
end $$;
revoke all on function public.tp_tile_reserve(text) from public,anon,authenticated;
grant execute on function public.tp_tile_reserve(text) to service_role;

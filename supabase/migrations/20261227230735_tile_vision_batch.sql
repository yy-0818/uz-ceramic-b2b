create or replace function public.tp_tile_reserve(fp text) returns boolean language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(71342199);
 if (select count(*) from public.tp_tile_jobs where started_at>now()-interval '1 minute')>=120 or
 (select count(*) from public.tp_tile_jobs where started_at is not null)>=1305 or (select coalesce(sum(coalesce(input_tokens+5*output_tokens,10000)),0) from public.tp_tile_jobs where started_at is not null)>49990000 then return false;end if;
 update public.tp_tile_jobs set started_at=now() where fingerprint=fp and started_at is null and expires_at>now();
 return found;
end $$;
revoke all on function public.tp_tile_reserve(text) from public,anon,authenticated;
grant execute on function public.tp_tile_reserve(text) to service_role;

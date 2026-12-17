-- Tuple order matches decodeCatalog in useProducts.ts. Preserve RLS and grade masks.
create function public.catalog_compact() returns json
language sql stable security invoker set search_path='' as $$
 select coalesce(json_agg(json_build_array(p.id,p.model,p.category,p.image_url,p.remark,
   p.conversion_rate,p.conversion_rate_level2,p.display_order,p.l1,p.l2,p.codes) order by p.id),'[]'::json)
 from (
   select p.id,p.model,p.category,p.image_url,p.remark,p.conversion_rate,p.conversion_rate_level2,p.display_order,
     coalesce(sum(c.boxes) filter(where c.stock_level=1),0) l1,
     coalesce(sum(c.boxes) filter(where c.stock_level=2),0) l2,
     array_agg(c.color_code order by c.color_code,c.stock_level) filter(where c.boxes>0) codes
   from public.products p left join public.catalog_available_colors c on c.product_id=p.id group by p.id
 ) p
$$;
revoke all on function public.catalog_compact() from public,anon;
grant execute on function public.catalog_compact() to authenticated;

create function public.catalog_startup(p_require_live boolean default false) returns json
language sql stable security invoker set search_path='' as $$
 with identity_row as materialized (
   select u,case when u.role in ('customer','fin_customer') and not p_require_live
     then public.catalog_login_account() end as account
   from public.users u where u.id=auth.uid()
 )
 select json_build_object('profile',i.u,'account',i.account,
   'rows',case when i.account is not null then public.catalog_compact() end)
 from identity_row i
$$;
revoke all on function public.catalog_startup(boolean) from public,anon;
grant execute on function public.catalog_startup(boolean) to authenticated;

-- Only bounded histogram buckets. No user, URL, IP, session or product identifiers.
create table public.catalog_latency (
 day date not null, mobile boolean not null, cached boolean not null,
 stage smallint not null, upper_ms int not null, samples bigint not null,
 primary key(day,mobile,cached,stage,upper_ms)
);
alter table public.catalog_latency enable row level security;
revoke all on public.catalog_latency from public,anon,authenticated;
create function public.record_catalog_latency(p_mobile boolean,p_cached boolean,p_auth int,p_profile int,p_total int)
returns void language sql security definer set search_path='' as $$
 insert into public.catalog_latency
 select current_date,p_mobile,p_cached,s,least(60000,((ms+99)/100)*100),1
 from (values (1,p_auth),(2,p_profile),(3,p_total)) as t(s,ms)
 where auth.uid() is not null and p_auth between 0 and p_total and p_profile between 0 and p_total
 and p_total between 1 and 300000
 on conflict(day,mobile,cached,stage,upper_ms) do update set samples=public.catalog_latency.samples+1
$$;
revoke all on function public.record_catalog_latency(boolean,boolean,int,int,int) from public,anon;
grant execute on function public.record_catalog_latency(boolean,boolean,int,int,int) to authenticated;

-- Reuse the existing Vault-backed refresh job.
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   perform cron.alter_job(jobid, schedule := '*/3 * * * *') from cron.job where jobname='refresh-account-directory';
   perform cron.schedule('prune-catalog-latency','17 2 * * *','delete from public.catalog_latency where day < current_date - 30');
 end if;
end $$;
notify pgrst,'reload schema';

-- Independent of customer_bookmarks. Do not change existing one-shot subscriptions.
create table public.product_thresholds (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete cascade,
 grade smallint not null check (grade in (1,2)),
 shade varchar(16) not null default '' check(shade=btrim(shade)),
 min_boxes integer not null check(min_boxes between 1 and 10000000),
 single_shade boolean not null default true,
 recurring boolean not null default false,
 reached boolean not null default false,
 unique(user_id,product_id,grade,shade,min_boxes,single_shade)
);
alter table public.product_thresholds enable row level security;
revoke all on public.product_thresholds from public,anon,authenticated;
grant select,delete on public.product_thresholds to authenticated;
grant insert (user_id,product_id,grade,shade,min_boxes,single_shade,recurring) on public.product_thresholds to authenticated;
create policy thresholds_read on public.product_thresholds for select to authenticated using(user_id=(select auth.uid()));
create policy thresholds_delete on public.product_thresholds for delete to authenticated using(user_id=(select auth.uid()));
create policy thresholds_subscribe on public.product_thresholds for insert to authenticated with check(
 user_id=(select auth.uid()) and public.customer_can_view_grade(product_id,grade)
 and exists(select 1 from public.users u where u.id=(select auth.uid()) and not u.staff_disabled and u.role in ('customer','fin_customer'))
);

-- Same stock exclusions as dispatch_workspace_alerts. Only the scheduler writes reached.
create function public.dispatch_product_thresholds() returns void language plpgsql security invoker set search_path='' as $$
declare r record;
begin
 if not pg_try_advisory_xact_lock(24173500) then return; end if;
 for r in
 select b.*,p.model,coalesce(case when b.single_shade then s.largest else s.total end,0)>=b.min_boxes ready
 from public.product_thresholds b
 join public.users u on u.id=b.user_id and u.role in ('customer','fin_customer') and not u.staff_disabled
 join public.accounts c on c.id=u.account_id
 join public.accounts a on a.id=coalesce(c.parent_id,c.id)
 join public.products p on p.id=b.product_id
 cross join lateral (
  select max(n) largest,sum(n) total from (
   select greatest(0,sc.boxes
     -coalesce((select sum(h.boxes-h.reserved_boxes) from public.order_stock_holds h where h.product_id=sc.product_id and h.stock_level=sc.stock_level and h.color_code=sc.color_code and h.cancelled_at is null and h.backend_reference is null),0)
     -coalesce((select sum(e.boxes) from public.edit_reservations e where e.product_id=sc.product_id and e.stock_level=sc.stock_level and e.color_code=sc.color_code),0)) n
   from public.stock_colors sc where sc.product_id=b.product_id and sc.stock_level=b.grade and (b.shade='' or sc.color_code=b.shade)
  ) amounts
 ) s
 where c.status='active' and a.status='active' and not c.uzi_erp_archived and not a.uzi_erp_archived
 and (public.stock_access_mask(a.id,p.id)&b.grade)>0
 loop
  if r.ready=r.reached then continue; end if;
  if r.recurring then update public.product_thresholds set reached=r.ready where id=r.id;
  else delete from public.product_thresholds where id=r.id; end if;
  if found and r.ready then
   insert into public.notifications(user_id,kind,title,body,link,payload)
   values(r.user_id,'stock_receipt','到货提醒',r.model||' · L'||r.grade||' ≥ '||r.min_boxes,
    '/catalog?product='||r.product_id||'&level='||r.grade,
    jsonb_build_object('kind_key','restocked','model',r.model,'grade',r.grade,'shade',r.shade,'day',current_date,'min_boxes',r.min_boxes));
  end if;
 end loop;
end $$;
revoke all on function public.dispatch_product_thresholds() from public,anon,authenticated;
select cron.schedule('product-threshold-alerts','*/5 * * * *','select public.dispatch_product_thresholds()');

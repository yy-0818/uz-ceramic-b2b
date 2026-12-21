create table public.workspace_layouts(
 user_id uuid primary key default auth.uid() references public.users(id) on delete cascade,
 pins text[] check (cardinality(pins)<=32)
);
create table public.customer_bookmarks(
 user_id uuid default auth.uid() references public.users(id) on delete cascade,
 product_id uuid references public.products(id) on delete cascade,
 grade smallint not null default 0 check(grade between 0 and 2),
 shade varchar(16) not null default '',
 check ((grade=0 and shade='') or (grade>0 and length(trim(shade))>0)),
 primary key(user_id,product_id,grade,shade)
);
alter table public.workspace_layouts enable row level security;
alter table public.customer_bookmarks enable row level security;
revoke all on public.workspace_layouts,public.customer_bookmarks from public,anon,authenticated;
grant select,insert,update on public.workspace_layouts to authenticated;
grant select,insert,delete on public.customer_bookmarks to authenticated;
create policy own_layout on public.workspace_layouts for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy own_bookmarks on public.customer_bookmarks for all to authenticated
 using(user_id=(select auth.uid()))
 with check(user_id=(select auth.uid()) and exists(select 1 from public.users u where u.id=(select auth.uid()) and u.role in ('customer','fin_customer') and not u.staff_disabled)
 and exists(select 1 from public.products p where p.id=product_id)
 and (grade=0 or (public.customer_can_view_grade(product_id,grade)
 and not exists(select 1 from public.catalog_available_colors v
  where v.product_id=customer_bookmarks.product_id and v.stock_level=customer_bookmarks.grade
  and v.color_code=customer_bookmarks.shade and v.boxes>0))));

-- One-shot alerts. Only public stock net of outstanding holds, never another family's reservation.
create function public.dispatch_workspace_alerts() returns void language sql security invoker set search_path='' as $$
 with ready as (
 select b.*,p.model from public.customer_bookmarks b
 join public.users u on u.id=b.user_id and u.role in ('customer','fin_customer') and not u.staff_disabled
 join public.accounts c on c.id=u.account_id
 join public.accounts a on a.id=coalesce(c.parent_id,c.id)
 join public.products p on p.id=b.product_id
 join public.stock_colors sc on sc.product_id=b.product_id and sc.stock_level=b.grade and sc.color_code=b.shade
 where b.grade>0 and c.status='active' and a.status='active' and not c.uzi_erp_archived and not a.uzi_erp_archived
 and c.legacy_retired_at is null and a.legacy_retired_at is null
 and (public.stock_access_mask(a.id,p.id) & b.grade)>0
 and sc.boxes>coalesce((select sum(h.boxes-h.reserved_boxes) from public.order_stock_holds h where h.product_id=b.product_id and h.stock_level=b.grade and h.color_code=b.shade and h.cancelled_at is null and h.backend_reference is null),0)
 +coalesce((select sum(e.boxes) from public.edit_reservations e where e.product_id=b.product_id and e.stock_level=b.grade and e.color_code=b.shade),0)
 ), delivered as (
 delete from public.customer_bookmarks b using ready r where (b.user_id,b.product_id,b.grade,b.shade)=(r.user_id,r.product_id,r.grade,r.shade)
 returning b.*,r.model
 )
 insert into public.notifications(user_id,kind,title,body,link,payload)
 select user_id,'stock_receipt','到货提醒',model||' · L'||grade||' · '||shade,
 '/catalog?product='||product_id,jsonb_build_object('kind_key','restocked','model',model,'grade',grade,'shade',shade,'day',current_date)
 from delivered
$$;
revoke all on function public.dispatch_workspace_alerts() from public,anon,authenticated;
select cron.schedule('workspace-stock-alerts','*/5 * * * *','select public.dispatch_workspace_alerts()');

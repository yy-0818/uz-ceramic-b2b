create or replace function public.dispatch_product_thresholds() returns void language plpgsql security invoker set search_path='' as $$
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
 and c.legacy_retired_at is null and a.legacy_retired_at is null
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

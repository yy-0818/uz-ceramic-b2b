-- Keep the plate in the immutable checkout snapshot. Never put expiring URLs in the idempotent payload.
do $$
declare s text;
begin
 s:=pg_get_functiondef('public.submit_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb,uuid,text,jsonb)'::regprocedure);
 if strpos(s,$x$coalesce(p_snapshot->>'site_price','false')$x$)=0 then raise exception 'unexpected checkout';end if;
 execute replace(s,$x$coalesce(p_snapshot->>'site_price','false')$x$,$x$coalesce(p_snapshot->>'site_price','false'),p_snapshot->>'truck_no'$x$);
 s:=pg_get_functiondef('public.claim_ledger_order()'::regprocedure);
 if strpos(s,$x$'remark',o.remark$x$)=0 then raise exception 'unexpected claim'; end if;
 execute replace(s,$x$'remark',o.remark$x$,$x$'remark',o.remark,'truck_no',o.customer_snapshot->>'truck_no'$x$);
 s:=pg_get_functiondef('public.apply_order_tracking_v1(uuid,uuid,jsonb)'::regprocedure);
 if strpos(s,$x$'doc',p_result->>'doc'$x$)=0 then raise exception 'unexpected tracking'; end if;
 execute replace(s,$x$'doc',p_result->>'doc'$x$,$x$'doc',p_result->>'doc','invoice',p_result->>'invoice'$x$);
 s:=pg_get_functiondef('public.claim_order_tracking()'::regprocedure);
 if strpos(s,'to_jsonb(jobs)')=0 then raise exception 'unexpected jobs'; end if;
 execute replace(s,'to_jsonb(jobs)',$x$to_jsonb(jobs)||jsonb_build_object('files',coalesce((
 select jsonb_agg(a.storage_path order by a.storage_path)
 from public.order_attachments a join public.orders o on o.id=a.order_id
 where a.order_id=jobs.order_id and a.account_id=o.account_id
 and split_part(a.storage_path,'/',1)=o.account_id::text
 and split_part(a.storage_path,'/',2)=o.id::text
 and split_part(a.storage_path,'/',3) ~ '^[a-zA-Z0-9_-]+[.][a-zA-Z0-9]+$'
 and array_length(string_to_array(a.storage_path,'/'),1)=3
 ),'[]'::jsonb))$x$);
end $$;
create or replace view public.child_orders with (security_barrier=true) as
 select o.id,o.order_no,o.account_id,o.sub_account_id,o.status,o.parent_review,o.created_at,
 o.remark,o.accounted_at,o.shipped_at,o.currency,
 jsonb_build_object('account_name',coalesce(o.customer_snapshot#>>'{account,account_name}',p.account_name),'company_name',coalesce(o.customer_snapshot#>>'{account,company_name}',p.company_name)) account,
 jsonb_build_object('id',a.id,'company_name',o.customer_snapshot#>>'{sub_account,company_name}','account_name',coalesce(o.customer_snapshot#>>'{sub_account,account_name}',a.account_name),'inn',coalesce(o.customer_snapshot#>>'{sub_account,inn}',a.inn)) sub_account,
 (select jsonb_agg((case when a.can_view_prices then to_jsonb(i)
 else (to_jsonb(i)-'unit_price'-'line_total'-'price_snapshot') ||
 jsonb_build_object('unit_price',null,'line_total',null,'price_snapshot',null) end)
 ||jsonb_build_object('product',jsonb_build_object('model',pr.model,'category',pr.category,'conversion_rate',pr.conversion_rate)))
 from public.order_items i join public.products pr on pr.id=i.product_id where i.order_id=o.id) items,o.ledger_progress,o.customer_snapshot->>'truck_no' as truck_no
 from public.orders o join public.accounts a on a.id=o.sub_account_id and a.parent_id=o.account_id
 join public.accounts p on p.id=a.parent_id
 where a.id=public.current_account_id() and public.current_user_role()='customer' and a.user_id=auth.uid()
 and a.status='active' and not a.uzi_erp_archived and p.status='active' and not p.uzi_erp_archived;

-- Schedule late uploads without stealing a worker's current lease.
create function public.request_attachment_refresh() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.order_sync_outbox set next_poll=now()
 where order_id=coalesce(new.order_id,old.order_id) and state in ('received','converted') and tracking_token is null;
 return null;
end $$;
revoke all on function public.request_attachment_refresh() from public,anon,authenticated;
create trigger order_attachment_refresh after insert or delete on public.order_attachments
 for each row execute function public.request_attachment_refresh();

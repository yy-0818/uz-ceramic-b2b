alter table public.orders add column parent_review text not null default 'not_required'
 check(parent_review in ('not_required','pending','approved','rejected','cancelled')),
 add column parent_reviewed_by uuid references auth.users(id), add column parent_reviewed_at timestamptz;

create function public.guard_parent_review() returns trigger language plpgsql security definer set search_path='' as $$
declare child public.accounts;
begin
 if tg_op='INSERT' then
   new.parent_review:='not_required';
   new.parent_reviewed_at:=null;
   new.parent_reviewed_by:=null;
   select a.* into child from public.accounts a join public.users u on u.account_id=a.id
     where u.id=new.created_by and u.role in ('customer','fin_customer') and a.parent_id is not null;
   if found then
     if child.id is distinct from new.sub_account_id or child.parent_id<>new.account_id
       or new.status<>'pending' or child.user_id is distinct from new.created_by
       or child.status<>'active' or child.uzi_erp_archived then raise exception '子账户不可用'; end if;
     new.parent_review:='pending';
     insert into public.notifications(user_id,kind,title,body,link,payload)
       select u.id,'system','子账户订单待审核',coalesce(new.customer_snapshot#>>'{sub_account,account_name}',child.account_name)||' · '||new.order_no,
       '/orders/'||new.id,jsonb_build_object('order_id',new.id)
       from public.users u where u.account_id=new.account_id and u.role='customer' and not u.staff_disabled;
   end if;
   return new;
 end if;
 if (new.parent_reviewed_by,new.parent_reviewed_at) is distinct from (old.parent_reviewed_by,old.parent_reviewed_at)
 or (old.parent_review<>'not_required' and (new.account_id,new.sub_account_id,new.created_by)
 is distinct from (old.account_id,old.sub_account_id,old.created_by)) then raise exception '审核信息不可修改'; end if;
 if new.parent_review<>old.parent_review then
   if old.parent_review<>'pending' or old.status<>'pending' or new.parent_review not in ('approved','rejected')
      or new.status<>(case when new.parent_review='approved' then 'pending' else 'cancelled' end)
      or public.current_user_role() is distinct from 'customer'
      or public.current_account_id() is distinct from old.account_id
      or not exists(select from public.accounts where id=old.account_id and parent_id is null
        and status='active' and not uzi_erp_archived)
      then raise exception '不可审核该订单'; end if;
   new.parent_reviewed_by:=auth.uid();
   new.parent_reviewed_at:=now();
   insert into public.notifications(user_id,kind,title,body,link)
   values(old.created_by,'system',case when new.parent_review='approved' then '主账户已通过' else '主账户已拒绝' end,
    old.order_no,'/orders/'||old.id);
 elsif old.parent_review='pending' then
   if new.status='cancelled' then new.parent_review:='cancelled';
   elsif new.status<>'pending' then raise exception '等待主账户审核'; end if;
 end if;
 return new;
end $$;
create trigger guard_parent_review before insert or update on public.orders
 for each row execute function public.guard_parent_review();

create function public.review_child_order(target uuid,approve boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.orders set parent_review=case when approve then 'approved' else 'rejected' end,
 status=case when approve then 'pending' else 'cancelled' end
 where id=target and account_id=public.current_account_id() and parent_review='pending'
 and status='pending' and approve is not null;
 if not found then raise exception '订单已处理或无审核权限'; end if;
end $$;
revoke all on function public.review_child_order(uuid,boolean) from public,anon;
grant execute on function public.review_child_order(uuid,boolean) to authenticated;

-- Child sessions read only the scoped projection. The parent keeps normal order RLS.
create policy customer_order_scope on public.orders as restrictive for select to authenticated
 using (public.current_user_role() not in ('customer','fin_customer') or account_id=public.current_account_id());
create view public.child_orders with (security_barrier=true) as
 select o.id,o.order_no,o.account_id,o.sub_account_id,o.status,o.parent_review,o.created_at,
 o.remark,o.accounted_at,o.shipped_at,o.currency,
 jsonb_build_object('account_name',coalesce(o.customer_snapshot#>>'{account,account_name}',p.account_name),'company_name',coalesce(o.customer_snapshot#>>'{account,company_name}',p.company_name)) account,
 jsonb_build_object('id',a.id,'account_name',coalesce(o.customer_snapshot#>>'{sub_account,account_name}',a.account_name),'inn',coalesce(o.customer_snapshot#>>'{sub_account,inn}',a.inn)) sub_account,
 (select jsonb_agg((case when a.can_view_prices then to_jsonb(i)
 else (to_jsonb(i)-'unit_price'-'line_total'-'price_snapshot') ||
 jsonb_build_object('unit_price',null,'line_total',null,'price_snapshot',null) end)
 ||jsonb_build_object('product',jsonb_build_object('model',pr.model,'category',pr.category,'conversion_rate',pr.conversion_rate)))
 from public.order_items i join public.products pr on pr.id=i.product_id where i.order_id=o.id) items
 from public.orders o join public.accounts a on a.id=o.sub_account_id and a.parent_id=o.account_id
 join public.accounts p on p.id=a.parent_id
 where a.id=public.current_account_id() and public.current_user_role()='customer' and a.user_id=auth.uid()
 and a.status='active' and not a.uzi_erp_archived and p.status='active' and not p.uzi_erp_archived;
revoke all on public.child_orders from public,anon;
grant select on public.child_orders to authenticated;

-- Attachments and chat cards historically inherited the whole parent scope.
create function public.child_order_allowed(target text, needs_price boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(
   select from public.accounts a where a.id=public.current_account_id() and a.parent_id is not null
   and public.current_user_role() in ('customer','fin_customer')
   and (a.status<>'active' or a.uzi_erp_archived or (needs_price and not a.can_view_prices)
    or not exists(select from public.orders o where o.id::text=target and o.account_id=a.parent_id and o.sub_account_id=a.id))
 )
$$;
revoke all on function public.child_order_allowed(text,boolean) from public,anon;
grant execute on function public.child_order_allowed(text,boolean) to authenticated;
create policy child_attachment_scope on public.order_attachments as restrictive for all to authenticated
 using(public.child_order_allowed(order_id::text,false)) with check(public.child_order_allowed(order_id::text,false));
create policy child_card_scope on public.chat_message_metadata as restrictive for select to authenticated
 using(public.child_order_allowed(payload->>'order_id',true));
create policy child_conversation_scope on public.chat_conversations as restrictive for all to authenticated
 using(public.child_order_allowed(subject_order_id::text,false)) with check(public.child_order_allowed(subject_order_id::text,false));

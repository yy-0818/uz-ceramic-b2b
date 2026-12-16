-- Only explicit exceptions bypass review. A different parent never inherits one.
create table public.direct_child_orders (
 child_id uuid primary key references public.accounts(id) on delete cascade,
 owner_id uuid not null references public.accounts(id) on delete cascade,
 granted_by uuid not null,
 granted_at timestamptz not null default now()
);
alter table public.direct_child_orders enable row level security;
revoke all on public.direct_child_orders from public,anon,authenticated;

create or replace function public.customer_children() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.account_name,
   'active',c.status='active','bound',c.user_id is not null,
   'review',not exists(select from public.direct_child_orders d where d.child_id=c.id and d.owner_id=p.id),
   'balance',c.can_view_balance,'prices',c.can_view_prices) order by c.account_name),'[]')
 from public.accounts c join public.accounts p on p.id=c.parent_id
 where p.id=public.current_account_id() and public.current_user_role()='customer'
 and p.parent_id is null and p.status='active' and not p.uzi_erp_archived
 and not c.uzi_erp_archived and c.legacy_retired_at is null
$$;

create or replace function public.manage_customer_access(target uuid, action text, enabled boolean default null)
returns text language plpgsql security definer set search_path='' as $$
declare a public.accounts; code text;
begin
 select * into a from public.accounts where id=target and not uzi_erp_archived
 and legacy_retired_at is null for update;
 if not found or (coalesce(public.is_admin(),false) or
   (public.current_user_role()='customer' and exists(select from public.accounts p
    where p.id=a.parent_id and p.id=public.current_account_id() and p.parent_id is null
    and p.status='active' and not p.uzi_erp_archived))) is not true then raise exception '无管理权限'; end if;
 if action='review' then
   if enabled is null or public.current_user_role() is distinct from 'customer'
      or not exists(select from public.accounts p where p.id=a.parent_id and p.id=public.current_account_id()
       and p.parent_id is null and p.status='active' and not p.uzi_erp_archived and p.legacy_retired_at is null)
      or a.status<>'active' then raise exception '无管理权限'; end if;
   delete from public.direct_child_orders where child_id=target;
   if not enabled then
     insert into public.direct_child_orders(child_id,owner_id,granted_by) values(target,a.parent_id,auth.uid());
   end if;
   return 'saved';
 end if;
 if action in ('balance','prices') and a.parent_id is not null and enabled is not null then
   update public.accounts set can_view_balance=case when action='balance' then enabled else can_view_balance end,
    can_view_prices=case when action='prices' then enabled else can_view_prices end where id=target;
   return 'saved';
 end if;
 if action='reset' and public.is_admin() then
   if a.user_id is not null then
     update public.users set staff_disabled=true,is_main=false where id=a.user_id and account_id=a.id and role='customer';
     if not found then raise exception '客户绑定不一致'; end if;
     update auth.users set banned_until=now()+interval '100 years' where id=a.user_id;
     delete from auth.sessions where user_id=a.user_id;
   end if;
   update public.accounts set user_id=null,login_email=null where id=target;
 elsif action='invite' and a.status='active' then
   if a.user_id is not null or exists(select from public.users where account_id=a.id and not staff_disabled)
     then raise exception '已激活，请联系管理员重置登录'; end if;
   code:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 else raise exception '操作不可用'; end if;
 update public.customer_invites set status='revoked' where account_id=target and status='pending';
 if code is not null then
   insert into public.customer_invites(account_id,token,expires_at,created_by)
   values(target,code,now()+interval '7 days',auth.uid());
 end if;
 return code;
end $$;
create or replace function public.guard_parent_review() returns trigger language plpgsql security definer set search_path='' as $$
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
     if exists(select from public.direct_child_orders d where d.child_id=child.id and d.owner_id=child.parent_id)
       then return new; end if;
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
-- Staff queues only receive released orders. Children use the scoped child_orders view.
create policy released_orders_only on public.orders as restrictive for select to authenticated
 using (parent_review in ('not_required','approved') or
   (public.current_user_role() in ('customer','fin_customer') and account_id=public.current_account_id()));

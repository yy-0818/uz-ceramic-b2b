-- Only the trusted Ledger snapshot may mint local identities. Keep login, pricing and history untouched.
create table public.ledger_policy (
 singleton boolean primary key default true check(singleton),
 mode text not null check(mode in ('off','selected','all')),
 excluded uuid[] not null default '{}', revision bigint not null default 0,
 issues jsonb not null default '{}', checked_at timestamptz
);
insert into public.ledger_policy(mode) values(case when exists(select from public.ledger_order_parents) then 'selected' else 'off' end);
alter table public.ledger_policy enable row level security;
revoke all on public.ledger_policy from public,anon,authenticated;

create function public.record_ledger_issues(problems jsonb, observed timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare old_issues jsonb; additions text;
begin
 select issues into old_issues from public.ledger_policy where checked_at is null or checked_at<=observed for update;
 if not found then return; end if;
 if problems ? 'sync' then problems:=old_issues||problems; end if;
 update public.ledger_policy set issues=problems,checked_at=observed;
 select string_agg(value,'；' order by key) into additions from jsonb_each_text(problems)
 where old_issues->>key is distinct from value;
 if additions is not null then
   insert into public.notifications(user_id,kind,title,body,link,payload)
   select id,'system','流水账客户关联异常',left(additions,450),'/admin/accounts','{}'::jsonb
   from public.users where role='admin' and not staff_disabled;
 end if;
end $$;

create function public.auto_link_ledger() returns trigger language plpgsql security definer set search_path='' as $$
declare problems jsonb:='{}'; r record; target uuid; previous timestamptz;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'SERVICE_ONLY'; end if;
 select snapshot_started_at into previous from public.customer_identity_sync_state where singleton for update;
 if previous>=new.observed_at then return new; end if;
 if new.observed_at>clock_timestamp()+interval '1 minute' then raise exception 'FUTURE_DIRECTORY'; end if;
 if jsonb_typeof(new.payload)<>'array' or jsonb_array_length(new.payload) not between 1 and 50000 then raise exception 'INVALID_DIRECTORY'; end if;
 create temporary table ledger_incoming on commit drop as
 select (c->>'id')::uuid id,trim(c->>'category') category,c->>'customer_name' label,(c->>'ledger_customer_id')::bigint num,
 (c->>'account_level')::int lvl, (c->>'is_active')::boolean active
 from jsonb_array_elements(new.payload) c;
 create unique index on pg_temp.ledger_incoming(id);
 if exists(select from pg_temp.ledger_incoming where num is null or num not between 1 and 281474976710655
  or id is distinct from ('b2b00000-0000-8000-8000-'||lpad(to_hex(num),12,'0'))::uuid
  or coalesce(length(category),0) not between 1 and 128 or nullif(trim(label),'') is null
  or active is null or coalesce(lvl,0) not between 1 and 3) then raise exception 'INVALID_DIRECTORY'; end if;
 if exists(select from pg_temp.ledger_incoming s where s.active and not exists(
   select from public.accounts a where a.uzi_erp_customer_id=s.id)) then
   lock table public.accounts in share row exclusive mode;
 end if;
 -- Missing or moved IDs must never be adopted by another login.
 select coalesce(jsonb_object_agg(a.uzi_erp_customer_id::text,
  case when s.id is null then concat(p.uzi_erp_category_key,' · ',a.uzi_erp_customer_id,' 已从目录移除')
  when a.uzi_erp_archived or p.uzi_erp_archived then concat(s.label,' · 原关联已归档')
  else concat(s.label,' · 分类变更 ',p.uzi_erp_category_key,' → ',s.category) end),'{}') into problems
 from public.accounts a join public.accounts p on p.id=a.parent_id
 left join pg_temp.ledger_incoming s on s.id=a.uzi_erp_customer_id
 where a.legacy_retired_at is null and a.uzi_erp_customer_id is not null
 and ((s.id is null and not a.uzi_erp_archived) or (s.id is not null and
 (p.uzi_erp_category_key is distinct from s.category or a.uzi_erp_archived or p.uzi_erp_archived)));
 for r in select distinct category from pg_temp.ledger_incoming s where active and not exists(select from public.accounts a where a.uzi_erp_customer_id=s.id) order by category loop
   select a.id into target from public.accounts a where a.parent_id is null and a.legacy_retired_at is null
    and a.uzi_erp_category_key=r.category;
   if exists(select from public.accounts a where a.parent_id is null and a.legacy_retired_at is null
     and coalesce(a.uzi_erp_category_key,a.account_name)=r.category and
     (a.id is distinct from target or a.uzi_erp_archived or a.status<>'active')) then
     problems:=problems||jsonb_build_object('group:'||r.category,r.category||' · 主账户不唯一、停用或已归档');
     continue;
   end if;
   if target is null then
     insert into public.accounts(account_name,company_name,account_type,address,bank,bank_account,mfo,inn,director,status,balance,is_main,uzi_erp_category_key)
     values('ERP category '||gen_random_uuid(),'-','1_public','-','-','-','-','-','-','active',0,false,r.category)
     returning id into target;
   end if;
   insert into public.accounts(parent_id,account_name,company_name,account_type,address,bank,bank_account,mfo,inn,director,status,balance,is_main,uzi_erp_customer_id)
   select target,'ERP customer '||s.id,'-',case s.lvl when 1 then '1_public' when 2 then '2_cash' else '3_export' end,'-','-','-','-','-','-','active',0,false,s.id
   from pg_temp.ledger_incoming s where s.category=r.category and s.active
    and not exists(select from public.accounts a where a.uzi_erp_customer_id=s.id);

 end loop;
 drop table pg_temp.ledger_incoming;
 update public.customer_identity_sync_state set snapshot_started_at=new.observed_at where singleton;
 perform public.record_ledger_issues(problems,new.observed_at);
 return new;
exception when others then
 perform public.record_ledger_issues(jsonb_build_object('sync','客户目录同步失败 · '||sqlstate),new.observed_at);
 return new;
end $$;
create trigger auto_link_ledger after insert or update on public.account_directory_cache
 for each row when(new.source='erp') execute function public.auto_link_ledger();

create function public.ledger_settings(p_mode text default null,p_selected uuid[] default '{}',p_excluded uuid[] default '{}',p_revision bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(),false) or not exists(select from public.users where id=auth.uid() and not staff_disabled) then raise exception 'ADMIN_ONLY'; end if;
 if p_mode is not null then
   if not coalesce(public.is_super_admin(),false) then raise exception 'SUPER_ADMIN_ONLY'; end if;
   if p_selected is null or p_excluded is null or exists(select from unnest(p_selected||p_excluded) x
     where not exists(select from public.accounts where id=x and parent_id is null and uzi_erp_category_key is not null and legacy_retired_at is null))
     then raise exception 'INVALID_PARENT'; end if;
   update public.ledger_policy set mode=p_mode,excluded=p_excluded,revision=revision+1 where revision=p_revision;
   if not found then raise exception '设置已变化，请重新打开'; end if;
   delete from public.ledger_order_parents where true;
   insert into public.ledger_order_parents select distinct unnest(p_selected);
 end if;
 return (select to_jsonb(p)||jsonb_build_object('selected',array(select parent_id from public.ledger_order_parents)) from public.ledger_policy p);
end $$;

create function public.ledger_enabled(parent uuid) returns boolean language sql stable security definer set search_path='' as $$
 select not(parent=any(excluded)) and (mode='all' or (mode='selected' and exists(select from public.ledger_order_parents where parent_id=parent)))
 from public.ledger_policy
$$;
revoke all on function public.auto_link_ledger(),public.record_ledger_issues(jsonb,timestamptz),public.ledger_enabled(uuid),
 public.ledger_settings(text,uuid[],uuid[],bigint) from public,anon,authenticated;
grant execute on function public.ledger_settings(text,uuid[],uuid[],bigint) to authenticated;
grant execute on function public.record_ledger_issues(jsonb,timestamptz) to service_role;
create or replace function public.queue_ledger_order() returns trigger language plpgsql security definer set search_path='' as $$
declare phase text;
begin
 if tg_op='INSERT' then
   if new.status='pending' and public.ledger_enabled(new.account_id)
    and exists(select from public.users u where u.id=new.created_by and not u.staff_disabled
      and u.role in ('customer','fin_customer') and u.account_id in (new.account_id,new.sub_account_id)) then
     insert into public.order_sync_outbox(order_id,state) values(new.id,case when new.parent_review='pending' then 'waiting' else 'ready' end);
   end if;
 else
   select state into phase from public.order_sync_outbox where order_id=new.id for update;
   if not found then return new; end if;
   if new.status='cancelled' and old.status<>'cancelled' then
     if phase not in ('waiting','ready') and not (phase='failed' and exists(select from public.order_sync_outbox where order_id=new.id and payload is null)) then raise exception '订单已进入流水账，请联系订单员处理'; end if;
     update public.order_sync_outbox set state='cancelled' where order_id=new.id;
   elsif new.status<>old.status and phase not in ('converted','cancelled') then
     raise exception '请先在流水账确认接单';
   elsif phase='waiting' and new.parent_review='approved' and new.status='pending' then
     update public.order_sync_outbox set state='ready' where order_id=new.id;
   end if;
 end if;
 return new;
end $$;
create or replace function public.claim_ledger_order() returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.order_sync_outbox; body jsonb; lease uuid:=gen_random_uuid();
begin
 select j.* into q from public.order_sync_outbox j join public.orders o on o.id=j.order_id
 where j.state in ('ready','sending') and j.retry_at<=now() and o.status='pending'
 and public.ledger_enabled(o.account_id)
 and exists(select from public.account_directory_cache c join public.ledger_policy policy on true
   cross join lateral jsonb_array_elements(case when c.source='erp' then c.payload else '[]' end) row_
   where c.source='erp' and c.observed_at>now()-interval '20 minutes'
   and not (policy.issues ?| array['sync','group:'||(row_->>'category'),row_->>'id'])
   and row_->>'id'=o.customer_snapshot#>>'{sub_account,uzi_erp_customer_id}'
   and row_->>'ledger_customer_id'=o.customer_snapshot->>'ledger_customer_id'
   and row_->>'category'=o.customer_snapshot#>>'{account,account_name}'
   and row_->>'is_active'='true'
   and exists(select from public.users u join public.accounts a on a.id=o.account_id
     join public.accounts b on b.parent_id=a.id and b.id=o.sub_account_id
     where u.id=o.created_by and u.role in ('customer','fin_customer') and not u.staff_disabled
       and u.account_id in (a.id,b.id) and b.uzi_erp_customer_id::text=row_->>'id'
       and a.uzi_erp_category_key=row_->>'category' and a.status='active' and b.status='active'
       and not a.uzi_erp_archived and not b.uzi_erp_archived and a.legacy_retired_at is null and b.legacy_retired_at is null))
 and o.parent_review in ('approved','not_required')
 order by j.retry_at limit 1 for update of o,j skip locked;
 if not found then return null; end if;
 body:=q.payload;
 if body is null then
   select jsonb_build_object('id',o.id,'number',o.order_no,'created',o.created_at,'parent',o.account_id,
     'sub',o.sub_account_id,'actor',o.created_by,'buyer',u.full_name,'review',o.parent_review,
     'reviewer',o.parent_reviewed_by,'reviewed',o.parent_reviewed_at,'remark',o.remark,
     'customer',o.customer_snapshot->>'ledger_customer_id','category',o.customer_snapshot#>>'{account,account_name}',
     'name',o.customer_snapshot#>>'{sub_account,account_name}','account',o.customer_snapshot#>>'{sub_account,account_type}',
     'site',o.customer_snapshot->'site_price',
     'items',(select jsonb_agg(jsonb_build_object('id',i.id,'model',p.model,'boxes',i.boxes,'area',i.m2_per_box,
       'level',i.stock_level,'color',i.color_code,'price',i.unit_price,'quote',i.price_snapshot) order by i.id)
       from public.order_items i join public.products p on p.id=i.product_id where i.order_id=o.id))
   into body from public.orders o join public.users u on u.id=o.created_by
   join public.accounts a on a.id=o.account_id join public.accounts b on b.id=o.sub_account_id and b.parent_id=a.id
   where o.id=q.order_id and a.status='active' and b.status='active' and not a.uzi_erp_archived and not b.uzi_erp_archived
     and a.legacy_retired_at is null and b.legacy_retired_at is null and not u.staff_disabled
     and u.role in ('customer','fin_customer') and u.account_id in (a.id,b.id)
     and b.uzi_erp_customer_id::text=o.customer_snapshot#>>'{sub_account,uzi_erp_customer_id}'
     and a.uzi_erp_category_key=o.customer_snapshot#>>'{account,account_name}';
 end if;
 if body->>'customer' is null or jsonb_typeof(body->'items') is distinct from 'array' then
   update public.order_sync_outbox set state='failed',last_error='客户映射或订单明细缺失' where order_id=q.order_id;
   return '{"skipped":true}'::jsonb;
 end if;
 update public.order_sync_outbox set state='sending',attempts=attempts+1,ticket=lease,
    payload=body,retry_at=now()+interval '90 seconds' where order_id=q.order_id;
 return jsonb_build_object('ticket',lease,'payload',body);
end $$;


create or replace function public.wake_ledger_orders() returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.order_sync_outbox j join public.orders o on o.id=j.order_id
   where j.state in ('ready','sending') and j.retry_at<=now() and public.ledger_enabled(o.account_id)) then return; end if;
 perform net.http_post(url:=endpoint.decrypted_secret,headers:=jsonb_build_object('Content-Type','application/json',
   'x-order-token',token.decrypted_secret),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets endpoint cross join vault.decrypted_secrets token
 where endpoint.name='ledger_order_url' and token.name='ledger_order_token';
exception when others then
 raise warning '订单推送唤醒失败，等待轮询 %',sqlstate;
end $$;

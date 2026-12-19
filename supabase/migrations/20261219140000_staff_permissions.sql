-- NULL follows the role default. An empty administrator list leaves only personal settings.
alter table public.users add column staff_permissions text[],
 add constraint staff_permissions_scope check (staff_permissions is null or (
   not is_super_admin and array_position(staff_permissions,null) is null and (
     (role='guest' and cardinality(staff_permissions)>0 and staff_permissions <@ array['products','catalog','inventory'])
     or (role='admin' and staff_permissions <@ array['products','images','catalog','inventory','receipts','prices',
       'checkout','orders','finance','warehouse','assign','accounts','chat','notifications']
       and (not (staff_permissions && array['finance','warehouse']) or 'orders'=any(staff_permissions))
       and ('images'<>all(staff_permissions) or 'products'=any(staff_permissions))
       and ('checkout'<>all(staff_permissions) or 'catalog'=any(staff_permissions)))
   )
 ));

create schema if not exists staff_access;
revoke all on schema staff_access from public;
grant usage on schema staff_access to authenticated;

create function staff_access.protect() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.role is distinct from old.role then
   new.staff_permissions:=null;
 elsif (case when tg_op='INSERT' then new.staff_permissions is not null
             else new.staff_permissions is distinct from old.staff_permissions end)
   and not public.is_super_admin() then
   raise insufficient_privilege using message='Super administrator required';
 end if;
 return new;
end $$;
create trigger protect_staff_permissions before insert or update on public.users
 for each row execute function staff_access.protect();

-- Additional restrictions only. Original policies still determine customer/guest access.
create function staff_access.permits(keys text[]) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select from public.users u where u.id=auth.uid() and
   (u.staff_disabled or (u.role in ('admin','guest') and
    not (coalesce(u.staff_permissions,case when u.role='guest' then array['products','catalog','inventory'] else keys end) && keys))))
$$;
revoke all on function staff_access.permits(text[]) from public;
grant execute on function staff_access.permits(text[]) to authenticated;

do $$
declare r record; rule text;
begin
 for r in select relname,
   case
    when relname in ('products','stock_colors') then 'products,catalog,assign,checkout,orders,prices'
    when relname in ('orders','order_items','order_status_log','order_attachments','order_changes','order_tracking_history',
      'order_requests','order_external_refs','direct_child_orders','order_sync_outbox','order_stock_holds') then 'orders'
    when relname in ('ledger_customer_price_links','ledger_product_price_links') then 'prices'
    when relname in ('finance_ledger','ledger_policy') then 'finance'
    when relname in ('customer_invites','child_inventory_grants') then 'accounts'
    when relname in ('account_products','customer_group_mappings','stock_groups') then 'assign,accounts'
    when relname like 'chat_%' or relname like 'im_%' then 'chat'
    when relname in ('notifications','notification_mutes','push_devices') then 'notifications'
    when relname='account_directory_cache' then 'finance'
   end keys
   from pg_class where relnamespace='public'::regnamespace and relrowsecurity
 loop
   if r.keys is null then continue; end if;
   rule:=format('(select staff_access.permits(%L::text[]))',string_to_array(r.keys,','));
   execute format('create policy staff_module on public.%I as restrictive for all to authenticated using (%s) with check (%s)',r.relname,rule,rule);
 end loop;
end $$;

create policy staff_product_update on public.products as restrictive for update to authenticated
 using ((select staff_access.permits('{images}'))) with check ((select staff_access.permits('{images}')));
create policy staff_product_insert on public.products as restrictive for insert to authenticated
 with check ((select staff_access.permits('{images}')));
create policy staff_product_delete on public.products as restrictive for delete to authenticated
 using ((select staff_access.permits('{images}')));
create policy staff_images on storage.objects as restrictive for all to authenticated
 using (bucket_id <> 'product-images' or (select staff_access.permits('{images}')))
 with check (bucket_id <> 'product-images' or (select staff_access.permits('{images}')));

-- Restrict existing privileged RPCs while retaining their signatures, ownership, grants and original checks.
do $$
declare f record; guard text; body text;
begin
 for f in select p.oid,p.prosrc,l.lanname,
   case
    when proname in ('order_edit_history','order_edit_catalog','request_order_change','ledger_order_status',
      'order_request_result','review_child_order') then 'orders'
    when proname in ('manage_customer_access','set_customer_main_contact','fn_regenerate_invite','fn_revoke_invite',
      'set_child_permissions') then 'accounts'
    when proname like 'rpc_chat_%' or proname in ('im_ack','im_change','im_page','im_send','im_directory',
      'im_inbox','im_page_versions','im_legacy_download','im_image_allowed','list_chat_team') then 'chat'
    when proname in ('notification_preferences','push_register','push_test') then 'notifications'
    when proname='ledger_settings' then 'finance'
   end as permission
 from pg_proc p join pg_language l on l.oid=p.prolang
 where pronamespace='public'::regnamespace and prosecdef and prorettype<>'trigger'::regtype
 loop
   if f.permission is null then continue; end if;
   guard:=format('staff_access.permits(array[%L])',f.permission);
   if f.lanname='plpgsql' then
     body:=format(E'begin\n if not %s then raise insufficient_privilege using message=''Staff permission required''; end if;\n%s;\nend',guard,rtrim(f.prosrc,E' ;\t\n\r'));
   elsif f.lanname='sql' then
     body:=format(E'select * from (\n%s\n) as permitted_result where %s',rtrim(f.prosrc,E' ;\t\n\r'),guard);
   else raise exception 'Unsupported function language %',f.lanname;
   end if;
   execute replace(pg_get_functiondef(f.oid),f.prosrc,body);
 end loop;
end $$;

-- Directory readers need account names. Only account managers may change them.
create policy staff_account_changes on public.accounts as restrictive for update to authenticated
 using ((select staff_access.permits('{accounts}'))) with check ((select staff_access.permits('{accounts}')));
create policy staff_account_create on public.accounts as restrictive for insert to authenticated
 with check ((select staff_access.permits('{accounts}')));
create policy staff_account_remove on public.accounts as restrictive for delete to authenticated
 using ((select staff_access.permits('{accounts}')));
create policy staff_customer_changes on public.users as restrictive for update to authenticated
 using (id=auth.uid() or (select staff_access.permits('{accounts}')))
 with check (id=auth.uid() or (select staff_access.permits('{accounts}')));
create policy staff_customer_create on public.users as restrictive for insert to authenticated
 with check ((select staff_access.permits('{accounts}')));
create policy staff_customer_remove on public.users as restrictive for delete to authenticated
 using ((select staff_access.permits('{accounts}')));

create function staff_access.order_transition() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user='authenticated' and new.status is distinct from old.status and (
    (new.status='accounted' and not staff_access.permits('{finance}')) or
    (new.status='shipped' and not staff_access.permits('{warehouse}'))
 ) then raise insufficient_privilege using message='Staff permission required'; end if;
 return new;
end $$;
create trigger staff_transition before update of status on public.orders
 for each row execute function staff_access.order_transition();

-- Do not deliver an order or chat preview after the corresponding grant is removed.
create policy staff_notification_content on public.notifications as restrictive for select to authenticated using (
 case when kind='order_status' then (select staff_access.permits('{orders}'))
      when kind='chat_message' then (select staff_access.permits('{chat}'))
      when kind='stock_receipt' then (select staff_access.permits('{receipts}'))
      else true end
);
create function staff_access.filter_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.push_devices d join public.users u on u.id=d.user_id
   where d.id=new.device and (u.staff_disabled or u.role='guest' or (u.role='admin' and u.staff_permissions is not null
   and not (u.staff_permissions @> array['notifications',case public.push_category(new.kind)
    when 'chat_message' then 'chat' when 'order_status' then 'orders' when 'stock_receipt' then 'receipts'
    else 'notifications' end])))) then return null; end if;
 return new;
end $$;
create trigger staff_push before insert on public.push_jobs for each row execute function staff_access.filter_push();
create function staff_access.cancel_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.push_jobs j using public.push_devices d where d.user_id=new.id and j.device=d.id;
 return new;
end $$;
create trigger staff_cancel_push after update of role,staff_permissions,staff_disabled on public.users
 for each row when (new.role is distinct from old.role or new.staff_permissions is distinct from old.staff_permissions
 or new.staff_disabled is distinct from old.staff_disabled) execute function staff_access.cancel_push();

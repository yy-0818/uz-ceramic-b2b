-- Bind grants to the family. Moving a child never transfers a reservation grant.
create table public.child_inventory_grants (
  child_id uuid primary key references public.accounts(id) on delete cascade,
  parent_id uuid not null references public.accounts(id) on delete cascade,
  inventory boolean not null default true,
  reservations boolean not null default false
);
alter table public.child_inventory_grants enable row level security;
revoke all on public.child_inventory_grants from public,anon,authenticated;

create function public.child_inventory_access(p_user uuid default auth.uid())
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('inventory',coalesce(g.inventory,true),'reservations',coalesce(g.reservations,false),
   'parent',p.id,'child',c.id)
 from public.users u join public.accounts c on c.id=u.account_id
 join public.accounts p on p.id=c.parent_id
 left join public.child_inventory_grants g on g.child_id=c.id and g.parent_id=p.id
 where u.id=p_user and (auth.uid()=p_user or auth.role()='service_role')
 and u.role in ('customer','fin_customer') and not u.staff_disabled
 and p.parent_id is null and p.status='active' and c.status='active'
 and not p.uzi_erp_archived and not c.uzi_erp_archived
 and p.legacy_retired_at is null and c.legacy_retired_at is null
$$;
revoke all on function public.child_inventory_access(uuid) from public,anon;
grant execute on function public.child_inventory_access(uuid) to authenticated,service_role;

-- Keep product browsing independent of access to the dedicated inventory report.
create view public.child_orderable_inventory with (security_invoker=true) as
 select v.* from public.v_products_with_colors v
 join public.products p on p.id=v.product_id
 where (select public.child_inventory_access()->>'inventory')='true'
 and exists(select from public.customer_group_mappings m where m.is_active
   and m.account_id=(select (public.child_inventory_access()->>'parent')::uuid)
   and m.customer_group=p.stock_group);
revoke all on public.child_orderable_inventory from public,anon;
grant select on public.child_orderable_inventory to authenticated;

create or replace function public.customer_children() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.account_name,
   'active',c.status='active','bound',c.user_id is not null,
   'review',not exists(select from public.direct_child_orders d where d.child_id=c.id and d.owner_id=p.id),
   'inventory',coalesce(g.inventory,true),'reservations',coalesce(g.reservations,false),
   'balance',c.can_view_balance,'prices',c.can_view_prices) order by c.account_name),'[]')
 from public.accounts c join public.accounts p on p.id=c.parent_id
 left join public.child_inventory_grants g on g.child_id=c.id and g.parent_id=p.id
 where p.id=public.current_account_id() and public.current_user_role()='customer'
 and p.parent_id is null and p.status='active' and not p.uzi_erp_archived and p.legacy_retired_at is null
 and not c.uzi_erp_archived and c.legacy_retired_at is null
$$;

create function public.set_child_permissions(targets uuid[], permission text, enabled boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=public.current_account_id(); item uuid; changed integer:=0;
begin
 if public.current_user_role() is distinct from 'customer' or enabled is null or permission is null
   or permission not in ('balance','prices','review','inventory','reservations')
   or coalesce(cardinality(targets),0)=0 or not exists(select from public.accounts p
     where p.id=owner_id and p.parent_id is null and p.status='active' and not p.uzi_erp_archived
     and p.legacy_retired_at is null) then raise insufficient_privilege; end if;
 for item in select c.id from public.accounts c where c.id=any(targets) and c.parent_id=owner_id
   and c.status='active' and not c.uzi_erp_archived and c.legacy_retired_at is null order by c.id for update
 loop
   if permission in ('balance','prices','review') then
     perform public.manage_customer_access(item,permission,enabled);
   else
     insert into public.child_inventory_grants as g(child_id,parent_id,inventory,reservations)
     values(item,owner_id,case when permission='inventory' then enabled else true end,
       case when permission='reservations' then enabled else false end)
     on conflict(child_id) do update set parent_id=excluded.parent_id,
       inventory=case when permission='inventory' or g.parent_id<>excluded.parent_id then excluded.inventory else g.inventory end,
       reservations=case when permission='reservations' or g.parent_id<>excluded.parent_id then excluded.reservations else g.reservations end;
   end if;
   changed:=changed+1;
 end loop;
 if changed<>cardinality(targets) then raise insufficient_privilege; end if;
 return changed;
end $$;
revoke all on function public.set_child_permissions(uuid[],text,boolean) from public,anon;
grant execute on function public.set_child_permissions(uuid[],text,boolean) to authenticated;
notify pgrst,'reload schema';

-- Clerk is a restricted admin profile so existing module policies apply.
alter table public.users add column is_clerk boolean not null default false,
 add column edit_staff boolean not null default false,
 add constraint clerk_scope check (not is_clerk or
 (role='admin' and not is_super_admin and staff_permissions is not null
 and staff_permissions <@ array['products','catalog','inventory','prices','checkout','orders','chat','notifications','receipts'])),
 add constraint editor_scope check (not edit_staff or (role='admin' and not is_clerk and not is_super_admin));

create or replace function staff_access.protect() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
   if current_user='authenticated' and (new.is_clerk or new.edit_staff or new.staff_permissions is not null)
      and not public.is_super_admin() then raise insufficient_privilege; end if;
   if not new.is_clerk then return new; end if;
 else
   if (new.is_clerk,new.edit_staff,new.staff_permissions) is distinct from
      (old.is_clerk,old.edit_staff,old.staff_permissions) and not public.is_super_admin()
      then raise insufficient_privilege; end if;
   if (new.role,new.is_clerk) is not distinct from (old.role,old.is_clerk) then return new; end if;
 end if;
 new.edit_staff:=false;
 new.staff_permissions:=case when new.is_clerk then array['products','catalog','inventory','prices','checkout','orders'] end;
 return new;
end $$;

create trigger signal_staff_profile after update on public.users for each row
 when ((new.edit_staff,new.is_clerk,new.full_name,new.phone) is distinct from
       (old.edit_staff,old.is_clerk,old.full_name,old.phone) and new.role in ('admin','guest'))
 execute function staff_access.signal_change();

create function staff_access.profile_editor() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.users where id=auth.uid() and role='admin' and not staff_disabled and (is_super_admin or edit_staff))
$$;
revoke all on function staff_access.profile_editor() from public,anon,authenticated;

create function public.edit_staff_profile(p_id uuid,p_name text,p_phone text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not staff_access.profile_editor() then raise insufficient_privilege; end if;
 if nullif(btrim(p_name),'') is null or length(p_name)>100 or length(p_phone)>40 then raise invalid_parameter_value; end if;
 update public.users set full_name=btrim(p_name),phone=nullif(btrim(p_phone),'')
 where id=p_id and not staff_disabled and not is_super_admin and role in ('admin','guest','checker','warehouse','finance');
 if not found then raise insufficient_privilege; end if;
end $$;
revoke all on function public.edit_staff_profile(uuid,text,text) from public,anon;
grant execute on function public.edit_staff_profile(uuid,text,text) to authenticated;

create or replace function public.managed_accounts(p_tests boolean) returns json
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_super_admin() then
    if p_tests is distinct from false or not staff_access.profile_editor() then raise insufficient_privilege; end if;
    return json_build_object('members',(select coalesce(json_agg(m),'[]') from (
      select id,full_name,phone,role,is_clerk,created_at from public.users
      where role in ('admin','guest','checker','warehouse','finance') and not is_super_admin and not staff_disabled
      order by full_name
    ) m));
  end if;
  return json_build_object(
    'members', (select coalesce(json_agg(row_to_json(m) order by m.created_at desc),'[]') from (
      select u.id,u.full_name,u.phone,u.role,u.is_clerk,u.is_super_admin,u.created_at,
        coalesce(nullif(a.email,''),a.phone) email,s.category,s.scopes
      from public.users u join auth.users a on a.id=u.id
      left join (
        select user_id,min(category) category,array_agg(category order by category) scopes
        from public.test_stock_scopes group by user_id
      ) s on s.user_id=u.id
      where not u.staff_disabled and case when p_tests then u.role='test_customer'
        else u.role in ('admin','guest','checker','warehouse','finance') end
    ) m),
    'categories', case when p_tests then (select json_agg(distinct category order by category)
      from public.ledger_stock_access where category <> '') end);
end $$;


create or replace function public.fn_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  provisioned_role text := new.raw_app_meta_data->>'staff_role';
begin
  if provisioned_role in ('admin', 'clerk', 'guest', 'test_customer') then
    insert into public.users (id, account_id, role, is_clerk, is_main, full_name, phone)
    values (new.id, '00000000-0000-0000-0000-000000000000', case when provisioned_role='clerk' then 'admin' else provisioned_role end, provisioned_role='clerk',
      false, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.raw_user_meta_data->>'phone')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;


create or replace function public.set_staff_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise insufficient_privilege using message = 'Super administrator required';
  end if;
  if p_role is null or p_role not in ('admin','clerk','guest') then
    raise invalid_parameter_value using message = 'Invalid staff role';
  end if;
  update public.users set role = case when p_role='clerk' then 'admin' else p_role end, is_clerk=p_role='clerk'
  where id = p_user_id and role in ('admin', 'guest', 'checker', 'warehouse', 'finance') and not is_super_admin and not staff_disabled;
  if not found then
    raise invalid_parameter_value using message = 'Staff account cannot be changed';
  end if;
end;
$$;

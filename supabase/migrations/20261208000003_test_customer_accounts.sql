alter table public.users drop constraint users_role_check;
alter table public.users add constraint users_role_check
  check (role in ('admin', 'guest', 'checker', 'warehouse', 'finance', 'customer', 'fin_customer', 'test_customer'));

-- Test logins can read their own identity, with the same restrictions on
-- business tables and chat procedures as catalog-only staff.
create function public.is_test_customer()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid() and u.role = 'test_customer' and not u.staff_disabled
  );
$$;

create or replace function public.staff_catalog_only()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users u where u.id = auth.uid()
      and (u.staff_disabled or u.role in ('guest', 'checker', 'warehouse', 'finance', 'test_customer'))
  );
$$;

drop policy users_require_live_identity on public.users;
create policy users_require_live_identity on public.users as restrictive for all to authenticated
  using (public.current_user_role() is not null or
    (id = auth.uid() and (public.is_catalog_guest() or public.is_test_customer())))
  with check (public.current_user_role() is not null);

create or replace function public.fn_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  provisioned_role text := new.raw_app_meta_data->>'staff_role';
begin
  if provisioned_role in ('admin', 'guest', 'test_customer') then
    insert into public.users (id, account_id, role, is_main, full_name, phone)
    values (new.id, '00000000-0000-0000-0000-000000000000', provisioned_role,
      false, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.raw_user_meta_data->>'phone')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

-- Protect order creation even from a security-definer path.
create function public.reject_test_customer_order()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_test_customer() then
    raise insufficient_privilege using message = 'Test customers cannot create orders';
  end if;
  return null;
end;
$$;

create trigger test_customer_order_guard before insert on public.orders
for each statement execute function public.reject_test_customer_order();

-- GoTrue may write server-owned app metadata after inserting the auth row.
create or replace function public.fn_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  staff_role text := new.raw_app_meta_data->>'staff_role';
begin
  if staff_role in ('admin', 'guest') then
    insert into public.users (id, account_id, role, is_main, full_name, phone)
    values (new.id, '00000000-0000-0000-0000-000000000000', staff_role,
      false, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.raw_user_meta_data->>'phone')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

create or replace trigger trg_handle_new_user
after insert or update of raw_app_meta_data on auth.users
for each row execute function public.fn_handle_new_user();

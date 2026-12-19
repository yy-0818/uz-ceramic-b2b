-- Realtime only carries an invalidation marker. Never publish the users table.
create table public.staff_access_revision (
  user_id uuid primary key references public.users(id) on delete cascade,
  revision bigint not null default 1
);
alter table public.staff_access_revision enable row level security;
revoke all on public.staff_access_revision from public, anon, authenticated;
grant select on public.staff_access_revision to authenticated;
create policy own_staff_revision on public.staff_access_revision for select to authenticated
  using (user_id = (select auth.uid()));

create function staff_access.signal_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.staff_access_revision as marker(user_id) values(new.id)
    on conflict(user_id) do update set revision=marker.revision+1;
  return new;
end $$;
revoke all on function staff_access.signal_change() from public, anon, authenticated;

create trigger signal_staff_change after update on public.users for each row
when ((old.role in ('admin','guest') or new.role in ('admin','guest')) and
  (old.role,old.staff_permissions,old.is_super_admin,old.staff_disabled)
   is distinct from (new.role,new.staff_permissions,new.is_super_admin,new.staff_disabled))
execute function staff_access.signal_change();

alter publication supabase_realtime add table public.staff_access_revision;

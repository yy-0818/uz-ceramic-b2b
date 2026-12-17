-- Snapshot the authenticated creator, including when an older invitation is regenerated.
create function public.set_invite_creator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  if new.created_by is not null then
    select nullif(btrim(u.full_name), '') into new.created_by_name
    from public.users u where u.id = new.created_by;
  end if;
  return new;
end $$;
revoke all on function public.set_invite_creator() from public, anon, authenticated;
create trigger set_invite_creator before insert on public.customer_invites
for each row execute function public.set_invite_creator();

update public.customer_invites i
set created_by_name = btrim(u.full_name)
from public.users u
where i.created_by = u.id and nullif(btrim(i.created_by_name), '') is null
  and nullif(btrim(u.full_name), '') is not null;

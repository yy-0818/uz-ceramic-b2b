-- Keep the existing im_change sender, room and staff permission checks intact.
create function public.im_check_removal_window()
returns trigger language plpgsql set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
begin
  if old.created_at > checked_at or checked_at >= old.created_at + interval '1 hour' then
    raise exception 'REMOVE_EXPIRED';
  end if;
  return new;
end;
$$;
revoke all on function public.im_check_removal_window() from public, anon, authenticated;
create trigger im_removal_window before update of removed on public.im_messages
for each row when (new.removed and not old.removed)
execute function public.im_check_removal_window();

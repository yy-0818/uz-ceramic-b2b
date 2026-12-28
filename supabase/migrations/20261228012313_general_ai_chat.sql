-- Keep stock scopes unchanged. Only an explicit chat grant can open the
-- advice-only path for a clerk, even when they also have inventory access.
create or replace function public.tp_ai_actor(who uuid) returns text
language sql stable security definer set search_path='' as $$
 select case
   when public.tp_customer_ai_enabled(who) then 'customer'
   when exists (
     select from public.users u join public.accounts a on a.id=u.account_id
     where u.id=who and u.role='admin' and not u.is_clerk and not u.staff_disabled
       and a.legacy_retired_at is null and a.status='active'
       and (u.is_super_admin or u.staff_permissions is null or
         ('chat'=any(u.staff_permissions) and u.staff_permissions && array['catalog','inventory']))
   ) then 'admin'
   when exists (
     select from public.tp_ai_pilot p join public.users u on u.id=p.user_id
     where p.user_id=who and p.enabled and p.waiting_since is null and p.reply is null
       and u.role='test_customer' and not u.staff_disabled
   ) then 'test'
   when exists (
     select from public.users u join public.accounts a on a.id=u.account_id
     where u.id=who and u.role='admin' and not u.staff_disabled
       and a.legacy_retired_at is null and a.status='active'
       and 'chat'=any(u.staff_permissions)
   ) then 'general'
 end
$$;
revoke all on function public.tp_ai_actor(uuid) from public,anon,authenticated;

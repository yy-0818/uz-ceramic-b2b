-- users.account_id is the business identity. accounts.user_id remains the original contact.
create or replace function public.manage_customer_access(target uuid, action text, enabled boolean default null)
returns text language plpgsql security definer set search_path='' as $$
declare a public.accounts; code text;
begin
 if not staff_access.permits(array['accounts']) then raise insufficient_privilege; end if;
 select * into a from public.accounts where id=target and not uzi_erp_archived
 and legacy_retired_at is null for update;
 if not found or (coalesce(public.is_admin(),false) or
   (public.current_user_role()='customer' and exists(select from public.accounts p
    where p.id=a.parent_id and p.id=public.current_account_id() and p.parent_id is null
    and p.status='active' and not p.uzi_erp_archived))) is not true then raise exception '无管理权限'; end if;
 if action='review' then
   if enabled is null or public.current_user_role() is distinct from 'customer'
      or not exists(select from public.accounts p where p.id=a.parent_id and p.id=public.current_account_id()
       and p.parent_id is null and p.status='active' and not p.uzi_erp_archived and p.legacy_retired_at is null)
      or a.status<>'active' then raise exception '无管理权限'; end if;
   delete from public.direct_child_orders where child_id=target;
   if not enabled then
     insert into public.direct_child_orders(child_id,owner_id,granted_by) values(target,a.parent_id,auth.uid());
   end if;
   return 'saved';
 end if;
 if action in ('balance','prices') and a.parent_id is not null and enabled is not null then
   update public.accounts set can_view_balance=case when action='balance' then enabled else can_view_balance end,
    can_view_prices=case when action='prices' then enabled else can_view_prices end where id=target;
   return 'saved';
 end if;
 if action='reset' and public.is_admin() then
   -- A parent reset must not leave secondary credentials active.
   if a.parent_id is null then
     with disabled as (
       update public.users set staff_disabled=true,is_main=false
       where account_id=a.id and role='customer' and not staff_disabled returning id
     ), banned as (
       update auth.users set banned_until=now()+interval '100 years' where id in (select id from disabled)
     ) delete from auth.sessions where user_id in (select id from disabled);
   elsif a.user_id is not null then
     update public.users set staff_disabled=true,is_main=false where id=a.user_id and account_id=a.id and role='customer';
     if not found then raise exception '客户绑定不一致'; end if;
     update auth.users set banned_until=now()+interval '100 years' where id=a.user_id;
     delete from auth.sessions where user_id=a.user_id;
   end if;
   update public.accounts set user_id=null,login_email=null where id=target;
 elsif action='invite' and a.status='active' then
   if a.parent_id is not null and (a.user_id is not null or exists(select from public.users where account_id=a.id and not staff_disabled))
     then raise exception '已激活，请联系管理员重置登录'; end if;
   code:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 else raise exception '操作不可用'; end if;
 update public.customer_invites set status='revoked' where account_id=target and status='pending' and (a.parent_id is not null or action='reset');
 if code is not null then
   insert into public.customer_invites(account_id,token,expires_at,created_by)
   values(target,code,now()+interval '7 days',auth.uid());
 end if;
 return code;
end $$;
create or replace function public.get_customer_invite_info(p_token text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public as $$
  select jsonb_build_object('account_id', a.id, 'expires_at', i.expires_at, 'login_email', '')
  from public.customer_invites i join public.accounts a on a.id = i.account_id
  where i.token = p_token and i.status = 'pending' and i.used_at is null and i.expires_at > now()
    and (a.parent_id is null or a.user_id is null) and a.status = 'active' and not a.uzi_erp_archived
    and a.legacy_retired_at is null;
$$;
revoke all on function public.get_customer_invite_info(text) from public;
grant execute on function public.get_customer_invite_info(text) to anon, authenticated, service_role;
create or replace function public.prepare_customer_invite(p_invite_id uuid, p_login_email text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  attempt_row public.customer_invite_auth_attempts;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception '邀请绑定仅允许服务端执行'; end if;
  if p_invite_id is null or nullif(btrim(p_login_email), '') is null then raise exception '邀请绑定参数无效'; end if;
  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found or invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期、已使用或已作废';
  end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.legacy_retired_at is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户账号不可用';
  end if;

  if account_row.parent_id is not null and account_row.user_id is not null and account_row.user_id is distinct from invite_row.auth_user_id then
    raise exception '客户账号已绑定其他登录账号';
  end if;
  insert into public.customer_invite_auth_attempts(invite_id, login_email)
    values (p_invite_id, lower(btrim(p_login_email))) on conflict(invite_id) do nothing;
  select * into attempt_row from public.customer_invite_auth_attempts where invite_id = p_invite_id;
  if attempt_row.login_email <> lower(btrim(p_login_email)) then
    raise exception '邀请邮箱已变化，请管理员重新生成邀请';
  end if;
  return jsonb_build_object('creation_key', attempt_row.creation_key, 'auth_user_id', invite_row.auth_user_id);
end;
$$;
revoke all on function public.prepare_customer_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.prepare_customer_invite(uuid, text) to service_role;

create or replace function public.claim_customer_invite_user(
  p_invite_id uuid,
  p_user_id uuid,
  p_login_email text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  auth_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception '邀请绑定仅允许服务端执行';
  end if;
  if p_invite_id is null or p_user_id is null or nullif(btrim(p_login_email), '') is null then
    raise exception '邀请绑定参数无效';
  end if;

  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found then raise exception '邀请不存在'; end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.legacy_retired_at is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户账号不可用';
  end if;
  if not exists(select from public.customer_invite_auth_attempts
    where invite_id=p_invite_id and login_email=lower(btrim(p_login_email))) then
    raise exception '邀请邮箱不一致';
  end if;
  select lower(btrim(email)) into auth_email from auth.users where id = p_user_id;
  if auth_email is null or auth_email <> lower(btrim(p_login_email)) then
    raise exception '登录账号邮箱与邀请邮箱不一致';
  end if;
  if invite_row.status = 'used' then
    if invite_row.used_by = p_user_id and (account_row.parent_id is null or account_row.user_id = p_user_id)
      and invite_row.auth_user_id = p_user_id and exists (
        select 1 from public.users u where u.id = p_user_id and u.account_id = account_row.id and u.role = 'customer' and not u.staff_disabled
      ) then
      return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
    end if;
    raise exception '邀请已由其他账号使用';
  end if;
  if invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期或已作废';
  end if;
  if invite_row.auth_user_id is not null and invite_row.auth_user_id <> p_user_id then
    raise exception '邀请已绑定其他登录账号';
  end if;
  if account_row.parent_id is not null and account_row.user_id is not null and account_row.user_id <> p_user_id then
    raise exception '客户账号已绑定其他登录账号';
  end if;
  if exists (select 1 from public.accounts a where a.user_id = p_user_id and a.id <> account_row.id) then
    raise exception '该登录账号已绑定其他客户';
  end if;
  if exists (
    select 1 from public.users u
    where u.id = p_user_id and (u.staff_disabled or u.account_id is distinct from account_row.id or u.role is distinct from 'customer')
  ) then
    raise exception '该登录账号已属于其他业务账号';
  end if;

  update public.customer_invites set auth_user_id = p_user_id where id = invite_row.id;
  return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'claimed');
end;
$$;

create or replace function public.complete_customer_invite_binding(
  p_invite_id uuid,
  p_user_id uuid,
  p_login_email text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invite_row public.customer_invites;
  account_row public.accounts;
  auth_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception '邀请绑定仅允许服务端执行';
  end if;
  if p_invite_id is null or p_user_id is null or nullif(btrim(p_login_email), '') is null then
    raise exception '邀请绑定参数无效';
  end if;
  select * into invite_row from public.customer_invites where id = p_invite_id for update;
  if not found then raise exception '邀请不存在'; end if;
  select * into account_row from public.accounts where id = invite_row.account_id for update;
  if not found or account_row.legacy_retired_at is not null or account_row.status <> 'active' or coalesce(account_row.uzi_erp_archived, false) then
    raise exception '邀请关联的客户账号不可用';
  end if;
  if not exists(select from public.customer_invite_auth_attempts
    where invite_id=p_invite_id and login_email=lower(btrim(p_login_email))) then
    raise exception '邀请邮箱不一致';
  end if;
  select lower(btrim(email)) into auth_email from auth.users where id = p_user_id;
  if auth_email is null or auth_email <> lower(btrim(p_login_email)) then
    raise exception '登录账号邮箱与邀请邮箱不一致';
  end if;
  if invite_row.status = 'used' then
    if invite_row.used_by = p_user_id and (account_row.parent_id is null or account_row.user_id = p_user_id)
      and invite_row.auth_user_id = p_user_id and exists (
        select 1 from public.users u where u.id = p_user_id and u.account_id = account_row.id and u.role = 'customer' and not u.staff_disabled
      ) then
      return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
    end if;
    raise exception '邀请已由其他账号使用';
  end if;
  if invite_row.status <> 'pending' or invite_row.used_at is not null or invite_row.expires_at <= now() then
    raise exception '邀请已过期或已作废';
  end if;
  if invite_row.auth_user_id is distinct from p_user_id then
    raise exception '邀请尚未预留给该登录账号';
  end if;
  if account_row.parent_id is not null and account_row.user_id is not null and account_row.user_id <> p_user_id then
    raise exception '客户账号已绑定其他登录账号';
  end if;
  if exists (select 1 from public.accounts a where a.user_id = p_user_id and a.id <> account_row.id) then
    raise exception '该登录账号已绑定其他客户';
  end if;
  if exists (
    select 1 from public.users u
    where u.id = p_user_id and (u.staff_disabled or u.account_id is distinct from account_row.id or u.role is distinct from 'customer')
  ) then
    raise exception '该登录账号已属于其他业务账号';
  end if;
  if account_row.parent_id is not null and exists (select 1 from public.users u where u.account_id = account_row.id and u.id <> p_user_id and u.is_main) then
    raise exception '客户账号已有其他主登录账号';
  end if;

  update public.accounts set user_id = p_user_id,login_email=lower(btrim(p_login_email)) where id = account_row.id and user_id is null;
  insert into public.users(id, account_id, role, is_main, full_name)
    values (p_user_id, account_row.id, 'customer', coalesce(account_row.user_id,p_user_id)=p_user_id, btrim(p_login_email))
    on conflict (id) do update set account_id = excluded.account_id,
      role = excluded.role, is_main = excluded.is_main, updated_at = now()
    where users.account_id=excluded.account_id and users.role='customer' and not users.staff_disabled;
  if not found then raise exception '客户登录绑定冲突'; end if;
  update public.customer_invites set used_at = now(), used_by = p_user_id, status = 'used'
    where id = invite_row.id;
  return jsonb_build_object('account_id', account_row.id, 'user_id', p_user_id, 'status', 'used');
end;
$$;

revoke all on function public.claim_customer_invite_user(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_customer_invite_binding(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_customer_invite_user(uuid, uuid, text) to service_role;
grant execute on function public.complete_customer_invite_binding(uuid, uuid, text) to service_role;

-- Batch creation reuses the guarded action and rolls back all codes on failure.
create function public.invite_parent_logins(target uuid, quantity integer)
returns text[] language plpgsql security invoker set search_path='' as $$
declare codes text[] := '{}';
begin
 if quantity is null or quantity not between 1 and 20 or not exists(
   select from public.accounts where id=target and parent_id is null
 ) then raise exception 'Invalid parent or invitation count'; end if;
 for i in 1..quantity loop
   codes:=array_append(codes,public.manage_customer_access(target,'invite',null));
 end loop;
 return codes;
end $$;
revoke all on function public.invite_parent_logins(uuid,integer) from public,anon;
grant execute on function public.invite_parent_logins(uuid,integer) to authenticated;

-- Keep the installed staff permission wrappers, child binding checks and per-device filters.
do $$
declare f record;
begin
 for f in select oid,prosrc from pg_proc where pronamespace='public'::regnamespace
   and proname in ('im_directory','push_review','push_im','fn_order_status_notify','push_claim')
   and prosrc like '%a.user_id=u.id%'
 loop
   execute replace(pg_get_functiondef(f.oid),f.prosrc,replace(f.prosrc,'a.user_id=u.id',
     '(a.user_id=u.id or (a.parent_id is null and a.user_id is not null and u.account_id=a.id and u.role=''customer'' and not u.staff_disabled))'));
 end loop;
end $$;

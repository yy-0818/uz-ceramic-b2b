-- PostgREST loads safeupdate for authenticator sessions. Scope writes to the policy singleton.
create or replace function public.record_ledger_issues(problems jsonb, observed timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare old_issues jsonb; additions text;
begin
 select issues into old_issues from public.ledger_policy where checked_at is null or checked_at<=observed for update;
 if not found then return; end if;
 if problems ? 'sync' then problems:=old_issues||problems; end if;
 update public.ledger_policy set issues=problems,checked_at=observed where singleton;
 select string_agg(value,'；' order by key) into additions from jsonb_each_text(problems)
 where old_issues->>key is distinct from value;
 if additions is not null then
   insert into public.notifications(user_id,kind,title,body,link,payload)
   select id,'system','流水账客户关联异常',left(additions,450),'/admin/accounts','{}'::jsonb
   from public.users where role='admin' and not staff_disabled;
 end if;
end $$;

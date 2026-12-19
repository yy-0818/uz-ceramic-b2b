-- An empty list is fail-closed. Apply the pilot only after reconciling both data sources.
alter table public.reservation_rollout add column allowed_parents uuid[] not null default '{}';
create or replace function public.reservation_parent(actor uuid) returns uuid language sql stable security definer set search_path='' as $$
 select p.id from public.users u join public.accounts a on a.id=u.account_id
 join public.accounts p on p.id=coalesce(a.parent_id,a.id)
 left join public.child_inventory_grants g on g.child_id=a.id and g.parent_id=p.id
 where exists(select from public.reservation_rollout r where r.enabled and p.id=any(r.allowed_parents))
 and public.ledger_enabled(p.id) and u.id=actor and u.role in ('customer','fin_customer') and not u.staff_disabled
 and p.parent_id is null and p.status='active' and a.status='active'
 and not p.uzi_erp_archived and not a.uzi_erp_archived and p.legacy_retired_at is null and a.legacy_retired_at is null
 and (a.id=p.id or (a.user_id=u.id and g.reservations))
$$;

create or replace function public.reservation_ordering_enabled() returns boolean
language sql stable security definer set search_path='' as $$
 select public.reservation_parent(auth.uid()) is not null
$$;

-- The gateway validates the project JWT. The function independently validates the cron token.
do $install$
begin
 if not exists(select from vault.decrypted_secrets where name='ledger_inventory_gateway_jwt'
   and decrypted_secret like 'eyJ%.%.%') then raise exception 'Missing ledger_inventory_gateway_jwt';end if;
 perform cron.alter_job(jobid,command:=$job$
  select net.http_post(
    url := endpoint.decrypted_secret,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || gateway.decrypted_secret,
      'x-ledger-inventory-token', token.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets endpoint
  cross join vault.decrypted_secrets token
  cross join vault.decrypted_secrets gateway
  where gateway.name='ledger_inventory_gateway_jwt' and endpoint.name = 'ledger_inventory_sync_url'
    and token.name = 'ledger_inventory_cron_token';
$job$) from cron.job where jobname='sync-ledger-inventory';

 if not found then raise exception 'Inventory cron not found';end if;
end $install$;

create table public.account_directory_cache (
  source text primary key check (source in ('erp', 'ledger', 'rates')),
  payload jsonb not null check (jsonb_typeof(payload) in ('array', 'object')),
  observed_at timestamptz not null,
  changed_at timestamptz not null
);

alter table public.account_directory_cache enable row level security;
revoke all on public.account_directory_cache from public, anon, authenticated;
grant select, insert, update on public.account_directory_cache to service_role;

create table public.account_directory_revision (
  id integer primary key check (id = 1),
  revision bigint not null default 0,
  changed_at timestamptz not null default now()
);

insert into public.account_directory_revision (id) values (1);
alter table public.account_directory_revision enable row level security;
revoke all on public.account_directory_revision from public, anon, authenticated;
grant select on public.account_directory_revision to authenticated;
create policy account_directory_revision_admin_read on public.account_directory_revision for select to authenticated
using (public.is_admin());
alter publication supabase_realtime add table public.account_directory_revision;

create function public.store_account_directory_cache(p_snapshots jsonb, p_observed_at timestamptz)
returns text[] language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  entry record;
  previous public.account_directory_cache;
  changed text[] := '{}';
begin
  perform pg_advisory_xact_lock(2026120900);
  for entry in select key, value from jsonb_each(p_snapshots) order by key loop
    select * into previous from public.account_directory_cache where source = entry.key;
    if found and previous.observed_at >= p_observed_at then
      continue;
    end if;
    -- Transport timestamps change independently of the published rate.
    if previous.payload is not distinct from entry.value then
      update public.account_directory_cache set observed_at = p_observed_at where source = entry.key;
      continue;
    end if;
    changed := array_append(changed, entry.key);
    insert into public.account_directory_cache (source, payload, observed_at, changed_at)
    values (entry.key, entry.value, p_observed_at,
      p_observed_at)
    on conflict (source) do update set payload = excluded.payload,
      observed_at = excluded.observed_at, changed_at = excluded.changed_at;
  end loop;
  if cardinality(changed) > 0 then
    update public.account_directory_revision
    set revision = revision + 1, changed_at = now()
    where id = 1;
  end if;
  return changed;
end;
$$;
revoke all on function public.store_account_directory_cache(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.store_account_directory_cache(jsonb, timestamptz) to service_role;

-- Local association edits also invalidate open account management pages.
create function public.notify_account_directory_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  update public.account_directory_revision set revision = revision + 1, changed_at = now() where id = 1;
  return null;
end;
$$;
revoke all on function public.notify_account_directory_change() from public, anon, authenticated;
create trigger account_directory_associations_changed
after insert or delete or update of parent_id, is_main, login_email, status, uzi_erp_customer_id, uzi_erp_archived,
  uzi_erp_category_key, legacy_retired_at
on public.accounts for each statement execute function public.notify_account_directory_change();

select cron.schedule('refresh-account-directory', '*/5 * * * *', $job$
  select net.http_post(
    url := config.value->>'url',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (config.value->>'anon'),
      'x-account-directory-token', config.value->>'token'
    ),
    body := '{"action":"refresh-cache"}'::jsonb,
    timeout_milliseconds := 90000
  )
  from vault.decrypted_secrets secret
  cross join lateral (select secret.decrypted_secret::jsonb as value) config
  where secret.name = 'account_directory_refresh_config';
$job$);

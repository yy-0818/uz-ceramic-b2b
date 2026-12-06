create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Supply the endpoint URL and dedicated request token in Supabase Vault.
-- Unconfigured environments skip the HTTP call.
select cron.schedule('sync-ledger-inventory', '*/5 * * * *', $job$
  select net.http_post(
    url := endpoint.decrypted_secret,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-ledger-inventory-token', token.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets endpoint
  cross join vault.decrypted_secrets token
  where endpoint.name = 'ledger_inventory_sync_url'
    and token.name = 'ledger_inventory_cron_token';
$job$);

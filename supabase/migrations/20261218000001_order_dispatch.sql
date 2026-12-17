create function public.wake_ledger_orders() returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.order_sync_outbox where state in ('ready','sending') and retry_at<=now()) then return; end if;
 perform net.http_post(url:=endpoint.decrypted_secret,headers:=jsonb_build_object('Content-Type','application/json',
   'x-order-token',token.decrypted_secret),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets endpoint cross join vault.decrypted_secrets token
 where endpoint.name='ledger_order_url' and token.name='ledger_order_token';
exception when others then
 raise warning '订单推送唤醒失败，等待轮询 %',sqlstate;
end $$;
create function public.signal_ledger_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform public.wake_ledger_orders();
 return new;
end $$;
create trigger signal_ledger_order after insert or update of state on public.order_sync_outbox
 for each row when (new.state='ready') execute function public.signal_ledger_order();
revoke all on function public.wake_ledger_orders(), public.signal_ledger_order() from public,anon,authenticated;
select cron.schedule('dispatch-ledger-orders','* * * * *','select public.wake_ledger_orders()');

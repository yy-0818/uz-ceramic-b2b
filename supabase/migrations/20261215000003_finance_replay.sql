-- Keep the existing RLS policies and manual credit workflow.
create function public.record_order_entry(p_id uuid,p_order uuid,p_account uuid,p_direction text,
  p_amount numeric,p_currency text,p_memo text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  actor uuid := auth.uid();
  entry public.finance_ledger;
begin
  if actor is null or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2)
    or p_amount::text in ('NaN','Infinity') then raise exception 'INVALID_ENTRY'; end if;
  if p_direction is distinct from 'credit' then raise exception 'AUTO_DEBIT_ONLY'; end if;
  perform 1 from public.orders where id=p_order and account_id=p_account and currency=p_currency for share;
  if not found then raise exception 'ORDER_MISMATCH'; end if;
  insert into public.finance_ledger(id,order_id,account_id,direction,amount,currency,memo,recorded_by)
    values(p_id,p_order,p_account,p_direction,p_amount,p_currency,p_memo,actor)
    on conflict(id) do nothing;
  select * into entry from public.finance_ledger where id=p_id;
  if not found or (entry.order_id,entry.account_id,entry.direction,entry.amount,entry.currency,entry.memo,entry.recorded_by)
    is distinct from (p_order,p_account,p_direction,p_amount,p_currency,p_memo,actor)
    then raise exception 'ENTRY_CONFLICT'; end if;
  return entry.id;
end $$;
revoke all on function public.record_order_entry(uuid,uuid,uuid,text,numeric,text,text) from public,anon;
grant execute on function public.record_order_entry(uuid,uuid,uuid,text,numeric,text,text) to authenticated;

-- Existing staff policies still govern credits. Only the booking trigger creates debits.
create policy manual_credits_only on public.finance_ledger as restrictive for insert to authenticated
with check(direction='credit');

-- Serialized by the parent order update. Preserve exact legacy entries without replay.
create function public.book_order_receivable() returns trigger language plpgsql security definer set search_path='' as $$
declare
  due numeric;
  booked numeric;
begin
  select sum(line_total) into due from public.order_items where order_id=new.id;
  if coalesce(due,0)<=0 or exists(select from public.order_items where order_id=new.id and coalesce(unit_price,0)<=0)
    then raise exception 'INVALID_ENTRY'; end if;
  select sum(amount) into booked from public.finance_ledger where order_id=new.id and direction='debit';
  if booked is null then
    insert into public.finance_ledger(order_id,account_id,direction,amount,currency,memo,recorded_by)
    values(new.id,new.account_id,'debit',due,new.currency,'订单自动应收',auth.uid());
  elsif booked<>due or exists(select from public.finance_ledger where order_id=new.id and direction='debit'
    and (account_id,currency) is distinct from (new.account_id,new.currency)) then
    raise exception 'RECEIVABLE_MISMATCH';
  end if;
  return new;
end $$;
revoke all on function public.book_order_receivable() from public,anon,authenticated;
create trigger book_order_receivable after update of status on public.orders for each row
when (new.status='accounted' and old.status is distinct from new.status)
execute function public.book_order_receivable();

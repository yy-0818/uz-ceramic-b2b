alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (
  kind in ('chat_message','order_status','staff_assigned','staff_transferred','system','stock_receipt')
);

do $$ begin
  if exists (select from pg_publication where pubname='supabase_realtime') and not exists (
    select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- Keep delivery keys independent of read state and notification retention.
create table public.receipt_deliveries (
  day date not null,
  user_id uuid not null references public.users(id) on delete cascade,
  movement text not null,
  primary key(day,user_id,movement)
);
alter table public.receipt_deliveries enable row level security;
revoke all on public.receipt_deliveries from public,anon,authenticated;

-- One scope per parent, even when several logins share the same catalog.
create function public.receipt_scopes(p_models text[]) returns jsonb
language sql stable security definer set search_path='' as $$
  with representatives as (
    select distinct on (coalesce(c.parent_id,c.id)) coalesce(c.parent_id,c.id) as parent, u.id
    from public.users u join public.accounts c on c.id=u.account_id
    where u.role in ('customer','fin_customer') and not u.staff_disabled
      and c.status='active' and not c.uzi_erp_archived and c.legacy_retired_at is null
  )
  select coalesce(jsonb_object_agg(parent,public.stock_share_scope(id,p_models)),'{}') from representatives
$$;
revoke all on function public.receipt_scopes(text[]) from public,anon,authenticated;
grant execute on function public.receipt_scopes(text[]) to service_role;

create function public.notify_receipts(p_day date,p_fetched_at timestamptz,p_batches jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare sent integer;
begin
  -- Ignore work from a superseded sync. Recheck user and grade grants at delivery.
  perform 1 from public.ledger_inventory_sync_state where fetched_at=p_fetched_at for share;
  if not found then return 0; end if;
  delete from public.receipt_deliveries where day < p_day - 7;
  with eligible as (
    select u.id, m.movement
    from jsonb_to_recordset(p_batches) b(parent uuid, category text, items jsonb)
    join public.accounts a on a.id=b.parent and a.parent_id is null
      and a.uzi_erp_category_key is not distinct from b.category
    join public.accounts c on coalesce(c.parent_id,c.id)=a.id
    join public.users u on u.account_id=c.id
    cross join lateral jsonb_to_recordset(b.items) m(movement text,model text,level integer)
    join public.products p on p.model=m.model
    where u.role in ('customer','fin_customer') and not u.staff_disabled
      and c.status='active' and not c.uzi_erp_archived and c.legacy_retired_at is null
      and a.legacy_retired_at is null and m.level in (1,2)
      and (public.stock_access_mask(a.id,p.id) & m.level)>0
  ), delivered as (
    insert into public.receipt_deliveries(day,user_id,movement)
      select p_day,id,movement from eligible on conflict do nothing returning user_id
  )
  insert into public.notifications(user_id,kind,title,body,link,payload)
    select distinct user_id,'stock_receipt','入库提醒',p_day::text || ' 有新入库，点击查看明细',
      '/receipts?day=' || p_day::text || '&batch=' || extract(epoch from p_fetched_at)::text,jsonb_build_object('day',p_day)
    from delivered;
  get diagnostics sent=row_count;
  return sent;
end $$;
revoke all on function public.notify_receipts(date,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.notify_receipts(date,timestamptz,jsonb) to service_role;

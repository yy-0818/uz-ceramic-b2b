create table staff_access.order_invoice_state (
  order_id uuid primary key references public.orders(id) on delete cascade,
  doc text not null check (length(btrim(doc)) between 1 and 160),
  revision bigint not null check (revision > 0),
  status text not null check (status in ('signed','rejected','signing','invoicing','void','reissued','unknown')),
  updated_at timestamptz not null check (isfinite(updated_at))
);

create function public.save_order_invoice_state(p_order uuid, p_doc text, p_revision bigint, p_status text, p_updated timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  insert into staff_access.order_invoice_state as prior(order_id, doc, revision, status, updated_at)
  select id, p_doc, p_revision, p_status, p_updated from public.orders
  where id=p_order and ledger_progress is not null
  on conflict (order_id) do update set doc=excluded.doc, revision=excluded.revision,
    status=excluded.status, updated_at=excluded.updated_at
  where excluded.revision >= prior.revision and excluded.updated_at >= prior.updated_at
    and (excluded.revision, excluded.updated_at) <> (prior.revision, prior.updated_at);
  return found;
end $$;
revoke all on function public.save_order_invoice_state(uuid,text,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.save_order_invoice_state(uuid,text,bigint,text,timestamptz) to service_role;

create table staff_access.order_handoffs (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  issue text not null,
  actor uuid references public.users(id) on delete set null,
  assignee uuid references public.users(id) on delete set null,
  assigned_at timestamptz not null default now()
);
create index order_handoffs_latest on staff_access.order_handoffs(order_id, issue, id desc);

create index order_handoffs_actor on staff_access.order_handoffs(actor);
create index order_handoffs_assignee on staff_access.order_handoffs(assignee);
alter table staff_access.order_invoice_state enable row level security;
alter table staff_access.order_handoffs enable row level security;

create view staff_access.order_staff as
select id, coalesce(nullif(btrim(full_name),''),left(id::text,8)) as name, is_super_admin,
  is_super_admin or staff_permissions is null or 'notifications'=any(staff_permissions) as notify
from public.users where role='admin' and not staff_disabled
  and (is_super_admin or staff_permissions is null or 'orders'=any(staff_permissions));

create view staff_access.order_exceptions as
with source as (
  select orders.id, orders.order_no, coalesce(orders.customer_snapshot#>>'{sub_account,account_name}',
    orders.customer_snapshot#>>'{account,account_name}', accounts.account_name) as customer,
    coalesce(invoice.status, orders.ledger_progress->>'invoice') as invoice_state,
    invoice.revision as invoice_revision, invoice.updated_at as invoice_at,
    orders.status='shipped' or orders.shipped_at is not null or coalesce(orders.ledger_progress->>'status'='shipped',false)
      or nullif(orders.ledger_progress->>'shipped_at','') is not null as shipped,
    nullif(btrim(orders.ledger_progress->>'doc'),'') is not null or
      (orders.ledger_progress is null and orders.status='accounted') as issued,
    greatest(orders.created_at,orders.parent_reviewed_at,orders.accounted_at,outbox.received_at) as since,
    outbox.state, outbox.conflict
  from public.orders orders
    left join public.accounts accounts on accounts.id=orders.account_id
    left join public.order_sync_outbox outbox on outbox.order_id=orders.id
    left join staff_access.order_invoice_state invoice on invoice.order_id=orders.id and orders.ledger_progress is not null
  where orders.status <> 'cancelled' and orders.ledger_progress->>'cancelled_by' is null
    and coalesce(orders.ledger_progress->>'status','') <> 'cancelled'
    and coalesce(orders.ledger_progress->>'review',orders.parent_review,'') not in ('pending','cancelled','rejected')
    and coalesce(orders.parent_review,'') not in ('cancelled','rejected')
), classified as (
  select source.*, case
    when invoice_state in ('rejected','void') then invoice_state
    when shipped then null
    when state='failed' then 'failed'
    when conflict and not issued then 'conflict'
    when not issued and exists(select from public.order_items items where items.order_id=source.id
      and (items.unit_price is null or items.unit_price<=0)) then 'price'
    when since<=now()-interval '24 hours' then case when issued then 'shipping'
      when state in ('received','sending') then 'receipt' else 'processing' end
  end as reason from source
), active as (
  select id, order_no, customer, reason,
    case when reason in ('rejected','void') then invoice_at else since end as since,
    case when reason in ('rejected','void') then reason||'/'||coalesce(invoice_revision::text,'bridge')
      else reason end as issue
  from classified where reason is not null
)
select active.*, coalesce(latest.id,0) as version, owner.id as owner_id, owner.name as owner_name
from active left join lateral (
  select id, assignee from staff_access.order_handoffs history
  where history.order_id=active.id and history.issue=active.issue order by history.id desc limit 1
) latest on true left join staff_access.order_staff owner on owner.id=latest.assignee;

revoke all on staff_access.order_invoice_state,staff_access.order_handoffs,staff_access.order_staff,
  staff_access.order_exceptions from public,anon,authenticated;

create function staff_access.workspace_exceptions(p_scope text default 'all', p_reason text default '',
  p_page integer default 0, p_summary boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  manager boolean;
begin
  select is_super_admin into manager from staff_access.order_staff where id=actor_id;
  if not found then raise insufficient_privilege; end if;
  return (
    with issues as materialized (select * from staff_access.order_exceptions), filtered as (
      select * from issues where (p_reason='' or reason=p_reason)
        and (p_scope='all' or (p_scope='mine' and owner_id=actor_id) or (p_scope='open' and owner_id is null))
    ), page as (
      select * from filtered where not p_summary
      order by (reason in ('rejected','void','failed','conflict')) desc, since nulls first, id
      limit 8 offset greatest(0,least(1000000,p_page))::bigint*8
    )
    select jsonb_build_object(
      'count', (select count(*) from issues), 'mine', (select count(*) from issues where owner_id=actor_id),
      'open', (select count(*) from issues where owner_id is null),
      'total', (select count(*) from filtered), 'manager', manager,
      'staff', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]')
        from staff_access.order_staff where not p_summary),
      'rows', (select coalesce(jsonb_agg(to_jsonb(page) || jsonb_build_object(
        'hours',floor(extract(epoch from now()-page.since)/3600),
        'history',(select coalesce(jsonb_agg(to_jsonb(event) order by event.id desc),'[]') from (
          select history.id, history.assigned_at, sender.name as actor, recipient.name as assignee
          from staff_access.order_handoffs history
          left join staff_access.order_staff sender on sender.id=history.actor
          left join staff_access.order_staff recipient on recipient.id=history.assignee
          where history.order_id=page.id and history.issue=page.issue order by history.id desc limit 5
        ) event)) order by (reason in ('rejected','void','failed','conflict')) desc, since nulls first, id),'[]') from page)
    )
  );
end $$;

create function staff_access.assign_order_exception(p_order uuid, p_issue text, p_version bigint, p_assignee uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  manager boolean;
  alert_recipient boolean;
  current_issue staff_access.order_exceptions;
begin
  select is_super_admin into manager from staff_access.order_staff where id=actor_id;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.orders where id=p_order for update;
  select * into current_issue from staff_access.order_exceptions where id=p_order;
  if not found or current_issue.issue is distinct from p_issue or current_issue.version is distinct from p_version then
    raise exception 'EXCEPTION_CHANGED';
  end if;
  if manager is not true and current_issue.owner_id is distinct from actor_id
    and (current_issue.owner_id is not null or p_assignee is distinct from actor_id) then
      raise insufficient_privilege;
  end if;
  select notify into alert_recipient from staff_access.order_staff where id=p_assignee;
  if not found then raise insufficient_privilege; end if;
  if p_assignee=current_issue.owner_id then return; end if;
  insert into staff_access.order_handoffs(order_id,issue,actor,assignee) values(p_order,p_issue,actor_id,p_assignee);
  if alert_recipient and p_assignee<>actor_id then
    insert into public.notifications(user_id,kind,title,body,link,payload)
    values(p_assignee,'order_status','TilePort',current_issue.order_no,'/orders/'||p_order,
      jsonb_build_object('kind_key','order_assigned','order_id',p_order,'order_no',current_issue.order_no,'reason',current_issue.reason));
  end if;
end $$;
revoke all on function staff_access.workspace_exceptions(text,text,integer,boolean),
  staff_access.assign_order_exception(uuid,text,bigint,uuid) from public,anon;
grant execute on function staff_access.workspace_exceptions(text,text,integer,boolean),
  staff_access.assign_order_exception(uuid,text,bigint,uuid) to authenticated;


-- The API exposes invoker wrappers only. Staff membership and order access
-- are checked again inside each private operation, including direct calls.
create function public.workspace_exceptions(p_scope text default 'all', p_reason text default '',
  p_page integer default 0, p_summary boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
  select staff_access.workspace_exceptions(p_scope, p_reason, p_page, p_summary)
$$;
create function public.assign_order_exception(p_order uuid, p_issue text, p_version bigint, p_assignee uuid)
returns void language sql security invoker set search_path='' as $$
  select staff_access.assign_order_exception(p_order, p_issue, p_version, p_assignee)
$$;
revoke all on function public.workspace_exceptions(text,text,integer,boolean),
  public.assign_order_exception(uuid,text,bigint,uuid) from public,anon;
grant execute on function public.workspace_exceptions(text,text,integer,boolean),
  public.assign_order_exception(uuid,text,bigint,uuid) to authenticated;
notify pgrst, 'reload schema';

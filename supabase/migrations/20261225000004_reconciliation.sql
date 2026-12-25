-- Local workflow only. No Ledger writes, no direct browser access.
create table public.finance_review_events (
 id uuid primary key default gen_random_uuid(),
 family uuid not null, child uuid not null, customer bigint not null,
 actor uuid not null, staff boolean not null,
 created_at timestamptz not null default now(),
 kind text not null check(kind in ('question','reply','resolved','reopen','confirm')),
 previous uuid unique references public.finance_review_events(id),
 message text not null check(length(message)<=600),
 snapshot jsonb,
 check ((previous is null) = (kind in ('question','confirm')))
);
create index finance_review_scope on public.finance_review_events(family,child,customer,created_at desc);
create unique index finance_review_once on public.finance_review_events(family,child,customer,(snapshot->>'id'),(snapshot->>'version')) where kind='confirm';
alter table public.finance_review_events enable row level security;
revoke all on public.finance_review_events from public, anon, authenticated, service_role;
grant select,insert on public.finance_review_events to service_role;

create view public.finance_review_pending with (security_invoker=true) as
select e.family,e.child,e.customer,e.staff,e.created_at
from public.finance_review_events e
where e.kind in ('question','reply','reopen')
and not exists(select 1 from public.finance_review_events n where n.previous=e.id);
revoke all on public.finance_review_pending from public,anon,authenticated;
grant select on public.finance_review_pending to service_role;
create policy review_service_read on public.finance_review_events for select to service_role using(true);
create policy review_service_append on public.finance_review_events for insert to service_role with check(true);

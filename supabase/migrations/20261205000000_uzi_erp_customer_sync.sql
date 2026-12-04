-- Link B2B customer accounts to UziERP contract_customers rows.
-- The ERP remains the source of truth; this UUID is only an external identity.
alter table public.accounts
  add column if not exists uzi_erp_customer_id uuid;

create unique index if not exists uq_accounts_uzi_erp_customer_id
  on public.accounts (uzi_erp_customer_id)
  where uzi_erp_customer_id is not null;

comment on column public.accounts.uzi_erp_customer_id is
  'UziERP public.contract_customers.id; used for idempotent customer sync.';

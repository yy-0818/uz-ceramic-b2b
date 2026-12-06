-- Creates an explicitly invoked, one-time DEVELOPMENT reset. Applying this
-- migration alone never deletes data. The reviewed maintenance script opts in.
create table public.development_data_reset_runs (
  id text primary key,
  data_reset_at timestamptz not null default now(),
  completed_at timestamptz,
  auth_user_ids uuid[] not null,
  preserved_staff_ids uuid[] not null,
  staff_fingerprint text not null,
  cleared_tables jsonb not null,
  stats jsonb not null default '{}'::jsonb
);
alter table public.development_data_reset_runs enable row level security;
revoke all on public.development_data_reset_runs from public,anon,authenticated;
grant select on public.development_data_reset_runs to service_role;

create or replace function public.reset_b2b_development_data(p_confirmation text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  run_id constant text := '20261206000003';
  run_row public.development_data_reset_runs;
  targets uuid[];
  staff_ids uuid[];
  staff_hash text;
  table_names constant text[] := array[
    'notifications','chat_message_metadata','chat_message_attachments','chat_message_recipients',
    'chat_typing','chat_presence','chat_messages','chat_conversation_members','chat_conversations',
    'order_attachments','order_status_log','finance_ledger','order_items','order_external_refs','orders',
    'stock_colors','customer_group_mappings','account_products','stock_groups','products',
    'customer_invite_auth_attempts','customer_invites','legacy_customer_accounts_backup'
  ];
  relation_name text;
  truncate_names text := '';
  before_counts jsonb := '{}'::jsonb;
  before_count bigint;
  old_accounts bigint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception '开发数据重置仅允许服务端执行'; end if;
  if p_confirmation is distinct from 'RESET_B2B_DEVELOPMENT_DATA_20261206000003' then raise exception '缺少本次开发库重置的明确确认'; end if;
  lock table public.accounts,public.users in share row exclusive mode;
  select * into run_row from public.development_data_reset_runs where id=run_id;
  if found then return to_jsonb(run_row)||jsonb_build_object('already_reset',true); end if;
  if exists(select 1 from public.users where role not in ('customer','fin_customer')
    and account_id<>'00000000-0000-0000-0000-000000000000'::uuid) then
    raise exception '员工账户未在内部账号下，已停止开发库重置';
  end if;
  select coalesce(array_agg(id order by id),'{}'::uuid[]),md5(coalesce(jsonb_agg(to_jsonb(u) order by id)::text,'[]'))
    into staff_ids,staff_hash from public.users u where role not in ('customer','fin_customer');
  if cardinality(staff_ids)=0 or not exists(select 1 from public.users where role='admin') then
    raise exception '未找到应保留的管理员，已停止开发库重置';
  end if;
  select coalesce(array_agg(au.id order by au.id),'{}'::uuid[]) into targets from auth.users au
    where (
      exists(select 1 from public.users u where u.id=au.id and u.role in ('customer','fin_customer'))
      or exists(select 1 from public.accounts a where a.user_id=au.id and a.id<>'00000000-0000-0000-0000-000000000000'::uuid)
      or exists(select 1 from public.legacy_customer_accounts_backup b cross join lateral jsonb_array_elements(b.auth_identity_snapshots) x where x->>'id'=au.id::text)
      or coalesce(au.raw_user_meta_data->>'role',au.raw_app_meta_data->>'role') in ('customer','fin_customer')
    ) and not (au.id=any(staff_ids));
  foreach relation_name in array table_names loop
    if to_regclass(format('public.%I',relation_name)) is not null then
      execute format('select count(*) from public.%I',relation_name) into before_count;
      before_counts:=before_counts||jsonb_build_object(relation_name,before_count);
      truncate_names:=truncate_names||case when truncate_names='' then '' else ',' end||format('public.%I',relation_name);
    end if;
  end loop;
  select count(*) into old_accounts from public.accounts where id<>'00000000-0000-0000-0000-000000000000'::uuid;
  insert into public.development_data_reset_runs(id,auth_user_ids,preserved_staff_ids,staff_fingerprint,cleared_tables,stats)
    values(run_id,targets,staff_ids,staff_hash,before_counts,jsonb_build_object('customer_accounts_removed',old_accounts));
  -- No CASCADE: an unexpected dependency aborts the whole reset instead of
  -- deleting an unreviewed table. Bucket configuration and Auth staff remain.
  if truncate_names<>'' then execute 'truncate table '||truncate_names||' restart identity'; end if;
  delete from public.users where role in ('customer','fin_customer');
  delete from public.accounts where id<>'00000000-0000-0000-0000-000000000000'::uuid;
  update public.customer_identity_sync_state set snapshot_started_at='-infinity' where singleton;
  update public.legacy_customer_retirement_batches set stats=stats||jsonb_build_object('superseded_by_development_reset',run_id);
  select * into run_row from public.development_data_reset_runs where id=run_id;
  return to_jsonb(run_row);
end;
$$;
revoke all on function public.reset_b2b_development_data(text) from public,anon,authenticated;
grant execute on function public.reset_b2b_development_data(text) to service_role;
notify pgrst,'reload schema';

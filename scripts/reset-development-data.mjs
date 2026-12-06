#!/usr/bin/env node
// Explicit one-time development reset for the reviewed B2B project only.
// Service credentials are never written to disk or logged.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const project = 'olnawzjgfrbduzfithjj'
const batch = '20261206000003'
const args = process.argv.slice(2)
if (args.some((arg) => !['--apply', '--resume-bootstrap', '--help'].includes(arg)))
  throw new Error('Use --apply or --help')
if (args.includes('--help')) {
  console.log(
    'Usage: node scripts/reset-development-data.mjs [--apply]\nDefault: inspect. --apply: one-time reset of old B2B business data, customer credentials and test attachments; preserve staff and bootstrap ERP customers.',
  )
  process.exit(0)
}
if (readFileSync(resolve(root, 'supabase/.temp/project-ref'), 'utf8').trim() !== project)
  throw new Error('Linked project is not the reviewed B2B target')
function cli(command) {
  const raw = execFileSync('supabase', command, {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
  try {
    return JSON.parse(raw)
  } catch {
    const starts = [raw.indexOf('{'), raw.indexOf('[')].filter((index) => index >= 0)
    return JSON.parse(raw.slice(Math.min(...starts), Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']')) + 1))
  }
}
function query(sql) {
  const result = cli(['db', 'query', '--linked', sql])
  if (!Array.isArray(result.rows)) throw new Error('Unexpected database inspection response')
  return result.rows
}
const existing = query(`select to_jsonb(r) as run from public.development_data_reset_runs r where id='${batch}'`)[0]
  ?.run
if (existing?.completed_at) {
  console.log(JSON.stringify({ project, already_completed: true, ...existing.stats }))
  process.exit(0)
}
const overview = query(
  `select jsonb_build_object('customer_accounts',(select count(*) from public.accounts where id<>'00000000-0000-0000-0000-000000000000'::uuid),'orders',(select count(*) from public.orders),'products',(select count(*) from public.products),'stock_colors',(select count(*) from public.stock_colors),'finance_ledger',(select count(*) from public.finance_ledger),'staff',(select count(*) from public.users where role not in ('customer','fin_customer'))) as overview`,
)[0]?.overview
console.log(JSON.stringify({ project, batch, apply: args.includes('--apply'), overview }))
if (args.includes('--resume-bootstrap') && !args.includes('--apply')) throw new Error('Resume requires --apply')
if (!args.includes('--apply')) process.exit(0)
const keys = cli(['projects', 'api-keys', '--project-ref', project, '--output', 'json'])
const key = keys.find((entry) => entry.name === 'service_role')?.api_key
if (typeof key !== 'string' || !key) throw new Error('Service-role credential unavailable')
const origin = `https://${project}.supabase.co`
async function request(path, method, body, allowMissing = false) {
  const response = await fetch(origin + path, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(90_000),
  })
  const result = await response.json().catch(() => ({}))
  if (allowMissing && response.status === 404) return null
  if (!response.ok)
    throw new Error(
      `Remote ${method} ${path} failed (${response.status}): ${result.error ?? result.message ?? result.msg ?? 'request rejected'}`,
    )
  return result
}
if (args.includes('--resume-bootstrap') && !existing?.data_reset_at) throw new Error('No reset checkpoint to resume')
const reset = args.includes('--resume-bootstrap')
  ? existing
  : await request('/rest/v1/rpc/reset_b2b_development_data', 'POST', {
      p_confirmation: 'RESET_B2B_DEVELOPMENT_DATA_20261206000003',
    })
if (reset.id !== batch || !Array.isArray(reset.auth_user_ids) || !reset.preserved_staff_ids?.length)
  throw new Error('Reset result is incomplete; stopping')
console.log(
  JSON.stringify({
    database_reset: true,
    removed_customer_accounts: reset.stats.customer_accounts_removed,
    business_rows_before: reset.cleared_tables,
    staff_preserved: reset.preserved_staff_ids.length,
  }),
)
let removedFiles = 0
if (args.includes('--resume-bootstrap')) {
  const completedCleanup = query(`select
    (select count(*) from auth.users where id in (select unnest(auth_user_ids) from public.development_data_reset_runs where id='${batch}')) as old_auth,
    (select count(*) from storage.objects where bucket_id in ('product-images','order-attachments','chat-attachments')) as files`)[0]
  if (completedCleanup.old_auth !== 0 || completedCleanup.files !== 0)
    throw new Error('Credential or file cleanup is incomplete; do not skip it')
  removedFiles = Number(reset.stats.test_files_removed ?? 0)
  console.log(
    JSON.stringify({
      resuming: 'erp_bootstrap',
      database_cleanup_skipped: true,
      credential_cleanup_skipped: true,
      storage_cleanup_skipped: true,
    }),
  )
} else {
  // Storage files must be removed through the Storage API rather than by
  // deleting database metadata. Keep the buckets and their access configuration.
  for (let batchIndex = 0; batchIndex < 2000; batchIndex++) {
    const files = query(
      "select bucket_id,name from storage.objects where bucket_id in ('product-images','order-attachments','chat-attachments') order by bucket_id,name limit 500",
    )
    if (!files.length) break
    const byBucket = new Map()
    for (const file of files) {
      const names = byBucket.get(file.bucket_id) ?? []
      names.push(file.name)
      byBucket.set(file.bucket_id, names)
    }
    for (const [bucket, names] of byBucket)
      await request(`/storage/v1/object/${encodeURIComponent(bucket)}`, 'DELETE', { prefixes: names })
    removedFiles += files.length
    if (batchIndex === 1999) throw new Error('Storage cleanup limit exceeded')
  }
  for (const id of reset.auth_user_ids) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || reset.preserved_staff_ids.includes(id))
      throw new Error('Unsafe customer Auth target')
    const staff = query(
      `select exists(select 1 from public.users where id='${id}'::uuid and role not in ('customer','fin_customer')) as is_staff`,
    )[0]?.is_staff
    if (staff) throw new Error('Customer target is now a staff account; stopping')
    await request(`/auth/v1/admin/users/${id}`, 'DELETE', { should_soft_delete: false }, true)
  }
  console.log(
    JSON.stringify({ test_files_removed: removedFiles, old_customer_credentials_removed: reset.auth_user_ids.length }),
  )

  query(
    `update public.development_data_reset_runs set stats=stats||jsonb_build_object('test_files_removed',${removedFiles},'old_customer_credentials_removed',${reset.auth_user_ids.length},'cleanup_completed_at',now()) where id='${batch}' returning id`,
  )
}
const synced = await request('/functions/v1/uzi-erp-customers', 'POST', { action: 'sync', includeArchived: false })
if (synced.source !== 'uzi_erp' || !Array.isArray(synced.accounts) || !synced.accounts.length)
  throw new Error('ERP bootstrap was not confirmed')
if (synced.accounts.some((a) => a.legacy_retired_at || a.user_id || a.login_email))
  throw new Error('New ERP identities inherited old credentials')
const allowed = new Set([
  'notifications',
  'chat_message_metadata',
  'chat_message_attachments',
  'chat_message_recipients',
  'chat_typing',
  'chat_presence',
  'chat_messages',
  'chat_conversation_members',
  'chat_conversations',
  'order_attachments',
  'order_status_log',
  'finance_ledger',
  'order_items',
  'order_external_refs',
  'orders',
  'stock_colors',
  'customer_group_mappings',
  'account_products',
  'stock_groups',
  'products',
  'customer_invite_auth_attempts',
  'customer_invites',
  'legacy_customer_accounts_backup',
])
const checks = Object.keys(reset.cleared_tables).map((name) => {
  if (!allowed.has(name)) throw new Error('Unreviewed table')
  return `select '${name}' as table_name,count(*)::int as rows from public."${name}"`
})
const counts = query(checks.join(' union all '))
// Preserved staff can still have an open page sending presence heartbeats.
// Accept only their fresh runtime state; every other cleared row must be absent.
const staffPresence = query(
  `select count(*)::int as rows from public.chat_presence p
    join public.development_data_reset_runs r on r.id='${batch}'
    where p.user_id=any(r.preserved_staff_ids) and p.last_seen_at>=r.data_reset_at`,
)[0]?.rows ?? 0
if (counts.some((row) => row.rows !== (row.table_name === 'chat_presence' ? staffPresence : 0)))
  throw new Error('A cleared business table is no longer empty; inspect before continuing')
const verified = query(
  `select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from public.users u where role not in ('customer','fin_customer')) as staff_fingerprint,(select count(*) from auth.users where id in (select unnest(preserved_staff_ids) from public.development_data_reset_runs where id='${batch}')) as staff_auth_remaining,(select count(*) from auth.users where id in (select unnest(auth_user_ids) from public.development_data_reset_runs where id='${batch}')) as old_auth_remaining,(select count(*) from storage.objects where bucket_id in ('product-images','order-attachments','chat-attachments')) as old_files_remaining,(select count(*) from public.accounts where id<>'00000000-0000-0000-0000-000000000000'::uuid) as customer_accounts`,
)[0]
if (
  verified.staff_fingerprint !== reset.staff_fingerprint ||
  verified.staff_auth_remaining !== reset.preserved_staff_ids.length ||
  verified.old_auth_remaining !== 0 ||
  verified.old_files_remaining !== 0 ||
  verified.customer_accounts !== synced.accounts.length
)
  throw new Error('Final reset verification differs')
const parents = synced.accounts.filter((a) => !a.parent_id).length
const customers = synced.accounts.length - parents
query(
  `update public.development_data_reset_runs set completed_at=now(),stats=stats||jsonb_build_object('erp_groups',${parents},'erp_customers',${customers},'test_files_removed',${removedFiles},'old_customer_credentials_removed',${reset.auth_user_ids.length},'staff_preserved',${reset.preserved_staff_ids.length},'business_tables_verified_empty',true,'runtime_staff_presence_rows',${staffPresence}) where id='${batch}' returning id`,
)
console.log(
  JSON.stringify({
    verified: true,
    erp_groups: parents,
    erp_customers: customers,
    staff_preserved: reset.preserved_staff_ids.length,
    business_tables_empty: true,
    runtime_staff_presence_rows: staffPresence,
    storage_files_remaining: 0,
    old_customer_credentials_remaining: 0,
  }),
)

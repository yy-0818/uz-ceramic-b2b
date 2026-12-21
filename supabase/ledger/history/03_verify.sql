-- 管理员在 SQL 编辑器整段执行。只模拟本事务内的专用账号，不返回客户资料。
begin transaction read only;
do $$ begin
perform set_config('request.jwt.claim.sub',id::text,true),
 set_config('request.jwt.claims',json_build_object('sub',id,'role','authenticated')::text,true)
 from ledger.app_users where active and not full_admin and name='B2B 库存同步';
perform set_config('b2b.sample',c.id::text,true) from ledger.customers c
 where c.deleted_at is null and c.use_status<>'停用'
 and exists(select from ledger.sales_lines s where s.customer_id=c.id and s.deleted_at is null)
 and (select count(*) from ledger.customers x where x.deleted_at is null and lower(trim(x.name))=lower(trim(c.name)))=1
 order by exists(select from ledger.customer_statements t where t.customer_id=c.id and t.deleted_at is null) desc,c.id limit 1;
end $$;
set local role authenticated;
with checks as materialized (
 select m,ledger.b2b_history_v1(array[current_setting('b2b.sample')::bigint],m,null,null,'',1,m<>'orders') j
 from unnest(array['orders','sales','returns','pending','void','ledger','posted','receipts','open','statements']) m
)
select m as mode,jsonb_array_length(j->'rows') as first_page,
 (j->'summary'->>'balance') is not null as has_balance,
 j->'rows'->0->>'matched' as balance_matches,
 case when m='orders' then not exists(select from jsonb_array_elements(j->'rows') r where
 r->>'amount' is not null or r->>'usd' is not null or jsonb_path_exists(r,'$.lines[*].price') or jsonb_path_exists(r,'$.lines[*].usd')) end as hidden_ok
from checks;
rollback;

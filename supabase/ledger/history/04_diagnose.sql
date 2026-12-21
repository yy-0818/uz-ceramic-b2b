-- 流水账项目 cagmaobmdgecvuenjano 管理员整段执行。仅检查并通知 API 刷新架构缓存，不改数据和权限。
notify pgrst, 'reload schema';
with f as (
 select to_regprocedure('ledger.b2b_history_v1(bigint[],text,date,date,text,integer,boolean)') as oid
)
select f.oid is not null as installed,
 p.proargnames as parameter_names,
 has_function_privilege('authenticated',f.oid,'EXECUTE') as authenticated_execute,
 (select count(*) from ledger.app_users where active and not full_admin and name='B2B 库存同步'
 and 'b2b:bal'=any(perms) and 'b2b:stock'=any(perms) and 'b2b:history'=any(perms)) as authorized_sync_users,
 (select array_agg(x.oid::regprocedure::text) from pg_proc x where x.proname='b2b_history_v1') as signatures
from f left join pg_proc p on p.oid=f.oid;
